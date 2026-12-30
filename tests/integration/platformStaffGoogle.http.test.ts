import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { createLocalReq, getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { POST } from '@/app/api/auth/workspace/route'
import { POST as loginWithPassword } from '@/app/api/auth/login/route'
import { signOutAction } from '@/app/(frontend)/logout/signOutAction'
import { loadPageRoute } from '@/app/(frontend)/_data/loadPageRoute'
import { proxy } from '@/proxy'
import { PUBLIC_SITE_MODE_REQUEST_HEADER, TEMPORARY_LANDING_MODE_REQUEST_HEADER } from '@/features/temporaryLandingMode'
import { currentCopyAuthor } from '@/features/uiCopy/author/session'
import type { PlatformStaff } from '@/payload-types'
import { buildRichText } from '../fixtures/richText'
import {
  previewOrigin,
  workspaceClient,
  workspaceOrigin as developmentOrigin,
  workspaceProvider,
} from '../fixtures/workspaceSignIn'

const requestHeaders = vi.hoisted(() => new Headers())
vi.mock('@/posthog/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/posthog/api')>()),
  identifyPostHogActor: vi.fn(),
}))
const browser = vi.hoisted(() => new Map<string, string>())
vi.mock('@/features/temporaryLandingMode/resolver', () => ({ resolveHoldingMode: async () => ({ mode: 'holding' }) }))
vi.mock('next/headers.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/headers.js')>()),
  draftMode: async () => ({ isEnabled: true }),
  headers: async () => new Headers(requestHeaders),
  cookies: async () => ({
    getAll: () => Array.from(browser, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => (value ? browser.set(name, value) : browser.delete(name)),
  }),
}))

describe.each(['development', 'preview'] as const)('Workspace sign-in and staff access in %s', (target) => {
  const workspaceOrigin = target === 'preview' ? previewOrigin : developmentOrigin
  async function request(
    body: unknown,
    cookie?: string,
    origin = workspaceOrigin,
    destinationOrigin = workspaceOrigin,
  ) {
    const response = await POST(
      new NextRequest(destinationOrigin + '/api/auth/workspace', {
        method: 'POST',
        headers: {
          ...Object.fromEntries(requestHeaders),
          origin,
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    )
    expect(response.headers.get('cache-control')).toContain('no-store')
    return response
  }

  const bearer = (value: string) =>
    new Headers({ ...Object.fromEntries(requestHeaders), Authorization: 'Bearer ' + value })

  let payload: Payload
  let staff: PlatformStaff
  let provider: Awaited<ReturnType<typeof workspaceProvider>>
  const subject = randomUUID()
  const email = 'workspace-' + subject + '@findmydoc.eu'

  beforeAll(async () => {
    payload = await getPayload({ config })
    staff = await payload.create({
      collection: 'platformStaff',
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true },
      data: { firstName: 'Google', lastName: 'Staff', email, role: 'admin', supabaseUserId: subject },
    })
  })

  function useProvider(next: typeof provider) {
    requestHeaders.set('host', new URL(next.origin).host)
    if (next.origin === previewOrigin) requestHeaders.set('x-vercel-oidc-token', next.oidc)
    else requestHeaders.delete('x-vercel-oidc-token')
    next.install()
    return next
  }

  beforeEach(async () => {
    browser.clear()
    provider = useProvider(await workspaceProvider(subject, email, target))
  })

  afterEach(() => {
    requestHeaders.delete('host')
    requestHeaders.delete('x-forwarded-host')
    requestHeaders.delete('x-vercel-oidc-token')
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    browser.clear()
  })

  afterAll(async () => {
    if (staff) await payload.delete({ collection: 'platformStaff', id: staff.id, overrideAccess: true })
  })

  async function prepare(overrides: Record<string, unknown> = {}) {
    const start = await request({ action: 'start' })
    expect(start.status).toBe(200)
    const result = await start.json()
    expect(result).toEqual({ clientId: workspaceClient, nonce: expect.stringMatching(/^[a-f0-9]{64}$/) })
    const challenge = start.headers.get('set-cookie')
    expect(challenge).toMatch(/HttpOnly/i)
    expect(challenge).toMatch(/SameSite=Strict/i)
    expect(challenge?.includes('; Secure')).toBe(target === 'preview')
    const credential = await provider.google(result.nonce, overrides)
    provider.auth.idToken = credential
    return { cookie: challenge!.split(';')[0], body: { action: 'complete', credential } }
  }

  async function signIn() {
    const attempt = await prepare()
    const result = await request(attempt.body, attempt.cookie)
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ ok: true })
    expect(browser.size).toBeGreaterThan(0)
    return attempt
  }

  const readStaff = (headers: Headers) =>
    handleEndpoints({
      config,
      request: new Request(workspaceOrigin + '/api/platformStaff/' + staff.id, { headers }),
    })
  const principal = async (headers: Headers) => (await payload.auth({ headers })).user
  const stored = () => payload.findByID({ collection: 'platformStaff', id: staff.id, depth: 0, overrideAccess: true })

  it('rejects challenges, extensions and live sessions issued in the other environment', async () => {
    await signIn()
    const pending = await prepare()
    const nonce = JSON.parse(Buffer.from(pending.body.credential.split('.')[1]!, 'base64url').toString('utf8')).nonce
    const other = await workspaceProvider(subject, email, target === 'development' ? 'preview' : 'development')
    useProvider(other)
    other.auth.idToken = pending.body.credential
    const replay = (body: unknown) => request(body, pending.cookie, other.origin, other.origin)
    expect(await principal(bearer(await other.session(provider.sessionId)))).toBeNull()
    expect((await replay({ action: 'extend', nonce })).status).toBe(403)
    expect((await replay(pending.body)).status).toBe(403)
    expect(other.calls).toMatchObject({ login: 0, directory: 0 })
  })

  it('requires the original host on Google login and every cookie or bearer request', async () => {
    await signIn()
    const token = await provider.session()
    for (const host of ['other.invalid', undefined]) {
      if (host) requestHeaders.set('host', host)
      else requestHeaders.delete('host')
      requestHeaders.set('x-forwarded-host', new URL(workspaceOrigin).host)
      expect(await principal(new Headers(requestHeaders))).toBeNull()
      expect(await principal(bearer(token))).toBeNull()
      expect((await request({ action: 'start' })).ok).toBe(false)
    }
    requestHeaders.delete('x-forwarded-host')
    requestHeaders.set('host', new URL(workspaceOrigin).host)
    expect(await principal(bearer(token))).toMatchObject({ id: staff.id })
  })

  it('approves only the verified session and preserves the existing staff identity and permissions', async () => {
    const initial = await stored()
    await signIn()
    expect(provider.calls).toMatchObject({ directory: 5, credentials: 2, login: 1, unexpected: 0 })
    expect(await principal(new Headers(requestHeaders))).toMatchObject({
      collection: 'platformStaff',
      id: staff.id,
      role: 'admin',
    })
    const refreshed = await provider.session()
    expect(refreshed).not.toBe(provider.auth.lastToken)
    const allowed = await readStaff(bearer(refreshed))
    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toMatchObject({ id: staff.id, role: 'admin' })
    const rejected = await handleEndpoints({
      config,
      request: new Request(workspaceOrigin + '/api/platformStaff', {
        method: 'POST',
        headers: {
          ...Object.fromEntries(requestHeaders),
          authorization: 'Bearer ' + refreshed,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          firstName: 'New',
          lastName: 'Staff',
          email: 'other-' + subject + '@findmydoc.eu',
          role: 'admin',
          supabaseUserId: randomUUID(),
        }),
      }),
    })
    expect([401, 403]).toContain(rejected.status)
    const unapproved = bearer(await provider.session(provider.secondSession))
    expect(await principal(unapproved)).toBeNull()
    expect([401, 403, 404]).toContain((await readStaff(unapproved)).status)
    expect(await stored()).toEqual(initial)
    expect(provider.calls.directory).toBe(5)
  })

  it('keeps the existing staff member as the author of a draft after Google sign-in', async () => {
    const post = await payload.create({
      collection: 'posts',
      context: { disableRevalidate: true },
      draft: true,
      depth: 0,
      data: {
        _status: 'draft',
        authors: [staff.id],
        content: buildRichText('Draft body'),
        excerpt: 'Draft summary',
        slug: 'workspace-' + subject,
        title: 'Staff draft',
      },
    })
    try {
      expect(post.authors).toEqual([staff.id])
      await signIn()
      const response = await handleEndpoints({
        config,
        request: new Request(workspaceOrigin + '/api/posts/' + post.id + '?draft=true&depth=0', {
          headers: bearer(await provider.session()),
        }),
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ id: post.id, authors: [staff.id] })
    } finally {
      await payload.delete({ collection: 'posts', id: post.id, context: { disableRevalidate: true } })
    }
  })

  function openHoldingPreview(path = '/staff-draft-preview') {
    const cookie = Array.from(browser, ([name, value]) => name + '=' + value).join('; ')
    return proxy(
      new NextRequest(workspaceOrigin + path, { headers: { ...Object.fromEntries(requestHeaders), cookie } }),
    )
  }

  it('uses only the Payload grant lookup for an Admin page in Holding mode', async () => {
    await signIn()
    const reads = vi.spyOn(payload, 'find')
    const grants = () => reads.mock.calls.filter(([query]) => query.collection === 'payload-kv')
    expect((await openHoldingPreview('/admin/account')).status).toBe(200)
    expect(grants()).toHaveLength(0)
    expect(await principal(new Headers(requestHeaders))).toMatchObject({ collection: 'platformStaff', id: staff.id })
    expect(grants()).toHaveLength(1)
    expect(provider.calls.directory).toBe(5)
  })

  it('keeps a copied draft cookie and a Holding URL subject to the live session deadline', async () => {
    await signIn()
    const preview = () => loadPageRoute(['staff-draft-preview'], 'en')
    expect(await preview()).toMatchObject({ draft: true })
    const reads = vi.spyOn(payload, 'find')
    const response = await openHoldingPreview()
    expect(reads.mock.calls.filter(([query]) => query.collection === 'payload-kv')).toHaveLength(1)
    expect(response.status).toBe(200)
    expect(response.headers.get('x-middleware-request-' + PUBLIC_SITE_MODE_REQUEST_HEADER)).toBe('holding')
    expect(response.headers.get('x-middleware-request-' + TEMPORARY_LANDING_MODE_REQUEST_HEADER)).toBeNull()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.advanceTimersByTime(30 * 60 * 1000)
    expect(await preview()).toMatchObject({ draft: false })
    expect((await openHoldingPreview()).status).toBe(404)
    expect(provider.calls.directory).toBe(5)
  })

  it('uses one keyed lookup per protected request without repeating Directory or penalizing password sessions', async () => {
    await signIn()
    const accepted = await provider.session()
    const calls = { ...provider.calls }
    const reads = vi.spyOn(payload, 'find')
    const approvals = () =>
      reads.mock.calls.map(([query]) => query).filter((query) => query.collection === 'payload-kv')
    const responses = await Promise.all(Array.from({ length: 20 }, () => readStaff(bearer(accepted))))
    expect(responses.map((r) => r.status)).toEqual(Array(20).fill(200))
    expect(approvals()).toHaveLength(20)
    for (const query of approvals()) {
      expect(query).toMatchObject({ limit: 1, pagination: false, where: { key: { equals: expect.any(String) } } })
      expect(JSON.stringify(query.where)).not.toContain(subject)
      expect(JSON.stringify(query.where)).not.toContain(provider.sessionId)
    }
    const googleCalls = provider.calls.users - calls.users
    reads.mockClear()
    const password = await provider.session(provider.secondSession, 'password')
    const beforePassword = provider.calls.users
    expect((await readStaff(bearer(password))).status).toBe(200)
    expect(approvals()).toHaveLength(0)
    expect(googleCalls).toBe(20 * (provider.calls.users - beforePassword))
    expect(provider.calls).toMatchObject({
      directory: calls.directory,
      credentials: calls.credentials,
      login: calls.login,
      unexpected: 0,
    })
  })

  it('permits editor operations only with the same staff session as the Payload request', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    const user = await principal(headers)
    if (!user) throw new Error('Missing staff user')
    const req = await createLocalReq({ user, req: { headers } }, payload)
    const reads = vi.spyOn(payload, 'find')
    expect(await currentCopyAuthor(req)).toEqual({ subject, session: provider.sessionId })
    req.headers.set('Authorization', 'Bearer ' + (await provider.session(provider.secondSession)))
    expect(await currentCopyAuthor(req)).toBe(401)
    expect(reads.mock.calls.filter(([query]) => query.collection === 'payload-kv')).toHaveLength(0)
  })

  const updateRole = (role: PlatformStaff['role']) =>
    payload.update({
      collection: 'platformStaff',
      id: staff.id,
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true },
      data: { role },
    })

  it.each(['support', 'content-manager'] as const)(
    'preserves %s permissions on direct and editor requests',
    async (role) => {
      try {
        await updateRole(role)
        const initial = await stored()
        provider.groups.set(provider.roleGroups.admin, { members: [] })
        provider.groups.set(provider.roleGroups[role], { members: [provider.direct] })
        await signIn()
        const headers = bearer(await provider.session())
        expect((await readStaff(headers)).status).toBe(200)
        const user = await principal(headers)
        if (!user) throw new Error('Missing staff user')
        expect(user).toMatchObject({ id: staff.id, role })
        const req = await createLocalReq({ user, req: { headers } }, payload)
        if (role === 'support') await expect(currentCopyAuthor(req)).rejects.toMatchObject({ status: 403 })
        else expect(await currentCopyAuthor(req)).toEqual({ subject, session: provider.sessionId })
        const change = await handleEndpoints({
          config,
          request: new Request(workspaceOrigin + '/api/platformStaff/' + staff.id, {
            method: 'PATCH',
            headers: {
              ...Object.fromEntries(requestHeaders),
              authorization: 'Bearer ' + (await provider.session()),
              'content-type': 'application/json',
            },
            body: JSON.stringify({ role: 'admin' }),
          }),
        })
        expect(change.status).toBe(403)
        expect(await stored()).toEqual(initial)
      } finally {
        await updateRole('admin')
      }
    },
  )

  it('extends only the sign-in window, requires a fresh credential and consumes it once across cookie versions', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { cookie, body } = await prepare({ exp: Math.floor(Date.now() / 1000) + 3600 })
    const nonce = JSON.parse(Buffer.from(body.credential.split('.')[1]!, 'base64url').toString('utf8')).nonce
    vi.advanceTimersByTime(240000)
    const extended = await request({ action: 'extend', nonce }, cookie)
    expect(extended.status).toBe(200)
    const nextCookie = extended.headers.get('set-cookie')!.split(';')[0]!
    expect(nextCookie).not.toEqual(cookie)
    vi.advanceTimersByTime(61000)
    expect((await request(body, nextCookie)).status).toBe(403)
    expect(provider.calls.login).toBe(0)
    const credential = await provider.google(nonce)
    provider.auth.idToken = credential
    expect((await request({ ...body, credential }, cookie)).status).toBe(403)
    expect((await request({ ...body, credential }, nextCookie)).status).toBe(200)
    expect((await request({ action: 'extend', nonce }, nextCookie)).status).toBe(403)
    expect((await request({ ...body, credential }, nextCookie)).ok).toBe(false)
    expect(provider.calls.login).toBe(1)
  })

  it('stops using a grant if the current staff role no longer agrees', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    expect(await principal(headers)).toMatchObject({ role: 'admin' })
    try {
      await updateRole('support')
      expect(await principal(headers)).toBeNull()
      expect((await openHoldingPreview()).status).toBe(404)
      expect([401, 403, 404]).toContain((await readStaff(headers)).status)
    } finally {
      await updateRole('admin')
    }
  })

  it('switches between staff and patient aliases in one browser without carrying Google access over', async () => {
    const staffId = randomUUID()
    const patientId = randomUUID()
    const support = provider.registerAlias('support-' + email, staffId, 'platform')
    const patient = provider.registerAlias('patient-' + email, patientId, 'patient')
    const passwordLogin = (credentials: typeof support) =>
      loginWithPassword(
        new NextRequest(workspaceOrigin + '/api/auth/login', {
          method: 'POST',
          headers: {
            ...Object.fromEntries(requestHeaders),
            origin: workspaceOrigin,
            'content-type': 'application/json',
          },
          body: JSON.stringify(credentials),
        }),
      )
    const active = () => principal(new Headers(requestHeaders))
    const logout = async () => {
      expect(await signOutAction()).toBe(true)
      expect(await active()).toBeNull()
      expect(browser.size).toBe(0)
    }
    try {
      const alias = await payload.create({
        collection: 'platformStaff',
        overrideAccess: true,
        context: { trustedPlatformStaffOps: true },
        data: { firstName: 'Alias', lastName: 'Staff', email: support.email, role: 'support', supabaseUserId: staffId },
      })
      const person = await payload.create({
        collection: 'patients',
        overrideAccess: true,
        data: { firstName: 'Alias', lastName: 'Patient', email: patient.email, supabaseUserId: patientId },
      })
      await signIn()
      expect(await active()).toMatchObject({ id: staff.id, role: 'admin' })
      await logout()
      expect((await passwordLogin({ ...support, password: patient.password })).status).toBe(401)
      expect(await active()).toBeNull()
      expect((await passwordLogin(support)).status).toBe(200)
      expect(await active()).toMatchObject({ collection: 'platformStaff', id: alias.id, role: 'support' })
      expect((await readStaff(new Headers(requestHeaders))).status).toBe(200)
      await logout()
      expect((await passwordLogin(patient)).status).toBe(200)
      expect(await active()).toMatchObject({ collection: 'patients', id: person.id })
      expect([401, 403, 404]).toContain((await readStaff(new Headers(requestHeaders))).status)
      await logout()
      expect((await passwordLogin(support)).status).toBe(200)
      expect(await active()).toMatchObject({ collection: 'platformStaff', id: alias.id, role: 'support' })
      await logout()
      expect(provider.calls).toMatchObject({ login: 1, directory: 5, unexpected: 0 })
    } finally {
      await payload.delete({
        collection: 'patients',
        overrideAccess: true,
        where: { supabaseUserId: { equals: patientId } },
      })
      await payload.delete({
        collection: 'platformStaff',
        overrideAccess: true,
        where: { supabaseUserId: { equals: staffId } },
      })
    }
  })

  it('does not replace an existing browser session when the linked staff email is an alias', async () => {
    const original = await stored()
    const primary = 'primary-' + email
    provider = useProvider(await workspaceProvider(subject, primary, target))
    browser.set('sb-offline-auth-token', 'previous-session')
    const { body, cookie } = await prepare()
    expect((await request(body, cookie)).status).toBe(403)
    expect(provider.calls).toMatchObject({ directory: 0, revocations: 1 })
    expect(Array.from(browser)).toEqual([['sb-offline-auth-token', 'previous-session']])
    expect(await stored()).toEqual(original)
  })

  it('cannot attach an unprovisioned subject to an existing staff email', async () => {
    const original = await stored()
    const unknown = randomUUID()
    provider = useProvider(await workspaceProvider(unknown, email, target))
    const { body, cookie } = await prepare()
    expect((await request(body, cookie)).ok).toBe(false)
    expect(browser.size).toBe(0)
    expect(provider.calls.directory).toBe(0)
    const matches = await payload.find({
      collection: 'platformStaff',
      overrideAccess: true,
      where: { supabaseUserId: { equals: unknown } },
    })
    expect(matches.totalDocs).toBe(0)
    expect(await stored()).toEqual(original)
  })

  it('does not renew an approval with a new access token or accept mismatched runtime settings', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    expect(await principal(headers)).toMatchObject({ id: staff.id })
    vi.stubEnv('VERCEL_ENV', target === 'preview' ? 'development' : 'preview')
    expect(await principal(headers)).toBeNull()
    expect((await request({ action: 'start' })).status).toBe(404)
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(await principal(headers)).toBeNull()
    expect((await request({ action: 'start' })).status).toBe(404)
    vi.stubEnv('VERCEL_ENV', target)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.advanceTimersByTime(30 * 60 * 1000)
    expect(await principal(bearer(await provider.session()))).toBeNull()
    expect(provider.calls.directory).toBe(5)
  })

  it('denies staff access after a lost approval reply even when Supabase cannot confirm sign-out', async () => {
    await signIn()
    const active = provider
    browser.clear()
    provider = useProvider(await workspaceProvider(subject, email, target))
    const { body, cookie } = await prepare()
    const create = payload.create.bind(payload)
    let lostApprovalReplies = 0
    vi.spyOn(payload, 'create').mockImplementation(async (input) => {
      const saved = await create(input)
      if (input.collection === 'payload-kv' && 'key' in saved && saved.key?.includes(':session:')) {
        lostApprovalReplies++
        throw new Error('Lost approval reply')
      }
      return saved
    })
    const transport = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init)
      const response = await transport(req)
      if (new URL(req.url).pathname === '/auth/v1/logout') return Response.json({ code: 'bad_jwt' }, { status: 401 })
      return response
    })

    const response = await request(body, cookie)
    expect(lostApprovalReplies).toBe(1)
    expect(response.status).toBe(503)
    expect(response.headers.has('set-cookie')).toBe(false)
    expect(browser.size).toBe(0)
    expect(provider.calls.revocations).toBe(1)
    expect([401, 403, 404]).toContain((await readStaff(bearer(provider.auth.lastToken))).status)
    useProvider(active)
    expect((await readStaff(bearer(active.auth.lastToken))).status).toBe(200)
  })

  it('revokes the exact verified session on logout, including a previously issued bearer token', async () => {
    await signIn()
    const headers = bearer(await provider.session())
    expect(await principal(headers)).toMatchObject({ id: staff.id })
    expect(await signOutAction()).toBe(true)
    expect(await principal(headers)).toBeNull()
    expect(browser.size).toBe(0)
    expect((await readStaff(bearer(await provider.session(provider.secondSession, 'password')))).status).toBe(200)
    expect(provider.calls.directory).toBe(5)
  })

  it('accepts a signed challenge once, even with simultaneous submissions', async () => {
    const { body, cookie } = await prepare()
    const result = await Promise.all([request(body, cookie), request(body, cookie)])
    expect(result.filter((response) => response.ok)).toHaveLength(1)
    expect((await request(body, cookie)).ok).toBe(false)
    expect(provider.calls.login).toBe(1)
    expect(provider.calls.directory).toBe(5)
  })

  it('rejects a foreign origin, a missing or wrong challenge, and a mismatched domain before token exchange', async () => {
    expect((await request({ action: 'start' }, undefined, 'https://other.invalid')).status).toBe(403)
    const initial = await prepare()
    expect((await request(initial.body)).ok).toBe(false)
    const other = await prepare()
    expect((await request(initial.body, other.cookie)).ok).toBe(false)
    const foreign = await prepare({ hd: 'outside.invalid' })
    expect((await request(foreign.body, foreign.cookie)).ok).toBe(false)
    expect(provider.calls).toMatchObject({ login: 0, credentials: 0, directory: 0, unexpected: 0 })
    expect(browser.size).toBe(0)
  })

  it.each([
    'suspended',
    'archived',
    'different primary',
    'indirect',
    'missing',
    'multiple',
    'different role',
    'incomplete',
    'unlinked',
    'wrong session',
  ] as const)('rejects %s without publishing cookies or changing the principal', async (reason) => {
    const initial = await stored()
    const { account, groups, roleGroups, direct, auth } = provider
    if (reason === 'suspended') account.suspended = true
    if (reason === 'archived') account.archived = true
    if (reason === 'different primary') account.primaryEmail = 'other-' + email
    if (reason === 'indirect') groups.set(roleGroups.admin, { members: [{ ...direct, type: 'GROUP' }] })
    if (reason === 'missing' || reason === 'different role') groups.set(roleGroups.admin, { members: [] })
    if (reason === 'multiple' || reason === 'different role') groups.set(roleGroups.support, { members: [direct] })
    if (reason === 'incomplete') groups.set(roleGroups.support, {})
    if (reason === 'unlinked') auth.user.identities = []
    if (reason === 'wrong session') auth.method = 'password'
    const { body, cookie } = await prepare()
    const response = await request(body, cookie)
    expect(response.ok).toBe(false)
    expect(browser.size).toBe(0)
    expect(await stored()).toEqual(initial)
    if (reason === 'unlinked' || reason === 'wrong session') expect(provider.calls.directory).toBe(0)
    if (reason !== 'wrong session') expect(await principal(bearer(provider.auth.lastToken))).toBeNull()
  })
})
