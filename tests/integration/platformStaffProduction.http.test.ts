import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { createLocalReq, getPayload, handleEndpoints } from 'payload'
import { afterEach, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { POST as login } from '@/app/api/auth/login/route'
import { POST as workspace } from '@/app/api/auth/workspace/route'
import { bindAuthActions } from '@/auth/actions/lifecycle'
import { websiteRecoveryContext } from '@/auth/actions/recoveryContext'
import { bindProtocolStorage, publishStaffRelease, readStaffRelease } from '@/auth/actions/protocol/storage'
import { proxy } from '@/proxy'
import { buildRichText } from '../fixtures/richText'
import { productionRelease, productionWorkspace, workspaceProvider } from '../fixtures/workspaceSignIn'

const requestHeaders = vi.hoisted(() => new Headers())
const browser = vi.hoisted(() => new Map<string, string>())
vi.mock('@/posthog/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/posthog/api')>()),
  identifyPostHogActor: vi.fn(),
}))
vi.mock('@/features/temporaryLandingMode/resolver', () => ({ resolveHoldingMode: async () => ({ mode: 'holding' }) }))
vi.mock('next/headers.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/headers.js')>()),
  headers: async () => new Headers(requestHeaders),
  cookies: async () => ({
    getAll: () => Array.from(browser, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => (value ? browser.set(name, value) : browser.delete(name)),
  }),
}))

afterEach(() => {
  browser.clear()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('preserves the administrator and drafts while retiring password access across the production cutover', async () => {
  const payload = await getPayload({ config })
  const subject = randomUUID()
  const email = 'continuity-' + subject + '@findmydoc.eu'
  const staff = await payload.create({
    collection: 'platformStaff',
    overrideAccess: true,
    context: { trustedPlatformStaffOps: true },
    data: {
      firstName: 'Continuity',
      lastName: 'Staff',
      email,
      role: 'admin',
      supabaseUserId: subject,
      capabilities: ['conversation-moderation'],
    },
  })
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
      slug: 'continuity-' + subject,
      title: 'Staff draft',
    },
  })
  const provider = await workspaceProvider(subject, email, 'production')
  const { origin } = provider
  provider.install()
  requestHeaders.set('host', new URL(origin).host)
  requestHeaders.set('x-vercel-oidc-token', provider.oidc)

  async function offline<T>(operation: () => Promise<T>) {
    vi.stubEnv('VERCEL', undefined)
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', undefined)
    try {
      return await operation()
    } finally {
      provider.install()
    }
  }

  const client = () => {
    const headers = new Headers(requestHeaders)
    headers.set('cookie', Array.from(browser, ([name, value]) => name + '=' + value).join('; '))
    return headers
  }
  const bearer = (token: string) =>
    new Headers({ ...Object.fromEntries(requestHeaders), authorization: 'Bearer ' + token })
  const holding = (headers: Headers) => proxy(new NextRequest(origin + '/staff-draft-preview', { headers }))
  const api = (path: string, headers: Headers) =>
    handleEndpoints({ config, request: new Request(origin + '/api/' + path, { headers }) })
  function postTo(path: string, body: object, cookie?: string) {
    return new NextRequest(origin + '/api/auth/' + path, {
      method: 'POST',
      headers: {
        ...Object.fromEntries(requestHeaders),
        origin,
        'content-type': 'application/json',
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    })
  }
  async function googleLogin(identity: typeof provider, sessionId: typeof provider.sessionId) {
    browser.clear()
    identity.install()
    requestHeaders.set('x-vercel-oidc-token', identity.oidc)
    const start = await workspace(postTo('workspace', { action: 'start' }))
    expect(start.status).toBe(200)
    const credential = await identity.google((await start.json()).nonce)
    identity.auth.sessions.set(credential, sessionId)
    const complete = await workspace(
      postTo('workspace', { action: 'complete', credential }, start.headers.get('set-cookie')!.split(';')[0]),
    )
    expect(complete.status).toBe(200)
    expect(browser.size).toBeGreaterThan(0)
  }
  const credentials = provider.registerAlias(email, subject, 'platform')
  const password = () => login(postTo('login', credentials))
  const baseline = { phase: 'password', release: productionRelease } as const
  const account = { collection: 'platformStaff', id: staff.id, role: staff.role, capabilities: staff.capabilities }
  try {
    expect((await password()).status).toBe(403)
    const concurrent = await offline(() =>
      Promise.allSettled([publishStaffRelease(payload, null, baseline), publishStaffRelease(payload, null, baseline)]),
    )
    expect(concurrent.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    const current = await readStaffRelease(payload)
    expect(current?.decision).toEqual(baseline)
    expect((await password()).status).toBe(200)
    const old = client()
    const saved = new Map(browser)
    expect((await payload.auth({ headers: old })).user).toMatchObject(account)
    expect((await holding(old)).status).toBe(200)
    const trial = await offline(() =>
      publishStaffRelease(payload, current!.revision, {
        phase: 'continuity',
        release: productionRelease,
        workspace: productionWorkspace,
        admin: { id: staff.id, subject },
        expiresAt: Date.now() + 600000,
      }),
    )
    expect((await payload.auth({ headers: old })).permissions.canAccessAdmin).toBe(true)
    await googleLogin(provider, provider.sessionId)
    expect((await payload.auth({ headers: client() })).user).toMatchObject(account)
    const approved = new Map(browser)
    const google = bearer(await provider.session())
    expect((await api('platformStaff/' + staff.id, google)).status).toBe(200)
    let now = Date.now()
    const actions = bindAuthActions(await createLocalReq({}, payload), {
      environment: 'production',
      now: () => now,
      recoveryKeys: [{ version: 'offline', secret: randomUUID() }],
    })
    const context = (target: string = origin, host = new URL(target).host) =>
      websiteRecoveryContext(
        new Request(target + '/api/auth/password/reset', {
          method: 'POST',
          headers: { host, origin, 'x-vercel-forwarded-for': '198.51.100.8' },
        }),
      )
    for (const other of [
      context('https://retired.vercel.app'),
      context('https://retired.vercel.app', new URL(origin).host),
    ]) {
      expect(await actions.reserveRecovery({ email, context: other })).toBeNull()
      now += 300000
    }
    const earlier = await actions.reserveRecovery({ email, context: context() })
    expect(earlier).toMatchObject({ state: 'pending', actionType: 'platform-recovery', supabaseSubject: subject })
    const id = earlier!.id
    await actions.transition({ id, to: 'active' })
    await offline(() =>
      publishStaffRelease(payload, trial, {
        phase: 'google-only',
        release: productionRelease,
        workspace: productionWorkspace,
      }),
    )
    now += 300000
    expect(await actions.reserveRecovery({ email, context: context() })).toBeNull()
    await expect(actions.fenceWebsiteRecovery(id, true)).rejects.toThrow()
    await expect(actions.transition({ id, to: 'confirmed' })).rejects.toThrow()
    expect(await actions.read(id)).toMatchObject({ state: 'active' })
    await actions.transition({ id, to: 'revoked' })
    now += 3600000
    expect(await actions.sweepRecovery()).toEqual({ deleted: 8 })
    now += 730 * 86400000
    await actions.sweep()
    expect((await password()).status).toBe(403)
    expect((await login(postTo('login', { ...credentials, allowedUserTypes: ['patient', 'platform'] }))).status).toBe(
      403,
    )
    expect((await payload.auth({ headers: client() })).user).toMatchObject(account)
    expect((await holding(client())).status).toBe(200)
    const draft = 'posts/' + post.id + '?draft=true&depth=0'
    expect(await (await api(draft, google)).json()).toMatchObject({ id: post.id, authors: [staff.id] })
    browser.clear()
    saved.forEach((value, name) => browser.set(name, value))
    const refreshed = bearer(await provider.session(provider.secondSession, 'password'))
    for (const headers of [old, refreshed]) {
      const session = await payload.auth({ headers })
      expect(session.user).toBeNull()
      expect(session.permissions.canAccessAdmin).not.toBe(true)
      expect([401, 403, 404]).toContain((await api('platformStaff/' + staff.id, headers)).status)
      expect([401, 403, 404]).toContain((await api(draft, headers)).status)
    }
    expect((await holding(old)).status).toBe(404)
    browser.clear()
    approved.forEach((value, name) => browser.set(name, value))
    expect((await payload.auth({ headers: client() })).user).toMatchObject(account)
    const req = await createLocalReq({}, payload)
    for (const namespace of [
      'auth-workspace:',
      'auth-workspace:v1:production:',
      'auth-workspace:v1:production:policy:',
    ]) {
      await expect(bindProtocolStorage(req, namespace).oldest(10)).rejects.toThrow()
    }
    browser.clear()
    const fresh = bearer(await provider.session(provider.secondSession))
    expect((await payload.auth({ headers: fresh })).user).toBeNull()
    await googleLogin(provider, provider.secondSession)
    expect((await payload.auth({ headers: client() })).user).toMatchObject(account)
    expect((await api('platformStaff/' + staff.id, fresh)).status).toBe(200)
    expect(await (await api(draft, client())).json()).toMatchObject({ id: post.id, authors: [staff.id] })
    expect(provider.calls).toMatchObject({ login: 2, unexpected: 0, updates: 0 })
    const sessions = bindProtocolStorage(req, 'auth-workspace:v1:production:session:')
    const first = await sessions.oldest(1)
    expect(first).toHaveLength(1)
    const next = await sessions.oldest(1, first[0]!.id)
    expect(next).toHaveLength(1)
    expect(next[0]!.id).toBeGreaterThan(first[0]!.id)
    const newSubject = randomUUID()
    const newcomer = await workspaceProvider(
      newSubject,
      'first-' + newSubject + '@findmydoc.eu',
      'production',
      '104801111222233335555',
    )
    newcomer.auth.user.app_metadata = { provider: 'google', providers: ['google'] }
    newcomer.groups.set(newcomer.roleGroups.admin, { members: [] })
    newcomer.groups.set(newcomer.roleGroups.support, { members: [newcomer.direct] })
    const records = {
      collection: 'platformStaff',
      where: { supabaseUserId: { equals: newSubject } },
      overrideAccess: true,
    } as const
    try {
      expect((await payload.find(records)).docs).toHaveLength(0)
      await googleLogin(newcomer, newcomer.sessionId)
      const { docs } = await payload.find(records)
      expect(docs).toHaveLength(1)
      expect(docs[0]).toMatchObject({ email: newcomer.auth.user.email, role: 'support', capabilities: [] })
      const signedIn = await payload.auth({ headers: client() })
      expect(signedIn.user).toMatchObject({ collection: 'platformStaff', id: docs[0]!.id, role: 'support' })
      expect(signedIn.permissions.canAccessAdmin).toBe(true)
      expect((await api('platformStaff/' + docs[0]!.id, bearer(newcomer.auth.lastToken))).status).toBe(200)
      expect(newcomer.calls).toMatchObject({ login: 1, unexpected: 0, updates: 1 })
    } finally {
      await payload.delete(records)
    }
  } finally {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    await payload.delete({ collection: 'posts', id: post.id, context: { disableRevalidate: true } })
    await payload.delete({ collection: 'platformStaff', id: staff.id, overrideAccess: true })
  }
})
