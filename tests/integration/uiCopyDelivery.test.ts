import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { SignJWT } from 'jose'

import config from '@payload-config'
import { revalidateTag } from 'next/cache'
import { createLocalReq, getPayload, handleEndpoints } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { candidate, stubPreviewWorkflow, stubWorkflowIssuer, workflowHeaders } from '../fixtures/uiCopyPreview'
import { previewStorage } from '../fixtures/uiCopyStorage'
import { mockUsers } from '../unit/helpers/mockUsers'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { listOpenCopyDraftReferences } from '@/features/uiCopy/author/drafts'
import { personalRuntimeMessages, runtimeMessages, teamRuntimeMessages } from '@/i18n/runtimeCatalog'
import {
  collectCopyArtifacts,
  copyArtifacts,
  evidencePulls,
  expiredCopyArtifact,
  registerCopyArtifact,
} from '@/features/uiCopy/delivery/retention'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import { contentDigest, recordCopyReview } from '@/features/uiCopy/review/receipts'
import { storeApprovedCatalog, storeDraftCatalog } from '@/globals/UiCopyDelivery/catalog'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { FRONTEND_PATH_HEADER, RECOVERY_REQUEST_PATH } from '@/i18n/requestLocale'

const sessions = new AsyncLocalStorage<{ name: string; value: string }[]>()
const requestHeaders = new AsyncLocalStorage<Headers>()
vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => sessions.getStore() ?? [] }),
  headers: async () => requestHeaders.getStore() ?? new Headers(),
}))

function signal() {
  let resolve!: () => void
  const promise = new Promise<void>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}

it('reserves delivery references for the trusted operation even for platform admins in enabled Preview', async () => {
  const payload = await getPayload({ config })
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  const slug = 'uiCopyDelivery'
  const user = mockUsers.platform()
  const data = { activeCommit: 'a'.repeat(40), rollbackCommits: [] }

  await expect(payload.findGlobal({ slug, user, overrideAccess: false })).rejects.toMatchObject({ status: 403 })
  await expect(payload.updateGlobal({ slug, user, data, overrideAccess: false })).rejects.toMatchObject({ status: 403 })
  await expect(payload.updateGlobal({ slug, data, overrideAccess: true })).rejects.toMatchObject({ status: 403 })
  expect((await payload.findGlobal({ slug, overrideAccess: true })).activeCommit).toBeUndefined()
})

beforeAll(async () => {
  await getPayload({ config })
  await stubWorkflowIssuer()
})
beforeEach(stubPreviewWorkflow)
afterAll(() => vi.unstubAllGlobals())
afterEach(() => vi.unstubAllEnvs())

const initialize = (body: ReturnType<typeof candidate>, headers: Headers) =>
  handleEndpoints({
    config,
    request: new Request('https://payload-http-boundary.test/api/ui-copy/initialize-preview', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  })

it('denies a signed workflow in Production and unsigned callers in Preview', async () => {
  const body = candidate()
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('VERCEL_ENV', 'production')
  await expect(initialize(body, await workflowHeaders(body))).resolves.toMatchObject({ status: 403 })
  vi.stubEnv('VERCEL_ENV', 'preview')
  await expect(initialize(body, new Headers())).resolves.toMatchObject({ status: 403 })
})

it('denies a signed dispatch when both the server pins and their claims are missing', async () => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_PREVIEW_WORKFLOW_SHA', undefined)
  vi.stubEnv('UI_COPY_PREVIEW_OPERATOR_ID', undefined)
  const body = candidate()
  const headers = await workflowHeaders(body, { actor_id: undefined, sha: undefined, workflow_sha: undefined })

  await expect(initialize(body, headers)).resolves.toMatchObject({ status: 403 })
})

it('activates only a complete immutable catalog and rejects a second initialization', async () => {
  const payload = await getPayload({ config })
  const storage = await previewStorage()
  const body = candidate()
  const submit = async (input: typeof body & { pull?: number } = body) =>
    initialize(input, await workflowHeaders(input))
  const read = () => payload.findGlobal({ slug: 'uiCopyDelivery', overrideAccess: true })
  const german = `/private-copy/catalogs/${body.commit}/de.json`
  const english = `/private-copy/catalogs/${body.commit}/en.json`
  try {
    storage.blocked.add(english)
    expect((await submit()).status).toBe(503)
    expect((await read()).activeCommit).toBeUndefined()
    expect(storage.files.get(german) === body.files.de).toBe(true)

    storage.blocked.clear()
    const conflict = candidate('Konflikt')
    expect((await initialize(conflict, await workflowHeaders(conflict))).status).toBe(409)
    expect(storage.files.get(german) === body.files.de).toBe(true)
    expect((await read()).activeCommit).toBeUndefined()

    const competitor = { ...candidate('Parallelversand'), commit: 'b'.repeat(40), pull: 92 }
    vi.mocked(revalidateTag).mockClear()
    const attempts = await Promise.all([submit(), submit(competitor)])
    expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409])
    const winner = attempts.findIndex(({ status }) => status === 200)
    const selected = [body, competitor][winner]!
    const delivery = { activeCommit: selected.commit, rollbackCommits: [] }
    expect(await attempts[winner]!.json()).toEqual(delivery)
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith('global:uiCopyDelivery', { expire: 0 })
    for (const locale of ['de', 'en'] as const) {
      expect(
        storage.files.get(`/private-copy/catalogs/${selected.commit}/${locale}.json`) === selected.files[locale],
      ).toBe(true)
    }
    expect(await read()).toMatchObject(delivery)

    storage.requests.length = 0
    const next = { ...candidate('Nächster Versuch'), commit: 'c'.repeat(40), pull: 93 }
    expect((await submit(next)).status).toBe(409)
    expect(storage.requests).toEqual([])
    expect(await read()).toMatchObject(delivery)
  } finally {
    await storage.close()
  }
})

const pin = 'b'.repeat(40)
function stubReviewWorkflow() {
  vi.stubEnv('UI_COPY_REVIEW_WORKFLOW_SHA', pin)
  vi.stubEnv('UI_COPY_REVIEW_ACTOR_ID', '77')
}
function reviewHeaders(
  input: ReturnType<typeof candidate> & { draft: string; pull: number },
  claims: Record<string, unknown> = {},
) {
  return workflowHeaders(
    input,
    {
      workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/prepare-website-review.yml@refs/heads/main',
      job_workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/store-website-review.yml@' + pin,
      job_workflow_sha: pin,
      actor_id: '77',
      ...claims,
    },
    undefined,
    'findmydoc:ui-copy:store-review:',
  )
}
const submitReview = (body: ReturnType<typeof candidate> & { draft: string; pull: number }, headers: HeadersInit) =>
  handleEndpoints({
    config,
    request: new Request('https://payload-http-boundary.test/api/ui-copy/store-review', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...Object.fromEntries(new Headers(headers)) },
      body: JSON.stringify(body),
    }),
  })

const editorOrigin = 'https://editor-fixture.findmydoc.eu'
const websiteOrigin = 'https://preview.findmydoc.eu'

function editorRequest(
  path: string,
  {
    cookie = [],
    body,
    origin = editorOrigin,
    lease,
    oidcToken,
  }: {
    cookie?: { name: string; value: string }[]
    body?: Record<string, unknown>
    origin?: string
    lease?: string
    oidcToken?: string
  } = {},
) {
  return sessions.run(cookie, () =>
    handleEndpoints({
      config,
      request: new Request(websiteOrigin + '/api/ui-copy/editor/' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          host: new URL(websiteOrigin).host,
          origin,
          'content-type': 'application/json',
          ...(lease && { 'x-findmydoc-editor-lease': lease }),
          ...(oidcToken && { 'x-vercel-oidc-token': oidcToken }),
          'x-vercel-trusted-oidc-idp-token': 'caller-trusted-source-fixture',
          'x-vercel-protection-bypass': 'caller-bypass-fixture',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    }),
  )
}

it('exposes the active label to signed-in authors only and keeps editor responses private', async () => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_EDITOR_ORIGIN', editorOrigin)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth.example.test')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', randomUUID())

  const result = await editorRequest('active')
  expect(result.status).toBe(401)
  expect(result.headers.get('cache-control')).toBe('private, no-store')
  expect(result.headers.get('access-control-allow-origin')).toBe(editorOrigin)
  expect(await result.json()).toEqual({ error: 'sign_in_required' })
  const foreign = await editorRequest('active', { origin: 'https://outside.example.test' })
  expect(foreign.status).toBe(403)
  expect(foreign.headers.has('access-control-allow-origin')).toBe(false)
})

it('shows only successfully prepared saves to the author, fixes team review and keeps ordinary wording active', async () => {
  const payload = await getPayload({ config })
  const storage = await previewStorage()
  stubPreviewWorkflow()
  stubReviewWorkflow()
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_offlinepreview')
  vi.stubEnv('VERCEL_TARGET_ENV', 'preview')
  vi.stubEnv('NEXT_PUBLIC_DEPLOYMENT_ENV', 'preview')
  vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'preview')
  vi.stubEnv('NEXT_PUBLIC_SERVER_URL', websiteOrigin)
  vi.stubEnv('RELEASE_VERSION', undefined)
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', undefined)
  vi.stubEnv('UI_COPY_EDITOR_ORIGIN', editorOrigin)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', randomUUID())
  const serviceToken = randomUUID()
  vi.stubEnv('UI_COPY_EDITOR_SERVICE_TOKEN', serviceToken)
  const signKey = new TextEncoder().encode(randomUUID())
  const id = randomUUID()
  const email = 'copy-author-' + id + '@findmydoc.eu'
  const actor = await payload.create({
    collection: 'platformStaff',
    overrideAccess: true,
    context: { trustedPlatformStaffOps: true },
    data: { email, role: 'content-manager', firstName: 'Copy', lastName: 'Author', supabaseUserId: id },
  })
  const outsiderId = randomUUID()
  const outsiderEmail = `copy-other-${outsiderId}@findmydoc.eu`
  const outsider = await payload.create({
    collection: 'platformStaff',
    overrideAccess: true,
    context: { trustedPlatformStaffOps: true },
    data: {
      email: outsiderEmail,
      role: 'content-manager',
      firstName: 'Copy',
      lastName: 'Outsider',
      supabaseUserId: outsiderId,
    },
  })
  const exp = Math.floor(Date.now() / 1000) + 86400
  const user = { id, email, app_metadata: { user_type: 'platform' }, user_metadata: {} }
  const accessTokens = new Map<string, typeof user>()
  async function signIn(account = user, method: 'password' | 'oauth' = 'password') {
    const token = await new SignJWT({
      sub: account.id,
      session_id: randomUUID(),
      role: 'authenticated',
      aud: 'authenticated',
      amr: [{ method, timestamp: Math.floor(Date.now() / 1000) }],
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime(exp)
      .sign(signKey)
    accessTokens.set(token, account)
    return [
      {
        name: 'sb-localhost-auth-token',
        value:
          'base64-' +
          Buffer.from(
            JSON.stringify({
              access_token: token,
              refresh_token: randomUUID(),
              expires_at: exp,
              user: account,
            }),
          ).toString('base64url'),
      },
    ]
  }
  const cookie = await signIn()
  const otherSession = await signIn()
  const outsiderSession = await signIn({ ...user, id: outsiderId, email: outsiderEmail })
  let preparations = 0
  const reviewRequests: unknown[] = []
  const editorRequests: { path: string; token: string | null }[] = []
  const localEditor = 'http://localhost:3000'
  const foreignEditor = 'https://editor.example.test'
  let rejectPreparation = false
  let tamperPreparation = false
  const release = signal()
  let held: ReturnType<typeof signal> | undefined
  const firstCommit = 'f'.repeat(40)
  const secondCommit = 'e'.repeat(40)
  const englishCommit = 'd'.repeat(40)
  const sharedGermanCommit = '1'.repeat(40)
  const sharedCommit = 'ab'.repeat(20)
  const moderationCommit = 'cd'.repeat(20)
  const resetKey = 'auth.passwordRecovery.request.submit'
  const sharedKey = 'website.chrome.navigation.clinicPartners'
  const moderationKey = 'website.inquiry.inbox.moderation.category.harassment-threats'
  const sharedLabel = 'Explore our partner clinics'
  const germanShared = 'Unser Partnernetz finden'
  function copyCandidate(label: string) {
    const bundle = candidate(label)
    for (const locale of ['de', 'en'] as const) {
      const messages = JSON.parse(bundle.files[locale])
      messages.website.chrome.navigation.clinicPartners = 'Kliniken im Verbund'
      bundle.files[locale] = JSON.stringify(messages)
    }
    return bundle
  }
  const preparedCatalogs = new Map<string, ReturnType<typeof candidate>['files']>()
  const productionReader = randomUUID()
  const published = {
    ...copyCandidate('Produktionsfassung fuer den gespeicherten Testentwurf'),
    commit: 'e'.repeat(40),
  }
  let productionState: 'active' | 'disabled' | 'uninitialized' | 'unavailable' = 'active'
  let changeDuringOpen = false
  let invalidProductionBytes = false

  await stubWorkflowIssuer()
  const fetchFixture = globalThis.fetch
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.pathname === '/auth/v1/user' && url.origin === process.env.NEXT_PUBLIC_SUPABASE_URL) {
      const match = accessTokens.get(new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '') ?? '')
      return match ? Response.json(match) : new Response(null, { status: 401 })
    }
    if (url.href === 'https://findmydoc.eu/api/ui-copy/published-state') {
      expect(new Headers(init?.headers).get('authorization')).toBe('CopyRead ' + productionReader)
      expect(init?.redirect).toBe('error')
      if (productionState === 'unavailable') return new Response(null, { status: 503 })
      if (productionState !== 'active') return Response.json({ state: productionState })
      const { catalogCommit } = JSON.parse(String(init?.body))
      if (catalogCommit && (catalogCommit !== published.commit || changeDuringOpen)) {
        return new Response(null, { status: 409 })
      }
      return Response.json({
        state: productionState,
        commit: published.commit,
        ...(catalogCommit && {
          catalog: {
            files: invalidProductionBytes ? { ...published.files, en: published.files.en + '\n' } : published.files,
            digests: { de: contentDigest(published.files.de), en: contentDigest(published.files.en) },
          },
        }),
      })
    }
    if ([editorOrigin, localEditor, foreignEditor].includes(url.origin)) {
      const outgoing = new Headers(init?.headers)
      expect(outgoing.get('authorization')).toBe('Bearer ' + serviceToken)
      expect(outgoing.has('x-vercel-oidc-token')).toBe(false)
      expect(outgoing.has('x-vercel-protection-bypass')).toBe(false)
      expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error' })
      editorRequests.push({ path: url.pathname, token: outgoing.get('x-vercel-trusted-oidc-idp-token') })
      if (url.pathname === '/internal/delivery-status') return Response.json({ awaitingActivation: true })
    }
    if (url.href === editorOrigin + '/internal/review') {
      reviewRequests.push(JSON.parse(String(init?.body)))
      return Response.json({ pull: 13 })
    }
    if (url.pathname === '/internal/catalog' && [editorOrigin, localEditor, foreignEditor].includes(url.origin)) {
      const { commit } = JSON.parse(String(init?.body))
      const source = preparedCatalogs.get(commit) ?? active.files
      return Response.json({
        commit,
        entries: [
          {
            key: resetKey,
            values: {
              de: JSON.parse(source.de).auth.passwordRecovery.request.submit,
              en: JSON.parse(source.en).auth.passwordRecovery.request.submit,
            },
            description: 'Fixture context',
            placeholders: [],
          },
          {
            key: sharedKey,
            values: {
              de: JSON.parse(source.de).website.chrome.navigation.clinicPartners,
              en: commit === sharedCommit ? sharedLabel : null,
            },
            description: 'Shared navigation',
            placeholders: [],
          },
          {
            key: moderationKey,
            values: {
              de: JSON.parse(source.de).website.inquiry.inbox.moderation.category['harassment-threats'],
              en: JSON.parse(source.en).website.inquiry.inbox.moderation.category['harassment-threats'],
            },
            description: 'Moderation category',
            placeholders: [],
          },
          {
            key: 'website.test.withoutPreview',
            values: { de: 'Test ohne Ziel', en: 'Text without a target' },
            description: 'Fixture placeholder',
            placeholders: [{ name: 'id', type: 'String' }],
          },
        ],
      })
    }
    if (url.href === editorOrigin + '/internal/prepare') {
      preparations++
      if (rejectPreparation) return new Response(null, { status: 503 })
      const { label, expectedCommit, key, locale } = JSON.parse(String(init?.body))
      const prior = preparedCatalogs.get(expectedCommit) ?? active.files
      const catalog = key ? { files: { ...prior } } : copyCandidate(label)
      if (key) {
        const bundle = JSON.parse(prior[locale as 'de' | 'en'])
        if (key === resetKey) bundle.auth.passwordRecovery.request.submit = label
        if (key === sharedKey) bundle.website.chrome.navigation.clinicPartners = label
        if (key === moderationKey) bundle.website.inquiry.inbox.moderation.category['harassment-threats'] = label
        catalog.files[locale as 'de' | 'en'] = JSON.stringify(bundle)
        if (key === sharedKey && locale === 'de') {
          const fallback = JSON.parse(prior.en)
          fallback.website.chrome.navigation.clinicPartners = label
          catalog.files.en = JSON.stringify(fallback)
        }
      }
      if (tamperPreparation) catalog.files.en = JSON.stringify({ auth: {} })
      if (held) {
        release.resolve()
        await held.promise
      }
      const commit =
        expectedCommit === active.commit
          ? firstCommit
          : expectedCommit === firstCommit
            ? secondCommit
            : expectedCommit === secondCommit
              ? englishCommit
              : expectedCommit === englishCommit
                ? sharedGermanCommit
                : expectedCommit === sharedGermanCommit
                  ? sharedCommit
                  : moderationCommit
      preparedCatalogs.set(commit, catalog.files)
      return Response.json({ ...catalog, commit })
    }
    return fetchFixture(input, init)
  })
  const previous = await payload.findGlobal({ slug: 'uiCopyDelivery', overrideAccess: true })
  const fixture = copyCandidate('Aktiver Reset-Text')
  const active = { ...fixture, commit: previous.activeCommit ?? fixture.commit }
  try {
    if (previous.activeCommit) {
      for (const locale of ['de', 'en'] as const) {
        storage.files.set(`/private-copy/catalogs/${active.commit}/${locale}.json`, active.files[locale])
      }
    } else {
      expect(
        (
          await handleEndpoints({
            config,
            request: new Request(websiteOrigin + '/api/ui-copy/initialize-preview', {
              method: 'POST',
              headers: await workflowHeaders(active),
              body: JSON.stringify(active),
            }),
          })
        ).status,
      ).toBe(200)
    }

    const unapproved = await editorRequest('active', { cookie: await signIn(user, 'oauth') })
    expect(unapproved.status).toBe(401)
    const view = await editorRequest('active', { cookie })
    expect(view.status).toBe(200)
    expect(await view.json()).toEqual({ commit: active.commit, label: 'Aktiver Reset-Text' })
    const start = await editorRequest('drafts', { cookie, body: {} })
    expect(start.status).toBe(201)
    const draft = await start.json()
    expect(draft).toEqual({
      id: expect.any(String),
      baseCommit: active.commit,
      baseSource: 'preview',
      label: 'Aktiver Reset-Text',
      commit: null,
      locale: 'de',
      lease: expect.any(String),
      previewPath: `/ui-copy-preview/${draft.id}/session/${draft.lease}`,
    })

    let originalIdentity = `${draft.id}/session/${draft.lease}`
    const draftMessages = (login = cookie, identity = originalIdentity, locale: 'de' | 'en' = 'de') =>
      sessions.run(login, () =>
        requestHeaders.run(new Headers({ [PERSONAL_COPY_PREVIEW_HEADER]: identity }), () =>
          personalRuntimeMessages(identity, locale),
        ),
      )
    function label(messages: Awaited<ReturnType<typeof personalRuntimeMessages>>) {
      const copy = messages as { auth?: { passwordRecovery: { request: { submit: string } } } } | null
      return copy?.auth?.passwordRecovery.request.submit
    }
    const save = (label: string, expectedCommit: string, login = cookie, oidcToken?: string) =>
      editorRequest(`drafts/${draft.id}/save`, {
        cookie: login,
        lease: draft.lease,
        oidcToken,
        body: { expectedCommit, label },
      })
    expect(label(await draftMessages())).toBe('Aktiver Reset-Text')
    expect(await draftMessages(otherSession)).toBeNull()
    expect((await save('Entfremdeter Text', active.commit, otherSession)).status).toBe(403)
    expect(preparations).toBe(0)

    const catalogFetch = await editorRequest('library', { cookie, oidcToken: 'website-catalog-invocation' })
    expect(catalogFetch.status).toBe(200)
    expect(editorRequests.at(-1)).toEqual({ path: '/internal/catalog', token: 'website-catalog-invocation' })

    held = signal()
    const one = save('Erste Fassung', active.commit, cookie, 'website-prepare-invocation')
    await release.promise
    try {
      expect((await save('Konkurrierende Fassung', active.commit)).status).toBe(409)
    } finally {
      held.resolve()
      held = undefined
    }
    expect(await (await one).json()).toEqual({ commit: firstCommit, label: 'Erste Fassung' })
    expect(editorRequests.at(-1)).toEqual({ path: '/internal/prepare', token: 'website-prepare-invocation' })
    expect(label(await draftMessages())).toBe('Erste Fassung')
    expect(await (await save('Erste Fassung', active.commit)).json()).toEqual({
      commit: firstCommit,
      label: 'Erste Fassung',
    })
    expect(preparations).toBe(1)

    const review = { draft: draft.id, pull: 13, ...copyCandidate('Erste Fassung'), commit: firstCommit }
    const identity = draft.id + '/' + firstCommit
    const reviewPath = `drafts/${draft.id}/review`
    const teamMessages = (login = cookie) =>
      sessions.run(login, () =>
        requestHeaders.run(new Headers({ [TEAM_COPY_REVIEW_HEADER]: identity }), () =>
          teamRuntimeMessages(identity, 'de'),
        ),
      )
    expect((await submitReview(review, await reviewHeaders(review))).status).toBe(409)
    expect(
      (await editorRequest(reviewPath, { cookie, lease: draft.lease, body: { commit: active.commit } })).status,
    ).toBe(409)
    expect(
      (await editorRequest(reviewPath, { cookie: otherSession, lease: draft.lease, body: { commit: firstCommit } }))
        .status,
    ).toBe(403)
    expect(
      (
        await editorRequest(reviewPath, {
          cookie,
          lease: draft.lease,
          oidcToken: 'website-review-invocation',
          body: { commit: firstCommit },
        })
      ).status,
    ).toBe(202)
    expect(editorRequests.at(-1)).toEqual({ path: '/internal/review', token: 'website-review-invocation' })
    expect(reviewRequests).toEqual([{ draft: draft.id, commit: firstCommit }])
    expect(await (await editorRequest(reviewPath, { cookie, lease: draft.lease })).json()).toEqual({ review: null })
    expect(await teamMessages()).toBeNull()

    const preparedReview = {
      url: '/ui-copy-review/' + identity,
      commit: firstCommit,
      changes: [{ label: 'Password reset button', before: 'Aktiver Reset-Text', after: 'Erste Fassung' }],
    }
    const blockedReviewEnglish = `/private-copy/catalogs/${firstCommit}/en.json`
    storage.blocked.add(blockedReviewEnglish)
    expect((await submitReview(review, await reviewHeaders(review))).status).toBe(503)
    expect(await teamMessages()).toBeNull()
    storage.blocked.clear()
    expect(await (await submitReview(review, await reviewHeaders(review))).json()).toEqual(preparedReview)
    expect(await (await submitReview(review, await reviewHeaders(review))).json()).toEqual(preparedReview)

    const retentionReq = await createLocalReq({}, payload)
    const day = 86_400_000
    const retentionStart = Date.now()
    const otherReviews = evidencePulls(await copyArtifacts(retentionReq))
      .filter((pull) => pull !== review.pull)
      .map((pull) => ({ pull, head: active.commit, state: 'open' as const }))
    const closedReview = (at: number) => [
      ...otherReviews,
      {
        pull: review.pull,
        head: firstCommit,
        state: 'closed' as const,
        closedAt: retentionStart - day,
        closureId: 1,
        observedAt: at,
      },
    ]
    expect((await editorRequest(`drafts/${draft.id}/end`, { cookie, lease: draft.lease, body: {} })).status).toBe(204)
    await collectCopyArtifacts(
      retentionReq,
      closedReview(retentionStart),
      await listOpenCopyDraftReferences(retentionReq),
      retentionStart,
    )
    const reopenedOnce = await editorRequest(`drafts/${draft.id}/open`, { cookie, body: {} })
    expect(reopenedOnce.status).toBe(200)
    draft.lease = (await reopenedOnce.json()).lease
    expect((await editorRequest(`drafts/${draft.id}/end`, { cookie, lease: draft.lease, body: {} })).status).toBe(204)
    await collectCopyArtifacts(
      retentionReq,
      closedReview(retentionStart + 30 * day),
      await listOpenCopyDraftReferences(retentionReq),
      retentionStart + 30 * day,
    )
    expect(label(await teamMessages())).toBe('Erste Fassung')
    const reopenedTwice = await editorRequest(`drafts/${draft.id}/open`, { cookie, body: {} })
    expect(reopenedTwice.status).toBe(200)
    draft.lease = (await reopenedTwice.json()).lease
    originalIdentity = `${draft.id}/session/${draft.lease}`

    const delivery = await editorRequest(`drafts/${draft.id}/delivery-status`, {
      cookie,
      lease: draft.lease,
      oidcToken: 'website-delivery-invocation',
    })
    expect(delivery.status).toBe(200)
    expect(await delivery.json()).toMatchObject({ status: 'awaiting-activation' })
    expect(editorRequests.at(-1)).toEqual({ path: '/internal/delivery-status', token: 'website-delivery-invocation' })
    const replacement = { ...review, files: { ...review.files, de: review.files.de + '\n' } }
    expect((await submitReview(replacement, await reviewHeaders(replacement))).status).toBe(409)
    expect(await (await editorRequest(reviewPath, { cookie, lease: draft.lease })).json()).toEqual({
      review: preparedReview,
    })
    expect(label(await teamMessages(otherSession))).toBe('Erste Fassung')
    expect(await teamMessages([])).toBeNull()
    await payload.update({
      collection: 'platformStaff',
      id: actor.id,
      data: { role: 'support' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })
    expect(await teamMessages(otherSession)).toBeNull()
    await payload.update({
      collection: 'platformStaff',
      id: actor.id,
      data: { role: 'admin' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })
    expect(label(await teamMessages(otherSession))).toBe('Erste Fassung')

    rejectPreparation = true
    expect((await save('Fehlgeschlagene Fassung', firstCommit)).status).toBe(503)
    rejectPreparation = false
    tamperPreparation = true
    expect((await save('Manipulierte Fassung', firstCommit)).status).toBe(422)
    tamperPreparation = false
    const blockedEnglish = `/private-copy/drafts/${draft.id}/catalogs/${secondCommit}/en.json`
    storage.blocked.add(blockedEnglish)
    expect((await save('Zweite Fassung', firstCommit)).status).toBe(503)
    expect(label(await draftMessages())).toBe('Erste Fassung')
    storage.blocked.clear()

    const two = await save('Zweite Fassung', firstCommit)
    expect(two.status).toBe(200)
    expect(label(await draftMessages())).toBe('Zweite Fassung')
    expect(label(await teamMessages(otherSession))).toBe('Erste Fassung')
    expect(await (await editorRequest(reviewPath, { cookie, lease: draft.lease })).json()).toEqual({
      review: preparedReview,
    })
    expect((await submitReview(review, await reviewHeaders(review))).status).toBe(409)
    expect(label(await runtimeMessages(new Headers({ [FRONTEND_PATH_HEADER]: RECOVERY_REQUEST_PATH }), 'de'))).toBe(
      'Aktiver Reset-Text',
    )
    expect((await editorRequest('drafts/' + draft.id + '/end', { cookie, lease: draft.lease, body: {} })).status).toBe(
      204,
    )
    expect(await draftMessages()).toBeNull()
    expect((await save('Wiederholte Fassung', secondCommit)).status).toBe(410)

    const drafts = await editorRequest('drafts', { cookie: otherSession })
    expect((await drafts.json()).drafts).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: draft.id, commit: secondCommit, locale: 'de' })]),
    )
    expect(await (await editorRequest('drafts', { cookie: outsiderSession })).json()).toEqual({ drafts: [] })
    const reopenPath = `drafts/${draft.id}/open`
    expect((await editorRequest(reopenPath, { cookie: outsiderSession, body: {} })).status).toBe(404)
    const reopened = await editorRequest(reopenPath, { cookie: otherSession, body: {} })
    expect(reopened.status).toBe(200)
    const reopenedDraft = await reopened.json()
    expect(reopenedDraft.lease).not.toBe(draft.lease)
    const reopenedIdentity = `${draft.id}/session/${reopenedDraft.lease}`
    expect(label(await draftMessages(otherSession, reopenedIdentity))).toBe('Zweite Fassung')
    expect(await draftMessages(cookie, reopenedIdentity)).toBeNull()
    expect(await draftMessages(otherSession)).toBeNull()
    const language = await editorRequest(`drafts/${draft.id}/language`, {
      cookie: otherSession,
      lease: reopenedDraft.lease,
      body: { locale: 'en' },
    })
    expect(language.status).toBe(204)
    const reopenedAgain = await (await editorRequest(reopenPath, { cookie, body: {} })).json()
    expect(reopenedAgain.locale).toBe('en')
    expect(await draftMessages(otherSession, reopenedIdentity)).toBeNull()
    expect(label(await draftMessages(cookie, `${draft.id}/session/${reopenedAgain.lease}`, 'en'))).toBe(
      JSON.parse(fixture.files.en).auth.passwordRecovery.request.submit,
    )
    const readLibrary = await editorRequest(`drafts/${draft.id}/library`, { cookie, lease: reopenedAgain.lease })
    expect(readLibrary.status).toBe(200)
    const catalog = await readLibrary.json()
    expect(catalog.commit).toBe(secondCommit)
    expect(catalog.usage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'website.inquiry.form.consent', editable: false }),
        expect.objectContaining({ key: 'website.chrome.footer.disclaimer', editable: false }),
        expect.objectContaining({ key: 'website.chrome.footer.copyright', editable: false }),
        expect.objectContaining({ key: 'website.listingComparison.title', editable: true }),
        expect.objectContaining({ key: 'website.listingComparison.disclaimer', editable: false }),
        expect.objectContaining({ key: 'website.aboutPage.compare', editable: true }),
        expect.objectContaining({ key: 'website.aboutPage.boundary3Title', editable: false }),
        expect.objectContaining({ key: 'auth.passwordRecovery.request.sending', editable: true, states: [] }),
        expect.objectContaining({ key: 'auth.passwordRecovery.request.invalidRequest', editable: true, states: [] }),
      ]),
    )
    expect(catalog.entries).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: 'website.test.withoutPreview' })]),
    )
    expect(catalog.usage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          key: 'auth.passwordRecovery.request.submit',
          states: expect.arrayContaining([
            expect.objectContaining({
              paths: { de: '/auth/password/reset/expired', en: '/en/auth/password/reset/expired' },
            }),
          ]),
        }),
      ]),
    )
    expect(
      (await editorRequest(`drafts/${draft.id}/library`, { cookie: outsiderSession, lease: reopenedAgain.lease }))
        .status,
    ).toBe(403)
    const english = await editorRequest(`drafts/${draft.id}/save`, {
      cookie,
      lease: reopenedAgain.lease,
      body: {
        expectedCommit: secondCommit,
        locale: 'en',
        key: 'auth.passwordRecovery.request.submit',
        label: 'Ask for a reset',
      },
    })
    expect(await english.json()).toEqual({
      commit: englishCommit,
      label: 'Ask for a reset',
    })
    expect(label(await draftMessages(cookie, `${draft.id}/session/${reopenedAgain.lease}`, 'en'))).toBe(
      'Ask for a reset',
    )
    expect(label(await draftMessages(cookie, `${draft.id}/session/${reopenedAgain.lease}`))).toBe('Zweite Fassung')
    expect(label(await teamMessages(otherSession))).toBe('Erste Fassung')

    const selectLanguage = (locale: 'de' | 'en') =>
      editorRequest(`drafts/${draft.id}/language`, { cookie, lease: reopenedAgain.lease, body: { locale } })
    const editCopy = (body: { expectedCommit: string; key: string; locale: 'de' | 'en'; label: string }) =>
      editorRequest(`drafts/${draft.id}/save`, { cookie, lease: reopenedAgain.lease, body })
    expect((await selectLanguage('de')).status).toBe(204)
    expect(
      (await editCopy({ expectedCommit: englishCommit, locale: 'de', key: resetKey, label: 'Text {unknown}' })).status,
    ).toBe(422)
    const german = await editCopy({ expectedCommit: englishCommit, locale: 'de', key: sharedKey, label: germanShared })
    expect(await german.json()).toEqual({ commit: sharedGermanCommit, label: germanShared })
    const fallback = await draftMessages(cookie, `${draft.id}/session/${reopenedAgain.lease}`, 'en')
    expect(fallback).toMatchObject({ website: { chrome: { navigation: { clinicPartners: germanShared } } } })
    expect((await selectLanguage('en')).status).toBe(204)
    const saveShared = (key = sharedKey) =>
      editCopy({ expectedCommit: sharedGermanCommit, locale: 'en', key, label: sharedLabel })
    expect((await saveShared('cookieConsent.settings.title')).status).toBe(422)
    expect((await saveShared('website.__proto__.title')).status).toBe(422)
    expect((await saveShared('website.inquiry.form.consent')).status).toBe(422)
    expect((await saveShared('website.chrome.footer.disclaimer')).status).toBe(422)
    expect((await saveShared('website.chrome.footer.copyright')).status).toBe(422)
    expect((await saveShared('website.clinicProfile.privacy.messagesDescription')).status).toBe(422)
    expect(await (await saveShared()).json()).toEqual({ commit: sharedCommit, label: sharedLabel })
    expect(await (await saveShared()).json()).toEqual({ commit: sharedCommit, label: sharedLabel })
    const sharedMessages = await draftMessages(cookie, `${draft.id}/session/${reopenedAgain.lease}`, 'en')
    expect(sharedMessages).toMatchObject({
      website: { chrome: { navigation: { clinicPartners: sharedLabel } } },
      auth: { passwordRecovery: { request: { submit: 'Ask for a reset' } } },
    })
    expect(
      (await editorRequest(reviewPath, { cookie, lease: reopenedAgain.lease, body: { commit: sharedCommit } })).status,
    ).toBe(202)
    const files = preparedCatalogs.get(sharedCommit)!
    const sharedReview = { draft: draft.id, pull: 13, commit: sharedCommit, files }
    const rematerialized = { ...sharedReview, files: { ...files, en: files.en + '\n' } }
    expect((await submitReview(rematerialized, await reviewHeaders(rematerialized))).status).toBe(422)
    const fixed = await submitReview(sharedReview, await reviewHeaders(sharedReview))
    expect(fixed.status).toBe(200)
    expect((await fixed.json()).changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: resetKey, locale: 'de', after: 'Zweite Fassung' }),
        expect.objectContaining({ key: resetKey, locale: 'en', after: 'Ask for a reset' }),
        expect.objectContaining({ key: sharedKey, locale: 'de', after: germanShared }),
        expect.objectContaining({ key: sharedKey, locale: 'en', after: sharedLabel }),
      ]),
    )
    expect(label(await teamMessages(otherSession))).toBe('Erste Fassung')

    const moderation = await editCopy({
      expectedCommit: sharedCommit,
      locale: 'en',
      key: moderationKey,
      label: 'Report harassment',
    })
    expect(await moderation.json()).toEqual({ commit: moderationCommit, label: 'Report harassment' })
    expect(await draftMessages(cookie, `${draft.id}/session/${reopenedAgain.lease}`, 'en')).toMatchObject({
      website: { inquiry: { inbox: { moderation: { category: { 'harassment-threats': 'Report harassment' } } } } },
    })

    preparedCatalogs.set(published.commit, published.files)
    vi.stubEnv('UI_COPY_PRODUCTION_READ_TOKEN', productionReader)
    const editorLibrary = async () => (await editorRequest('library', { cookie })).json()
    const productionBase = { source: 'production', commit: published.commit }
    expect(await editorLibrary()).toMatchObject({
      source: 'production',
      commit: published.commit,
      previewCommit: active.commit,
      draftBase: productionBase,
      entries: expect.arrayContaining([
        expect.objectContaining({
          key: resetKey,
          values: { de: JSON.parse(published.files.de).auth.passwordRecovery.request.submit, en: expect.any(String) },
        }),
      ]),
    })
    const startPublished = () => editorRequest('drafts', { cookie, body: productionBase })
    changeDuringOpen = true
    expect((await startPublished()).status).toBe(409)
    changeDuringOpen = false
    invalidProductionBytes = true
    expect((await startPublished()).status).toBe(503)
    invalidProductionBytes = false
    const openedPublished = await startPublished()
    expect(openedPublished.status).toBe(201)
    const productionDraft = await openedPublished.json()
    expect(productionDraft).toMatchObject({ baseCommit: published.commit, baseSource: 'production' })
    const productionIdentity = `${productionDraft.id}/session/${productionDraft.lease}`
    expect(label(await draftMessages(cookie, productionIdentity))).toBe(
      JSON.parse(published.files.de).auth.passwordRecovery.request.submit,
    )
    const productionBasePath = '/private-copy/drafts/' + productionDraft.id + '/catalogs/' + published.commit
    expect(storage.files.get(productionBasePath + '/en.json')).toBe(published.files.en)
    expect(storage.files.get(productionBasePath + '/de.json')).toBe(published.files.de)
    expect(
      await (
        await editorRequest(`drafts/${productionDraft.id}/delivery-status`, { cookie, lease: productionDraft.lease })
      ).json(),
    ).toMatchObject({
      productionCommit: published.commit,
      previewCommit: active.commit,
      productionState: 'active',
      status: 'draft',
    })
    for (const next of ['disabled', 'uninitialized', 'unavailable'] as const) {
      productionState = next
      expect(await editorLibrary()).toMatchObject({
        source: 'preview',
        commit: active.commit,
        productionState: next,
        draftBase: next === 'unavailable' ? null : { source: 'preview', commit: active.commit },
      })
    }
    expect(label(await draftMessages(cookie, productionIdentity))).toBe(
      JSON.parse(published.files.de).auth.passwordRecovery.request.submit,
    )
    vi.stubEnv('UI_COPY_PRODUCTION_READ_TOKEN', undefined)

    const callsBeforeDeniedRequests = editorRequests.length
    expect((await editorRequest('library', { cookie, origin: foreignEditor })).status).toBe(403)
    vi.stubEnv('UI_COPY_EDITOR_ORIGIN', foreignEditor)
    expect(
      (await editorRequest('library', { cookie, origin: foreignEditor, oidcToken: 'outside-invocation' })).status,
    ).toBe(503)
    vi.stubEnv('UI_COPY_EDITOR_ORIGIN', `${editorOrigin}/internal`)
    expect((await editorRequest('library', { cookie, oidcToken: 'invalid-origin-invocation' })).status).toBe(403)
    expect(editorRequests).toHaveLength(callsBeforeDeniedRequests)

    vi.stubEnv('VERCEL', undefined)
    vi.stubEnv('UI_COPY_EDITOR_ORIGIN', localEditor)
    const inconsistent = await editorRequest('library', {
      cookie,
      origin: localEditor,
      oidcToken: 'local-header-fixture',
    })
    expect(inconsistent.status).toBe(401)
    expect(await inconsistent.json()).toEqual({ error: 'sign_in_required' })
    expect(editorRequests).toHaveLength(callsBeforeDeniedRequests)
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('UI_COPY_EDITOR_ORIGIN', editorOrigin)

    const expiring = await (await editorRequest('drafts', { cookie, body: {} })).json()
    const time = Date.now()
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => time + 9 * 60 * 60 * 1000)
    try {
      expect(
        (
          await editorRequest(`drafts/${expiring.id}/save`, {
            cookie,
            lease: expiring.lease,
            body: { expectedCommit: active.commit, label: 'Abgelaufene Fassung' },
          })
        ).status,
      ).toBe(410)
      expect(
        await sessions.run(cookie, () =>
          requestHeaders.run(new Headers({ [PERSONAL_COPY_PREVIEW_HEADER]: expiring.id }), () =>
            personalRuntimeMessages(expiring.id, 'de'),
          ),
        ),
      ).toBeNull()
    } finally {
      clock.mockRestore()
    }
  } finally {
    await payload.delete({ collection: 'platformStaff', id: actor.id, overrideAccess: true })
    await payload.delete({ collection: 'platformStaff', id: outsider.id, overrideAccess: true })
    await storage.close()
  }
})

const releasePin = 'b'.repeat(40)
const namespace = 'findmydoc:ui-copy:preview:'
const repo = 'findmydoc-platform/ui-copy/.github/workflows/'
const fullSha = (value: string) => value.repeat(40)

function releaseHeaders(body: object, action: string, operationId: string, extra = {}) {
  return workflowHeaders(
    body,
    {
      workflow_ref: repo + 'release-website-copy.yml@refs/heads/main',
      job_workflow_ref: repo + 'run-website-copy-release.yml@' + releasePin,
      job_workflow_sha: pin,
      actor_id: '77',
      run_id: operationId,
      sha: fullSha('8'),
      ...extra,
    },
    undefined,
    namespace + action + ':',
  )
}

const post = (path: string, body: object, headers: Headers) =>
  handleEndpoints({
    config,
    request: new Request('https://payload-http-boundary.test/api/ui-copy/' + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  })

it('activates verified exact review bytes, serializes competing requests, and retries invalidation before confirming rollback', async () => {
  const storage = await previewStorage()
  stubPreviewWorkflow()
  vi.stubEnv('UI_COPY_RELEASE_WORKFLOW_SHA', releasePin)
  vi.stubEnv('UI_COPY_RELEASE_OPERATOR_IDS', '77,78')
  const payload = await getPayload({ config })
  const req = await createLocalReq({}, payload)
  const global = await payload.findGlobal({ slug: 'uiCopyDelivery', overrideAccess: true })
  const initialized = global.activeCommit === candidate().commit ? candidate() : candidate('Parallelversand')
  const bootstrap = { ...initialized, commit: global.activeCommit }
  const alpha = { ...candidate('Text aus Testprüfung A'), commit: fullSha('1') }
  const beta = { ...candidate('Text aus Testprüfung B'), commit: fullSha('2') }
  const rival = { ...candidate('Text aus Testprüfung C'), commit: fullSha('3') }
  const invalid = { ...candidate('Unerwartetes {argument}'), commit: fullSha('4') }

  try {
    expect(await storeApprovedCatalog(bootstrap.commit, bootstrap.files)).toBe('stored')
    async function prepareReview(item: typeof alpha, pull: number) {
      const draft = randomUUID()
      const digests = { de: contentDigest(item.files.de), en: contentDigest(item.files.en) }
      await storeApprovedCatalog(item.commit, item.files)
      await recordCopyReview(req, draft, {
        commit: item.commit,
        pull,
        before: 'Synthetische Altversion',
        after: 'Synthetische Review-Fassung',
        digests,
      })
      return { draft, pull, commit: item.commit, digests }
    }

    async function state(operationId: string) {
      const body = { operationId }
      const response = await post('release-state', body, await releaseHeaders(body, 'state', operationId))
      return { status: response.status, ...(await response.json().catch(() => ({}))) }
    }

    async function submit(body: object, action: string, operationId: string, extra = {}) {
      return post('release', body, await releaseHeaders(body, action, operationId, extra))
    }

    const first = await prepareReview(alpha, 101)
    const second = await prepareReview(beta, 102)
    const competing = await prepareReview(rival, 103)
    const incompatible = await prepareReview(invalid, 104)
    const initial = await state('100')
    const activate = (item: typeof first, operationId: string, oldState = initial) => ({
      action: 'activate',
      operationId,
      expectedActive: oldState.activeCommit,
      expectedVersion: oldState.version,
      ...item,
    })
    expect((await submit(activate(first, '100'), 'activate', '100', { job_workflow_sha: fullSha('f') })).status).toBe(
      403,
    )
    expect((await submit(activate(first, '100'), 'rollback', '100')).status).toBe(403)
    expect((await submit(activate(incompatible, '100'), 'activate', '100')).status).toBe(422)

    const wrong = activate(first, '100')
    wrong.digests = { ...wrong.digests, en: 'f'.repeat(64) }
    expect((await submit(wrong, 'activate', '100')).status).toBe(409)
    expect((await state('100')).activeCommit).toBe(bootstrap.commit)

    vi.mocked(revalidateTag).mockClear()
    const firstSuccess = await submit(activate(first, '100'), 'activate', '100')
    expect(firstSuccess.status).toBe(200)
    expect(await firstSuccess.json()).toEqual({ activeCommit: first.commit, rollbackCommits: [bootstrap.commit] })
    expect(vi.mocked(revalidateTag)).toHaveBeenCalledExactlyOnceWith('global:uiCopyDelivery', { expire: 0 })

    const afterFirst = await state('101')
    const attempts = await Promise.all([
      submit(activate(second, '101', afterFirst), 'activate', '101'),
      submit(activate(competing, '102', afterFirst), 'activate', '102'),
    ])
    expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409])
    const reissued = await state('100')
    expect(reissued.completed).toBe(true)
    expect((await submit(activate(first, '100', reissued), 'activate', '100')).status).toBe(409)

    const afterSecond = await state('103')
    const rollback = {
      action: 'rollback',
      operationId: '103',
      expectedActive: afterSecond.activeCommit,
      expectedVersion: afterSecond.version,
      ...first,
    }
    vi.mocked(revalidateTag).mockImplementationOnce(() => {
      throw new Error('Synthetic cache error')
    })
    const failed = await submit(rollback, 'rollback', '103')
    expect(failed.status).toBe(500)
    expect(await failed.json()).toMatchObject({ activeCommit: first.commit, error: 'revalidation_failed' })
    expect((await state('104')).status).toBe(409)

    const retried = await submit(rollback, 'rollback', '103', { run_attempt: '2' })
    expect(retried.status).toBe(200)
    expect(await retried.json()).toEqual({
      activeCommit: first.commit,
      rollbackCommits: [afterSecond.activeCommit, bootstrap.commit],
    })
    expect((await state('103')).completed).toBe(true)

    const beforeBootstrap = await state('105')
    const proof = beforeBootstrap.bootstrap
    const initialPull = bootstrap.commit === candidate().commit ? null : 92
    expect(proof).toMatchObject({ commit: bootstrap.commit, pull: initialPull })
    const rollbackBootstrap = {
      action: 'rollback',
      operationId: '105',
      expectedActive: beforeBootstrap.activeCommit,
      expectedVersion: beforeBootstrap.version,
      ...proof,
      pull: initialPull ?? 91,
    }
    if (initialPull !== null)
      expect((await submit({ ...rollbackBootstrap, pull: 999 }, 'rollback', '105')).status).toBe(409)
    const english = `/private-copy/catalogs/${bootstrap.commit}/en.json`
    storage.files.set(english, bootstrap.files.en + '\n')
    expect((await submit(rollbackBootstrap, 'rollback', '105')).status).toBe(409)
    storage.files.set(english, bootstrap.files.en)
    expect((await submit(rollbackBootstrap, 'rollback', '105')).status).toBe(200)
    const restored = await runtimeMessages(new Headers({ [FRONTEND_PATH_HEADER]: RECOVERY_REQUEST_PATH }), 'de')
    expect(restored).toMatchObject(JSON.parse(bootstrap.files.de))
  } finally {
    await storage.close()
    vi.unstubAllEnvs()
  }
})

it('promotes only exact reviewed bytes into Production and rolls back from Production storage', async () => {
  const storage = await previewStorage()
  const operatorId = '87'
  const pin = fullSha('7')
  vi.stubEnv('UI_COPY_PRODUCTION_RELEASE_WORKFLOW_SHA', pin)
  vi.stubEnv('UI_COPY_PRODUCTION_RELEASE_OPERATOR_IDS', operatorId)
  const payload = await getPayload({ config })
  const req = await createLocalReq({}, payload)
  const copyReadToken = randomUUID()
  vi.stubEnv('UI_COPY_PRODUCTION_READ_TOKEN', copyReadToken)
  const label = 'Produktionsfreigabe aus der Prüfung'
  const original = 'Ursprüngliche Produktionsfassung'
  const first = { ...candidate(original), commit: fullSha('6') }
  const second = { ...candidate(label), commit: fullSha('7') }
  const incompatible = { ...candidate('Inkompatibler {parameter}'), commit: fullSha('b') }

  const identity = (item: typeof first, pull: number) => ({
    draft: randomUUID(),
    pull,
    commit: item.commit,
    digests: { de: contentDigest(item.files.de), en: contentDigest(item.files.en) },
  })
  const base = identity(first, 510)
  const review = identity(second, 511)
  const invalid = identity(incompatible, 512)

  async function productionRequest(path: string, action: string, body: object, runId: string, claims = {}) {
    return post(
      path,
      body,
      await workflowHeaders(
        body,
        {
          workflow_ref: repo + 'release-website-copy-production.yml@refs/heads/main',
          job_workflow_ref: repo + 'run-website-copy-production-release.yml@' + pin,
          job_workflow_sha: pin,
          actor_id: operatorId,
          run_id: runId,
          ...claims,
        },
        undefined,
        'findmydoc:ui-copy:production:' + action + ':',
      ),
    )
  }
  async function snapshot(id: string) {
    const response = await productionRequest('release-state', 'state', { operationId: id }, id)
    expect(response.status).toBe(200)
    return response.json()
  }
  async function transition(candidate: typeof review, action: 'activate' | 'rollback', id: string) {
    const state = await snapshot(id)
    return productionRequest(
      'release',
      action,
      {
        action,
        operationId: id,
        expectedActive: state.activeCommit,
        expectedVersion: state.version,
        ...candidate,
      },
      id,
    )
  }
  const readPublished = (body: object, provided = copyReadToken) =>
    post('published-state', body, new Headers({ authorization: 'CopyRead ' + provided }))
  const publicCopy = () => runtimeMessages(new Headers({ [FRONTEND_PATH_HEADER]: '/a-published-cms-page' }), 'de')
  const stage = (meta: typeof review, files: typeof second.files, id: string) =>
    productionRequest('release-stage', 'stage', { ...meta, files }, id)

  try {
    expect((await readPublished({})).status).toBe(404)
    await storeApprovedCatalog(second.commit, second.files)
    await recordCopyReview(req, review.draft, review)
    const proof = await productionRequest('promotion-proof', 'promotion-proof', review, '511')
    expect(proof.status).toBe(200)
    expect(await proof.json()).toEqual({ commit: second.commit, digests: review.digests })
    expect(
      (
        await productionRequest(
          'promotion-proof',
          'promotion-proof',
          {
            ...review,
            digests: { ...review.digests, en: '0'.repeat(64) },
          },
          '511',
        )
      ).status,
    ).toBe(409)
    expect((await stage(base, first.files, '510')).status).toBe(403)

    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    vi.stubEnv('UI_COPY_RUNTIME_PRODUCTION', 'false')
    expect((await readPublished({}, randomUUID())).status).toBe(403)
    expect(await (await readPublished({})).json()).toEqual({ state: 'disabled' })
    expect((await productionRequest('promotion-proof', 'promotion-proof', review, '511')).status).toBe(403)
    expect(
      (
        await post(
          'release-state',
          { operationId: '510' },
          await releaseHeaders({ operationId: '510' }, 'state', '510'),
        )
      ).status,
    ).toBe(403)
    expect((await stage(invalid, incompatible.files, '512')).status).toBe(422)
    expect((await stage(base, second.files, '510')).status).toBe(409)

    const beforeStage = (await snapshot('510')).activeCommit
    const blockedProductionEnglish = `/private-copy/production/catalogs/${first.commit}/en.json`
    storage.blocked.add(blockedProductionEnglish)
    expect((await stage(base, first.files, '510')).status).toBe(503)
    expect((await copyArtifacts(req)).find(({ commit }) => commit === first.commit)).toMatchObject({
      commit: first.commit,
      state: 'ready',
      unprotectedSince: null,
    })
    expect((await snapshot('510')).activeCommit).toBe(beforeStage)
    storage.blocked.clear()
    expect((await stage(base, first.files, '510')).status).toBe(200)
    expect((await transition(base, 'activate', '510')).status).toBe(200)
    expect(await publicCopy()).toBeNull()

    vi.stubEnv('UI_COPY_RUNTIME_PRODUCTION', 'true')
    expect((await publicCopy())?.auth).toMatchObject({ passwordRecovery: { request: { submit: original } } })
    expect((await stage(review, second.files, '511')).status).toBe(200)
    expect((await transition(review, 'activate', '511')).status).toBe(200)
    expect((await readPublished({ catalogCommit: first.commit })).status).toBe(409)
    const publishedStatus = await readPublished({ historicalCommit: first.commit })
    expect(publishedStatus.headers.get('cache-control')).toBe('private, no-store')
    expect(await publishedStatus.json()).toEqual({ state: 'active', commit: second.commit, previouslyActive: true })
    expect(await (await readPublished({ catalogCommit: second.commit })).json()).toEqual({
      state: 'active',
      commit: second.commit,
      catalog: { files: second.files, digests: review.digests },
    })
    expect((await publicCopy())?.auth).toMatchObject({ passwordRecovery: { request: { submit: label } } })
    const { digests, ...baseIdentity } = base
    const receipt = await productionRequest('release-receipt', 'receipt', baseIdentity, '512')
    expect(receipt.status).toBe(200)
    expect(await receipt.json()).toEqual({ commit: first.commit, digests })
    expect((await transition(base, 'rollback', '512')).status).toBe(200)
    expect((await publicCopy())?.auth).toMatchObject({ passwordRecovery: { request: { submit: original } } })
    expect(storage.files.get('/private-copy/production/catalogs/' + first.commit + '/de.json')).toBe(first.files.de)
    expect(storage.files.get('/private-copy/catalogs/' + second.commit + '/de.json')).toBe(second.files.de)
  } finally {
    await storage.close()
  }
})

it('counts 30 continuous unprotected days and preserves references when review evidence is incomplete', async () => {
  const storage = await previewStorage()
  const payload = await getPayload({ config })
  const req = await createLocalReq({}, payload)
  const draft = randomUUID()
  const prepared = { ...candidate('Letzter guter Entwurf'), commit: fullSha('5') }
  const day = 24 * 60 * 60 * 1000
  const files = [
    '/private-copy/drafts/' + draft + '/catalogs/' + prepared.commit + '/de.json',
    '/private-copy/drafts/' + draft + '/catalogs/' + prepared.commit + '/en.json',
  ]
  const ref = { draft, commit: prepared.commit }
  const protectedDraft = { draft, baseCommit: fullSha('1'), preparedCommit: prepared.commit }
  const openReviews = evidencePulls(await copyArtifacts(req)).map((pull) => ({
    pull,
    head: fullSha('1'),
    state: 'open' as const,
  }))

  try {
    await registerCopyArtifact(req, ref)
    await storeDraftCatalog(draft, prepared.commit, prepared.files)
    expect(await collectCopyArtifacts(req, [], [], 0)).toBeNull()
    expect(await collectCopyArtifacts(req, openReviews, [], 0)).not.toBeNull()
    expect(await expiredCopyArtifact(req, ref)).toBe(false)
    expect(await collectCopyArtifacts(req, openReviews, [protectedDraft], 29 * day)).not.toBeNull()
    expect(await expiredCopyArtifact(req, ref)).toBe(false)
    expect(await collectCopyArtifacts(req, openReviews, [], 30 * day)).not.toBeNull()
    expect(await expiredCopyArtifact(req, ref)).toBe(false)
    expect(await collectCopyArtifacts(req, openReviews, [], 59 * day)).not.toBeNull()
    expect(await expiredCopyArtifact(req, ref)).toBe(false)
    expect(files.every((key) => storage.files.has(key))).toBe(true)

    expect(await collectCopyArtifacts(req, openReviews, [], 60 * day)).toMatchObject({ removed: 1 })
    expect(files.every((key) => !storage.files.has(key))).toBe(true)
    expect(await expiredCopyArtifact(req, ref)).toBe(true)
  } finally {
    await storage.close()
    vi.unstubAllEnvs()
  }
})

it('retires a closed team review only after an uninterrupted observed window and fences concurrent reopens', async () => {
  const draft = randomUUID()
  const commit = fullSha('9')
  const pull = 205
  const files = candidate('Beendete synthetische Teamprüfung').files
  const removalStarted = signal()
  const allowRemoval = signal()
  const storage = await previewStorage({
    async beforeRemove(paths) {
      if (!paths.some((path) => path.startsWith('catalogs/' + commit + '/'))) return
      removalStarted.resolve()
      await allowRemoval.promise
    },
  })
  const payload = await getPayload({ config })
  const req = await createLocalReq({}, payload)
  const review = { draft, pull }
  const ref = { commit, review }
  const day = 86_400_000
  const start = Date.UTC(2026, 2, 22)
  const at = (days: number) => start + days * day
  const catalogPaths = ['de', 'en'].map((locale) => '/private-copy/catalogs/' + commit + '/' + locale + '.json')
  const kept = () => catalogPaths.every((path) => storage.files.has(path))

  try {
    await storeApprovedCatalog(commit, files)
    await recordCopyReview(req, draft, {
      commit,
      pull,
      before: 'Synthetische Altversion',
      after: 'Synthetische Review-Fassung',
      digests: { de: contentDigest(files.de), en: contentDigest(files.en) },
    })
    const otherReviews = evidencePulls(await copyArtifacts(req))
      .filter((other) => other !== pull)
      .map((other) => ({ pull: other, head: fullSha('1'), state: 'open' as const }))
    const closed = (closureId: number, closedAt: number, observedAt: number) => [
      ...otherReviews,
      { pull, head: commit, state: 'closed' as const, closedAt, closureId, observedAt },
    ]
    const open = [...otherReviews, { pull, head: commit, state: 'open' as const }]
    const authored = { draft, baseCommit: fullSha('1'), preparedCommit: commit }

    expect(await collectCopyArtifacts(req, closed(10, at(-1), at(0)), [], at(0))).toMatchObject({
      marked: expect.any(Number),
    })
    expect(kept()).toBe(true)

    await collectCopyArtifacts(req, closed(20, at(33), at(35)), [], at(35))
    expect(kept()).toBe(true)
    await collectCopyArtifacts(req, open, [], at(40))
    await collectCopyArtifacts(req, closed(30, at(41), at(42)), [authored], at(42))
    await collectCopyArtifacts(req, closed(30, at(41), at(80)), [authored], at(80))
    expect(kept()).toBe(true)
    await collectCopyArtifacts(req, closed(30, at(41), at(81)), [], at(81))

    expect(await collectCopyArtifacts(req, closed(30, at(41), at(109)), [], at(111))).toBeNull()
    await collectCopyArtifacts(req, closed(30, at(41), at(110)), [], at(110))
    expect(kept()).toBe(true)

    const deleting = withUiCopyDeliveryGuard(req, () =>
      collectCopyArtifacts(req, closed(30, at(41), at(111)), [], at(111)),
    )
    const deletionStarted = await Promise.race([removalStarted.promise.then(() => true), deleting.then(() => false)])
    expect(deletionStarted).toBe(true)
    expect(await expiredCopyArtifact(req, ref)).toBe(true)
    const concurrent = await createLocalReq({}, payload)
    expect(await withUiCopyDeliveryGuard(concurrent, () => registerCopyArtifact(concurrent, ref))).toBeNull()
    allowRemoval.resolve()
    expect(await deleting).toMatchObject({ removed: 1 })

    expect(evidencePulls(await copyArtifacts(req))).not.toContain(pull)
    expect(await collectCopyArtifacts(req, open, [], at(112))).toBeNull()
    expect(await collectCopyArtifacts(req, otherReviews, [authored], at(112))).not.toBeNull()
    await expect(registerCopyArtifact(req, ref)).rejects.toThrow()
    expect(await expiredCopyArtifact(req, ref)).toBe(true)
    expect(catalogPaths.some((path) => storage.files.has(path))).toBe(false)
  } finally {
    allowRemoval.resolve()
    await storage.close()
    vi.unstubAllEnvs()
  }
})
