import { randomUUID } from 'node:crypto'
import { inspect } from 'node:util'
import { NextRequest } from 'next/server'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { signOutAction } from '@/app/(frontend)/logout/signOutAction'
import { POST as loginWithPassword } from '@/app/api/auth/login/route'
import { POST } from '@/app/api/auth/workspace/route'
import { extractSupabaseUserData, validateSupabaseBearerToken } from '@/auth/utilities/jwtValidation'
import { approveHoldingStaff } from '@/auth/workspace/holding'
import type { PlatformStaff } from '@/payload-types'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { buildRichText } from '../fixtures/richText'
import { workspaceProvider } from '../fixtures/workspaceSignIn'

const requestHeaders = vi.hoisted(() => new Headers())
const browser = vi.hoisted(() => new Map<string, string>())
vi.mock('@/posthog/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/posthog/api')>()),
  identifyPostHogActor: vi.fn(),
}))
vi.mock('next/headers.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/headers.js')>()),
  headers: async () => new Headers(requestHeaders),
  cookies: async () => ({
    getAll: () => Array.from(browser, ([name, value]) => ({ name, value })),
    set: (name: string, value: string) => (value ? browser.set(name, value) : browser.delete(name)),
  }),
}))

describe.each(['development', 'preview'] as const)('Platform staff eligibility in %s', (target) => {
  let payload: Payload
  let provider: Awaited<ReturnType<typeof workspaceProvider>>
  let staff: PlatformStaff
  let subject: string
  let email: string
  const mediaIds: number[] = []

  beforeAll(async () => {
    payload = await getPayload({ config })
  })

  beforeEach(async () => {
    subject = randomUUID()
    email = 'recheck-' + subject + '@findmydoc.eu'
    staff = await payload.create({
      collection: 'platformStaff',
      overrideAccess: true,
      context: { trustedPlatformStaffOps: true },
      data: {
        firstName: 'Google',
        lastName: 'Staff',
        email,
        role: 'admin',
        supabaseUserId: subject,
        capabilities: ['conversation-moderation', 'inquiry-retention'],
      },
    })
    vi.useFakeTimers({ toFake: ['Date'] })
    await nextSession()
  })

  async function nextSession() {
    provider = await workspaceProvider(subject, email, target)
    provider.install()
    requestHeaders.set('host', new URL(provider.origin).host)
    if (target === 'preview') requestHeaders.set('x-vercel-oidc-token', provider.oidc)
  }

  afterEach(async () => {
    requestHeaders.delete('host')
    requestHeaders.delete('x-vercel-oidc-token')
    browser.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    for (const id of mediaIds.splice(0))
      await payload.delete({ collection: 'userProfileMedia', id, overrideAccess: true })
    await payload.delete({ collection: 'platformStaff', id: staff.id, overrideAccess: true })
  })

  function request(body: unknown, cookie?: string) {
    return POST(
      new NextRequest(provider.origin + '/api/auth/workspace', {
        method: 'POST',
        headers: {
          ...Object.fromEntries(requestHeaders),
          origin: provider.origin,
          'content-type': 'application/json',
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    )
  }

  async function attemptSignIn(sessionId = provider.sessionId) {
    const start = await request({ action: 'start' })
    expect(start.status).toBe(200)
    const challenge = start.headers.get('set-cookie')!.split(';')[0]
    const credential = await provider.google((await start.json()).nonce)
    provider.auth.sessions.set(credential, sessionId)
    return request({ action: 'complete', credential }, challenge)
  }

  async function signIn(sessionId = provider.sessionId) {
    const response = await attemptSignIn(sessionId)
    expect(response.status).toBe(200)
    expect(browser.size).toBeGreaterThan(0)
  }

  async function advance(milliseconds: number) {
    vi.advanceTimersByTime(milliseconds)
    const oidc = await provider.rotateWorkloadIdentity()
    if (target === 'preview') requestHeaders.set('x-vercel-oidc-token', oidc)
  }

  async function expireFirstSession() {
    await signIn()
    const cookies = new Map(browser)
    await advance(60_000)
    browser.clear()
    await signIn(provider.secondSession)
    await advance(1_740_000)
    expect(await principal()).toMatchObject({ id: staff.id, capabilities: staff.capabilities })
    browser.clear()
    for (const [name, value] of cookies) browser.set(name, value)
  }

  const principal = async () => (await payload.auth({ headers: new Headers(requestHeaders) })).user
  const stored = () => payload.findByID({ collection: 'platformStaff', id: staff.id, depth: 0, overrideAccess: true })
  async function readStaff(sessionId = provider.sessionId) {
    const headers = new Headers(requestHeaders)
    headers.set('authorization', 'Bearer ' + (await provider.session(sessionId)))
    return handleEndpoints({
      config,
      request: new Request(provider.origin + '/api/platformStaff/' + staff.id, { headers }),
    })
  }

  function pauseOnce() {
    let release!: () => void
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    let waiting = false
    return {
      async pause() {
        if (waiting) return
        waiting = true
        await blocked
      },
      release,
      reached: () => vi.waitFor(() => expect(waiting).toBe(true), { timeout: 5000 }),
    }
  }

  function delayResponse(matches: (request: Request) => boolean) {
    const network = globalThis.fetch
    const gate = pauseOnce()
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(request)
      if (matches(request)) await gate.pause()
      return response
    })
    return gate
  }

  const delayAccountRead = () => delayResponse((request) => request.url.includes('/users/'))
  function delaySignInConfirmation() {
    const before = provider.calls.directory
    return delayResponse((request) => provider.calls.directory > before && request.url.endsWith('/auth/v1/user'))
  }

  async function confirmSuspension() {
    provider.account.suspended = true
    provider.groups.set(provider.roleGroups.admin, {})
    expect((await attemptSignIn(randomUUID())).status).toBe(403)
    provider.account.suspended = false
    provider.groups.set(provider.roleGroups.admin, { members: [provider.direct] })
  }

  const setCapabilities = (capabilities: PlatformStaff['capabilities']) =>
    payload.update({
      collection: 'platformStaff',
      id: staff.id,
      data: { capabilities },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })

  async function withFailedCapabilityRemoval(check: () => Promise<void>) {
    const hooks = payload.collections.platformStaff.config.hooks
    const before = hooks.beforeChange
    hooks.beforeChange = [
      ...before,
      ({ data, originalDoc }) => {
        if (originalDoc?.id === staff.id && data.capabilities?.length === 0)
          throw new Error('Synthetic staff update failed')
        return data
      },
    ]
    try {
      await check()
    } finally {
      hooks.beforeChange = before
    }
  }

  async function changeAsAdmin(capabilities: PlatformStaff['capabilities']) {
    const prior = new Map(browser)
    browser.clear()
    const id = randomUUID()
    const credentials = provider.registerAlias('admin-' + email, id, 'platform')
    const actor = await payload.create({
      collection: 'platformStaff',
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
      data: { email: credentials.email, supabaseUserId: id, role: 'admin' },
    })
    try {
      const login = await loginWithPassword(
        new NextRequest(provider.origin + '/api/auth/login', {
          method: 'POST',
          headers: {
            ...Object.fromEntries(requestHeaders),
            origin: provider.origin,
            'content-type': 'application/json',
          },
          body: JSON.stringify(credentials),
        }),
      )
      expect(login.status).toBe(200)
      expect(await principal()).toMatchObject({ id: actor.id, role: 'admin' })
      const headers = new Headers(requestHeaders)
      headers.set('content-type', 'application/json')
      headers.set('cookie', Array.from(browser, ([name, value]) => name + '=' + value).join('; '))
      const change = await handleEndpoints({
        config,
        request: new Request(provider.origin + '/api/platformStaff/' + staff.id, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ capabilities }),
        }),
      })
      return change
    } finally {
      browser.clear()
      for (const [name, value] of prior) browser.set(name, value)
      await payload.delete({ collection: 'platformStaff', id: actor.id, overrideAccess: true })
    }
  }

  async function grantAsAdmin(capabilities: PlatformStaff['capabilities'] = ['conversation-moderation']) {
    expect((await changeAsAdmin(capabilities)).status).toBe(200)
    expect(await stored()).toMatchObject({ id: staff.id, capabilities })
  }

  it('rechecks on the first protected request at each deadline without extending it on token refresh', async () => {
    await signIn()
    expect(provider.calls).toMatchObject({ directory: 5, credentials: 2 })
    await advance(1_799_999)
    expect((await readStaff()).status).toBe(200)
    expect(provider.calls).toMatchObject({ directory: 5, credentials: 2 })
    await advance(1)
    expect(await principal()).toMatchObject({ collection: 'platformStaff', id: staff.id, role: 'admin' })
    expect(provider.calls).toMatchObject({ directory: 10, credentials: 4 })
    browser.clear()
    await advance(1_799_999)
    expect((await readStaff()).status).toBe(200)
    expect(provider.calls.directory).toBe(10)
    await advance(1)
    expect((await readStaff()).status).toBe(200)
    expect(provider.calls).toMatchObject({ directory: 15, credentials: 6, login: 1, unexpected: 0 })
  })

  it('keeps a session revoked when a successful Directory response arrives after logout', async () => {
    await signIn()
    await advance(1_800_000)
    const lookup = delayAccountRead()
    const request = readStaff()
    try {
      await lookup.reached()
      expect(await signOutAction()).toBe(true)
      expect(browser.size).toBe(0)
    } finally {
      lookup.release()
    }
    expect([401, 403, 404]).toContain((await request).status)
    expect([401, 403, 404]).toContain((await readStaff()).status)
    expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, revocations: 1 })
  })

  it.each(['removed', 'suspended'])(
    'revokes the younger session when logout overlaps a confirmed %s account',
    async (reason) => {
      await expireFirstSession()
      const { sessionId, secondSession } = provider
      if (reason === 'removed') provider.groups.set(provider.roleGroups.admin, { members: [] })
      else provider.account.suspended = true
      const lookup = delayAccountRead()
      const pending = readStaff()
      try {
        await lookup.reached()
        expect(await signOutAction()).toBe(true)
        expect(browser.size).toBe(0)
        expect((await readStaff(secondSession)).status).toBe(200)
      } finally {
        lookup.release()
      }
      expect([401, 403, 404]).toContain((await pending).status)
      const capabilities = reason === 'removed' ? [] : staff.capabilities
      expect((await stored()).capabilities).toEqual(capabilities)
      expect([401, 403, 404]).toContain((await readStaff(secondSession)).status)
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities })
      for (const prior of [sessionId, secondSession]) expect([401, 403, 404]).toContain((await readStaff(prior)).status)
      expect(provider.calls.directory).toBe(5)
    },
  )

  it('shares one successful recheck across simultaneous Admin and protected API requests', async () => {
    await signIn()
    await advance(1_800_000)
    const lookup = delayAccountRead()
    const admin = principal()
    const responses = Promise.all(Array.from({ length: 10 }, () => readStaff()))
    try {
      await lookup.reached()
      vi.advanceTimersByTime(4_000)
    } finally {
      lookup.release()
    }
    expect(await admin).toMatchObject({ id: staff.id, role: 'admin' })
    expect((await responses).map(({ status }) => status)).toEqual(Array(10).fill(200))
    browser.clear()
    await advance(1_799_999)
    expect((await readStaff()).status).toBe(200)
    expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, login: 1, unexpected: 0 })
  })

  it('shares a renewed role across separate Payload instances waiting on the same check', async () => {
    await signIn()
    provider.groups.set(provider.roleGroups['content-manager'], { members: [provider.direct] })
    await advance(1_800_000)
    const lookup = delayAccountRead()
    const first = principal()
    const peer = Object.create(payload) as Payload
    const reads = vi.spyOn(peer, 'find')
    const second = async () =>
      validateSupabaseBearerToken({
        token: await provider.session(),
        payload: peer,
        headers: new Headers(requestHeaders),
      })
    let remote
    try {
      await lookup.reached()
      remote = second()
      await vi.waitFor(() => {
        const claims = reads.mock.calls.filter(
          ([query]) => query.collection === 'payload-kv' && JSON.stringify(query.where).includes(':check:'),
        )
        expect(claims.length).toBeGreaterThanOrEqual(2)
      })
    } finally {
      lookup.release()
    }
    expect(await first).toMatchObject({ id: staff.id, role: 'content-manager' })
    expect(await remote).toMatchObject({
      status: 'authenticated',
      authData: { workspace: { staffId: staff.id, role: 'content-manager' } },
    })
    expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, login: 1 })
  })

  it('lets a second instance replace a stalled check after ten seconds and rejects the late positive response', async () => {
    await signIn()
    await advance(1_800_000)
    const lookup = delayAccountRead()
    const first = principal()
    try {
      await lookup.reached()
      await advance(10_000)
      provider.account.suspended = true
      const peer = Object.create(payload) as Payload
      const result = await validateSupabaseBearerToken({
        token: await provider.session(),
        payload: peer,
        headers: new Headers(requestHeaders),
      })
      expect(result.status).toBe('invalid')
      expect(provider.calls.credentials).toBe(6)
      provider.account.suspended = false
    } finally {
      lookup.release()
    }
    expect(await first).toBeNull()
    expect([401, 403, 404]).toContain((await readStaff()).status)
    expect(provider.calls.credentials).toBe(6)
    expect((await stored()).capabilities).toEqual(staff.capabilities)
  })

  it('reports principal lookup failures without passing query parameters to bearer, cookie or Holding callers', async () => {
    await signIn()
    await advance(1_800_000)
    const logger = {
      debug: vi.fn(),
      error: vi.fn(),
      fatal: vi.fn(),
      info: vi.fn(),
      level: 'info',
      trace: vi.fn(),
      warn: vi.fn(),
    }
    const hooks = payload.collections.platformStaff.config.hooks
    const beforeOperation = hooks.beforeOperation
    const marker = 'private-query-' + randomUUID()
    const failure = Object.assign(new Error(marker + email), {
      parameters: [marker, subject],
      cause: new Error(marker),
    })
    hooks.beforeOperation = [
      ...beforeOperation,
      ({ operation }) => {
        if (operation === 'read') throw failure
      },
    ]
    try {
      const context = { payload, headers: new Headers(requestHeaders), logger }
      expect(await validateSupabaseBearerToken({ ...context, token: await provider.session() })).toEqual({
        status: 'unavailable',
      })
      expect(await extractSupabaseUserData(context)).toBeNull()
      expect(logger.error).toHaveBeenCalledTimes(2)
      expect(logger.warn).not.toHaveBeenCalled()
      const user = { ...provider.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
      const holding = await approveHoldingStaff(user, provider.sessionId, context.headers).catch(
        (error: unknown) => error,
      )
      expect(holding).toBeInstanceOf(Error)
      const errors = [...logger.error.mock.calls.map(([entry]) => entry.err), holding]
      for (const error of errors) {
        expect(error).toBeInstanceOf(Error)
        expect(error).not.toHaveProperty('cause')
      }
      const exposed = inspect([logger.error.mock.calls, holding], { depth: null, showHidden: true })
      for (const secret of [marker, subject, email]) expect(exposed).not.toContain(secret)
    } finally {
      hooks.beforeOperation = beforeOperation
    }
    expect(await principal()).toMatchObject({ id: staff.id, capabilities: staff.capabilities })
  })

  function directGroups(...roles: PlatformStaff['role'][]) {
    for (const address of Object.values(provider.roleGroups)) provider.groups.set(address, { members: [] })
    for (const role of roles) provider.groups.set(provider.roleGroups[role], { members: [provider.direct] })
  }

  async function readOperation(path: string, sessionId = provider.sessionId) {
    const headers = new Headers(requestHeaders)
    headers.set('authorization', 'Bearer ' + (await provider.session(sessionId)))
    if (path === 'ui-copy/editor/drafts') headers.set('origin', 'https://editor.example.invalid')
    return handleEndpoints({ config, request: new Request(provider.origin + '/api/' + path, { headers }) })
  }

  it('applies the Support role on the first clinic group request after the Admin approval expires', async () => {
    await signIn()
    provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
    await advance(1_800_000)
    expect((await readOperation('clinicGroups')).status).toBe(200)
    expect(await principal()).toMatchObject({ id: staff.id, role: 'support', capabilities: [] })
    expect(await stored()).toMatchObject({ id: staff.id, role: 'support', capabilities: [] })
  })

  it('applies the narrower Content Manager role to Holding before serving the first expired session', async () => {
    await signIn()
    directGroups('admin', 'content-manager')
    await advance(1_800_000)
    const user = { ...provider.auth.user, aud: 'authenticated', created_at: new Date().toISOString() }
    const grant = await approveHoldingStaff(user, provider.sessionId, new Headers(requestHeaders))
    expect(grant).toMatchObject({ staffId: staff.id, role: 'content-manager' })
    expect((await readOperation('clinicGroups')).status).toBe(403)
    expect(await principal()).toMatchObject({ id: staff.id, role: 'content-manager', capabilities: [] })
    expect(provider.calls.credentials).toBe(4)
  })

  describe.each(['sign-in', 'recheck'] as const)('Role changes at %s', (source) => {
    it.each([
      ['support', 'content-manager'],
      ['content-manager', 'support'],
      ['support', 'admin'],
      ['content-manager', 'admin'],
    ] as const)('applies %s to %s to the same staff member and protected operations', async (from, role) => {
      vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
      vi.stubEnv('UI_COPY_EDITOR_SERVICE_ORIGIN', undefined)
      vi.stubEnv('UI_COPY_EDITOR_ORIGIN', 'https://editor.example.invalid')
      directGroups(from)
      await signIn()
      await setCapabilities(staff.capabilities)
      expect(await principal()).toMatchObject({ id: staff.id, role: from, capabilities: staff.capabilities })
      const session = source === 'sign-in' ? provider.secondSession : provider.sessionId
      directGroups(role)
      if (source === 'sign-in') await signIn(session)
      else await advance(1_800_000)
      expect((await readOperation('clinicGroups', session)).status).toBe(role === 'content-manager' ? 403 : 200)
      if (target === 'preview') {
        const drafts = await readOperation('ui-copy/editor/drafts', session)
        expect(drafts.status).toBe(role === 'support' ? 403 : 200)
        if (role !== 'support') expect(await drafts.json()).toEqual({ drafts: [] })
      }
      const access = { id: staff.id, role, capabilities: role === 'admin' ? staff.capabilities : [] }
      const admin = await payload.auth({ headers: new Headers(requestHeaders) })
      expect(admin.permissions.canAccessAdmin).toBe(true)
      expect(admin.user).toMatchObject(access)
      expect(await stored()).toMatchObject({ ...access, supabaseUserId: subject, email })
      if (source === 'sign-in') expect([401, 403, 404]).toContain((await readStaff()).status)
      expect(provider.calls).toMatchObject({ credentials: 4, unexpected: 0 })
    })

    it.each([{ roles: ['support', 'content-manager'] }, { roles: ['admin', 'support', 'content-manager'] }] as const)(
      'revokes earlier approvals for $roles without changing the principal',
      async ({ roles }) => {
        await expireFirstSession()
        const previous = await stored()
        directGroups(...roles)
        const warnings = vi.spyOn(payload.logger, 'warn')
        const denied = source === 'sign-in' ? await attemptSignIn(randomUUID()) : await readStaff()
        expect([401, 403, 404]).toContain(denied.status)
        expect(warnings).toHaveBeenCalledWith({ event: 'auth.workspace.role_overlap', roles })
        expect(await stored()).toEqual(previous)
        directGroups('admin')
        for (const id of [provider.sessionId, provider.secondSession])
          expect([401, 403, 404]).toContain((await readStaff(id)).status)
        expect(await principal()).toBeNull()
        await signIn(randomUUID())
        expect(await principal()).toMatchObject({ id: staff.id, role: staff.role, capabilities: staff.capabilities })
        expect(provider.calls.credentials).toBe(8)
      },
    )

    it.each(['group loss', 'suspension', 'overlap', 'support', 'content-manager'] as const)(
      'honors a later %s check after a concurrent promotion commits at the same time',
      async (result) => {
        await payload.update({
          collection: 'platformStaff',
          id: staff.id,
          data: { role: 'support' },
          context: { trustedPlatformStaffOps: true },
          overrideAccess: true,
        })
        directGroups('support')
        await signIn()
        const original = new Map(browser)
        if (source === 'recheck') await advance(1_800_000)
        directGroups('admin')
        const first = delayAccountRead()
        const promotion = attemptSignIn(provider.secondSession)
        const eligible = result === 'support' || result === 'content-manager'
        const session = source === 'sign-in' ? randomUUID() : provider.sessionId
        let later: Promise<Response> | undefined
        let second: ReturnType<typeof delayAccountRead> | undefined
        try {
          await first.reached()
          if (eligible) directGroups(result)
          if (result === 'group loss') directGroups()
          if (result === 'suspension') provider.account.suspended = true
          if (result === 'overlap') directGroups('support', 'content-manager')
          second = delayAccountRead()
          later = source === 'sign-in' ? attemptSignIn(session) : readStaff(session)
          await second.reached()
          first.release()
          expect((await promotion).status).toBe(200)
          expect(await principal()).toMatchObject({ id: staff.id, role: 'admin', capabilities: staff.capabilities })
        } finally {
          first.release()
          second?.release()
          await Promise.allSettled([promotion, later])
        }
        const denied = [401, 403, 404]
        if (eligible && source === 'sign-in') expect((await later).status).toBe(200)
        else expect(denied).toContain((await later).status)
        expect(denied).toContain((await readStaff(provider.secondSession)).status)
        expect(await stored()).toMatchObject({
          id: staff.id,
          role: eligible ? result : 'admin',
          capabilities: eligible || result === 'group loss' ? [] : staff.capabilities,
        })
        browser.clear()
        for (const [name, value] of original) browser.set(name, value)
        expect(await principal()).toBeNull()
        if (eligible && source === 'sign-in') expect((await readStaff(session)).status).toBe(200)
        else expect(denied).toContain((await readStaff(session)).status)
      },
    )

    it.each(['support', 'content-manager', 'group loss'] as const)(
      'does not apply an older promotion after a newer %s decision at the same time',
      async (result) => {
        directGroups('support')
        await signIn()
        await setCapabilities(staff.capabilities)
        if (source === 'recheck') await advance(1_800_000)
        directGroups('admin')
        const gate = delayAccountRead()
        const promotion = source === 'sign-in' ? attemptSignIn(randomUUID()) : readStaff()
        try {
          await gate.reached()
          if (result === 'group loss') {
            directGroups()
            expect((await attemptSignIn(provider.secondSession)).status).toBe(403)
          } else {
            directGroups(result)
            await signIn(provider.secondSession)
          }
        } finally {
          gate.release()
        }
        expect([401, 403, 404]).toContain((await promotion).status)
        const current = {
          id: staff.id,
          role: result === 'group loss' ? 'support' : result,
          capabilities: result === 'support' ? staff.capabilities : [],
        }
        expect(await stored()).toMatchObject(current)
        if (result === 'group loss') {
          expect(await principal()).toBeNull()
          expect([401, 403, 404]).toContain((await readStaff(provider.secondSession)).status)
        } else {
          expect(await principal()).toMatchObject(current)
          expect((await readStaff(provider.secondSession)).status).toBe(200)
        }
      },
    )
  })

  it('keeps copied Admin cookies and bearer tokens invalid after a role round trip', async () => {
    await signIn()
    const copied = new Map(browser)
    const headers = new Headers(requestHeaders)
    headers.set('authorization', 'Bearer ' + provider.auth.lastToken)
    await signIn(provider.secondSession)
    expect((await readStaff()).status).toBe(200)
    directGroups('support')
    await signIn(randomUUID())
    expect(await principal()).toMatchObject({ id: staff.id, role: 'support', capabilities: [] })
    directGroups('admin')
    await signIn(randomUUID())
    expect(await principal()).toMatchObject({ id: staff.id, role: 'admin', capabilities: [] })
    browser.clear()
    for (const [name, value] of copied) browser.set(name, value)
    expect(await principal()).toBeNull()
    expect((await payload.auth({ headers })).user).toBeNull()
    expect([401, 403, 404]).toContain((await readStaff(provider.secondSession)).status)
    expect(provider.calls.credentials).toBe(8)
  })

  it.each(['outage', 'unconfirmed', 'partial', 'inactive', 'mismatch', 'foreign'])(
    'denies an uncertain recheck (%s) and retries without losing the account or capabilities',
    async (problem) => {
      await signIn()
      await advance(1_800_000)
      const { groups, roleGroups, direct, account } = provider
      const original = new Map(groups)
      groups.set(roleGroups.admin, { members: [] })
      if (problem === 'unconfirmed' || problem === 'outage') {
        const network = globalThis.fetch
        vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init)
          if (!request.url.includes('/hasMember/')) return network(request)
          return problem === 'outage' ? new Response(null, { status: 503 }) : Response.json({ isMember: true })
        })
      }
      if (problem === 'partial') groups.set(roleGroups.support, {})
      if (problem === 'inactive') groups.set(roleGroups.admin, { members: [{ ...direct, status: 'SUSPENDED' }] })
      if (problem === 'mismatch') account.primaryEmail = 'other-' + email
      if (problem === 'foreign') account.id = randomUUID()
      expect(await principal()).toBeNull()
      expect((await stored()).capabilities).toEqual(staff.capabilities)
      expect(provider.calls.credentials).toBe(4)
      account.primaryEmail = email
      account.id = provider.googleId
      for (const [group, page] of original) groups.set(group, page)
      provider.install()
      expect(await principal()).toMatchObject({ id: staff.id, role: staff.role, capabilities: staff.capabilities })
      expect((await readStaff()).status).toBe(200)
      expect(provider.calls).toMatchObject({ credentials: 6, login: 1, unexpected: 0 })
    },
  )

  it.each(['suspended', 'archived'] as const)(
    'requires a fresh sign-in after the primary account is confirmed %s during recheck',
    async (reason) => {
      await signIn()
      const previous = provider.sessionId
      await advance(1_800_000)
      provider.account[reason] = true
      expect(await principal()).toBeNull()
      provider.account[reason] = false
      expect(await principal()).toBeNull()
      expect(provider.calls.credentials).toBe(4)
      expect((await stored()).capabilities).toEqual(staff.capabilities)
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: staff.capabilities })
      expect([401, 403, 404]).toContain((await readStaff(previous)).status)
      expect(provider.calls.directory).toBe(5)
    },
  )

  describe.each(['sign-in', 'recheck'])('Account and membership evidence on %s', (source) => {
    it.each([
      ['suspended', 'removed'],
      ['archived', 'removed'],
      ['suspended', 'group outage'],
      ['archived', 'unconfirmed omission'],
      ['suspended', 'wrong account'],
    ] as const)('handles a %s account with %s through reactivation', async (status, evidence) => {
      await signIn()
      const prior = provider.sessionId
      if (source === 'sign-in') {
        browser.clear()
        await nextSession()
      } else await advance(1_800_000)
      provider.account[status] = true
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      if (evidence === 'wrong account') provider.account.id = randomUUID()
      const network = globalThis.fetch
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init)
        if (evidence === 'group outage' && new URL(request.url).pathname.endsWith('/members'))
          return new Response(null, { status: 503 })
        if (evidence === 'unconfirmed omission' && request.url.includes('/hasMember/'))
          return Response.json({ isMember: true })
        return network(request)
      })
      if (source === 'sign-in') {
        expect((await attemptSignIn()).status).toBe(403)
        expect(browser.size).toBe(0)
      } else expect(await principal()).toBeNull()
      const capabilities = evidence === 'removed' ? [] : staff.capabilities
      expect((await stored()).capabilities).toEqual(capabilities)
      await nextSession()
      const resumed = await readStaff(prior)
      if (evidence === 'wrong account') expect(resumed.status).toBe(200)
      else expect([401, 403, 404]).toContain(resumed.status)
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, role: staff.role, capabilities })
      if (evidence !== 'wrong account') expect([401, 403, 404]).toContain((await readStaff(prior)).status)
    })
  })

  describe.each(['recheck', 'sign-in'])('Concurrent Directory decisions on %s', (source) => {
    it.each(['suspension', 'group loss'])(
      'denies a waiting sign-in after confirmed %s even when there are no capabilities',
      async (reason) => {
        await setCapabilities([])
        if (source === 'recheck') {
          await signIn()
          await advance(1_800_000)
          browser.clear()
        }
        const directory = delayResponse((request) => request.url.endsWith(':generateAccessToken'))
        const initial = source === 'recheck' ? readStaff() : attemptSignIn()
        try {
          await directory.reached()
          await confirmSuspension()
          const confirmation = delaySignInConfirmation()
          const waiting = attemptSignIn(provider.secondSession)
          try {
            await confirmation.reached()
            provider.account.suspended = reason === 'suspension'
            provider.groups.set(provider.roleGroups.admin, reason === 'suspension' ? {} : { members: [] })
            directory.release()
            expect([401, 403, 404]).toContain((await initial).status)
          } finally {
            confirmation.release()
            await Promise.allSettled([waiting])
          }
          expect((await waiting).status).toBe(403)
          expect(browser.size).toBe(0)
          expect([401, 403, 404]).toContain((await readStaff(provider.secondSession)).status)
        } finally {
          directory.release()
          await initial
        }
      },
    )

    async function denyBoth(first: 'suspension' | 'removal', beforeLateResult?: () => Promise<void>) {
      const { sessionId, secondSession, groups, roleGroups } = provider
      if (source === 'recheck') {
        await signIn()
        await signIn(secondSession)
        await advance(1_800_000)
      }
      const check = source === 'recheck' ? readStaff : attemptSignIn
      const denied = source === 'recheck' ? [401, 403, 404] : [403]
      provider.account.suspended = true
      groups.set(roleGroups.admin, first === 'suspension' ? { members: [] } : {})
      const lookup = delayAccountRead()
      const pending = check(sessionId)
      try {
        await lookup.reached()
        groups.set(roleGroups.admin, first === 'suspension' ? {} : { members: [] })
        expect(denied).toContain((await check(secondSession)).status)
        expect((await stored()).capabilities).toEqual(first === 'suspension' ? staff.capabilities : [])
        await beforeLateResult?.()
      } finally {
        lookup.release()
      }
      expect(denied).toContain((await pending).status)
      return [sessionId, secondSession]
    }

    it.each(['suspension', 'removal'] as const)(
      'clears capabilities after confirmed group loss when %s commits first',
      async (first) => {
        const revoked = await denyBoth(first)
        expect((await stored()).capabilities).toEqual([])
        await nextSession()
        await signIn()
        expect(await principal()).toMatchObject({ id: staff.id, capabilities: [] })
        for (const prior of revoked) expect([401, 403, 404]).toContain((await readStaff(prior)).status)
      },
    )

    it('clears capabilities when another suspension precedes a delayed confirmation of group loss', async () => {
      const revoked = await denyBoth('suspension', async () => {
        expect((await attemptSignIn(randomUUID())).status).toBe(403)
        expect((await stored()).capabilities).toEqual(staff.capabilities)
      })
      expect((await stored()).capabilities).toEqual([])
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: [] })
      for (const prior of revoked) expect([401, 403, 404]).toContain((await readStaff(prior)).status)
    })

    it('protects a fresh sign-in and new capabilities from late removal after suspension', async () => {
      const granted: PlatformStaff['capabilities'] = ['conversation-moderation']
      const revoked = await denyBoth('suspension', async () => {
        await setCapabilities([])
        provider.account.suspended = false
        provider.groups.set(provider.roleGroups.admin, { members: [provider.direct] })
        await signIn(randomUUID())
        await setCapabilities(granted)
      })
      expect((await stored()).capabilities).toEqual(granted)
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: granted })
      for (const prior of revoked) expect([401, 403, 404]).toContain((await readStaff(prior)).status)
    })
  })

  it.each(['suspension', 'parallel approval'])(
    'checks a positive sign-in started during suspension against a later %s',
    async (result) => {
      await confirmSuspension()
      const lookup = delaySignInConfirmation()
      const pending = attemptSignIn()
      try {
        await lookup.reached()
        if (result === 'suspension') await confirmSuspension()
        else await signIn(provider.secondSession)
      } finally {
        lookup.release()
      }
      if (result === 'suspension') {
        expect((await pending).status).toBe(403)
        expect([401, 403, 404]).toContain((await readStaff()).status)
        expect(browser.size).toBe(0)
      } else {
        expect((await pending).status).toBe(200)
        expect((await readStaff()).status).toBe(200)
        expect((await readStaff(provider.secondSession)).status).toBe(200)
      }
      expect((await stored()).capabilities).toEqual(staff.capabilities)
    },
  )

  it.each(['reactivation', 'suspension', 'grant alone'])(
    'preserves an administrator grant after older removal evidence and %s',
    async (intervening) => {
      await setCapabilities([])
      await signIn()
      if (intervening === 'reactivation') await confirmSuspension()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      const lookup = delaySignInConfirmation()
      const pending = attemptSignIn(randomUUID())
      try {
        await lookup.reached()
        provider.groups.set(provider.roleGroups.admin, { members: [provider.direct] })
        if (intervening === 'reactivation') await signIn(provider.secondSession)
        if (intervening === 'suspension') await confirmSuspension()
        await grantAsAdmin()
      } finally {
        lookup.release()
      }
      expect((await pending).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff()).status)
      if (intervening !== 'reactivation') await signIn(provider.secondSession)
      expect((await readStaff(provider.secondSession)).status).toBe(200)
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: ['conversation-moderation'] })
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      expect((await attemptSignIn(randomUUID())).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff(provider.secondSession)).status)
      expect(await stored()).toMatchObject({ id: staff.id, capabilities: [] })
    },
  )

  it.each(['before confirmation', 'after confirmation', 'regranted after confirmation'])(
    'clears only capabilities held when group loss was proved, including a right %s',
    async (timing) => {
      if (timing !== 'regranted after confirmation') await setCapabilities(['inquiry-retention'])
      await signIn()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      const lookup = timing === 'before confirmation' ? delayAccountRead() : delaySignInConfirmation()
      const pending = attemptSignIn(randomUUID())
      try {
        await lookup.reached()
        if (timing === 'regranted after confirmation') await setCapabilities(['inquiry-retention'])
        await grantAsAdmin(staff.capabilities)
      } finally {
        lookup.release()
      }
      expect((await pending).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff()).status)
      const capabilities = timing === 'before confirmation' ? [] : ['conversation-moderation']
      expect(await stored()).toMatchObject({ id: staff.id, capabilities })
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities })
    },
  )

  it.each(['before', 'after'])(
    'orders a grant committed %s the local grant read even when the response is delayed',
    async (timing) => {
      await setCapabilities(['inquiry-retention'])
      await signIn()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      const hooks = payload.collections['payload-kv'].config.hooks
      const { beforeOperation, afterOperation } = hooks
      const gate = pauseOnce()
      const isGrantRead = (args: unknown) =>
        JSON.stringify((args as { where?: unknown }).where ?? {}).includes(':capabilities:')
      hooks.beforeOperation = [
        ...beforeOperation,
        async ({ operation, args }) => {
          if (timing === 'before' && operation === 'read' && isGrantRead(args)) await gate.pause()
        },
      ]
      hooks.afterOperation = [
        ...afterOperation,
        async ({ operation, args, result }) => {
          if (timing === 'after' && operation === 'find' && isGrantRead(args)) await gate.pause()
          return result
        },
      ]
      const loss = attemptSignIn(randomUUID())
      try {
        await gate.reached()
        await grantAsAdmin(staff.capabilities)
      } finally {
        gate.release()
        hooks.beforeOperation = beforeOperation
        hooks.afterOperation = afterOperation
        await loss
      }
      expect((await loss).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff()).status)
      await nextSession()
      await signIn()
      const capabilities = timing === 'before' ? [] : ['conversation-moderation']
      expect(await principal()).toMatchObject({ id: staff.id, capabilities })
    },
  )

  it('applies overlapping group losses when the first denial commits before any grant', async () => {
    await setCapabilities([])
    await signIn()
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    const account = delayAccountRead()
    const delayed = attemptSignIn(randomUUID())
    try {
      await account.reached()
      expect((await attemptSignIn(randomUUID())).status).toBe(403)
      expect(await stored()).toMatchObject({ id: staff.id, capabilities: [] })
      expect([401, 403, 404]).toContain((await readStaff()).status)
      await grantAsAdmin()
    } finally {
      account.release()
    }
    expect((await delayed).status).toBe(403)
    await nextSession()
    await signIn()
    expect(await principal()).toMatchObject({ id: staff.id, capabilities: [] })
  })

  it.each(['earlier loss first', 'later loss first', 'no later loss'])(
    'applies overlapping group losses across an administrator grant with %s',
    async (order) => {
      await setCapabilities(['inquiry-retention'])
      await signIn()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      const first = delaySignInConfirmation()
      const earlier = attemptSignIn(randomUUID())
      let later: typeof earlier | undefined
      let second: ReturnType<typeof delaySignInConfirmation> | undefined
      try {
        await first.reached()
        await grantAsAdmin(staff.capabilities)
        if (order !== 'no later loss') {
          second = delaySignInConfirmation()
          later = attemptSignIn(randomUUID())
          await second.reached()
        }
        if (order === 'later loss first' && second && later) {
          second.release()
          expect((await later).status).toBe(403)
          expect((await stored()).capabilities).toEqual([])
        } else {
          first.release()
          expect((await earlier).status).toBe(403)
          expect((await stored()).capabilities).toEqual(['conversation-moderation'])
        }
      } finally {
        first.release()
        second?.release()
        await Promise.allSettled([earlier, later])
      }
      expect((await earlier).status).toBe(403)
      if (later) expect((await later).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff()).status)
      const capabilities = order === 'no later loss' ? ['conversation-moderation'] : []
      expect(await stored()).toMatchObject({ id: staff.id, capabilities })
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities })
    },
  )

  it.each(['suspension', 'loss'])(
    'includes a new grant in the next removal while cleanup is pending and %s commits first',
    async (first) => {
      await setCapabilities(['inquiry-retention'])
      await signIn()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      await withFailedCapabilityRemoval(async () => {
        expect((await attemptSignIn(randomUUID())).status).toBe(503)
        expect((await stored()).capabilities).toEqual(['inquiry-retention'])
      })
      await grantAsAdmin(staff.capabilities)
      if (first === 'loss') {
        provider.account.suspended = true
        provider.groups.set(provider.roleGroups.admin, {})
      }
      const lookup = delaySignInConfirmation()
      const delayed = attemptSignIn(randomUUID())
      try {
        await lookup.reached()
        provider.account.suspended = first === 'suspension'
        provider.groups.set(provider.roleGroups.admin, first === 'suspension' ? {} : { members: [] })
        expect((await attemptSignIn(randomUUID())).status).toBe(403)
      } finally {
        lookup.release()
      }
      expect((await delayed).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff()).status)
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: [] })
    },
  )

  async function uploadProfileImage() {
    const image = await payload.create({
      collection: 'userProfileMedia',
      data: { user: { relationTo: 'platformStaff', value: staff.id }, storagePath: '' },
      file: createTinyPngFile(randomUUID() + '.png'),
      user: await principal(),
      overrideAccess: false,
      depth: 0,
    })
    mediaIds.push(image.id)
    return image.id
  }

  async function patchProfile(profileImage: number, capabilities?: PlatformStaff['capabilities']) {
    const headers = new Headers(requestHeaders)
    headers.set('authorization', 'Bearer ' + (await provider.session()))
    headers.set('content-type', 'application/json')
    return handleEndpoints({
      config,
      request: new Request(provider.origin + '/api/platformStaff/' + staff.id, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ profileImage, capabilities }),
      }),
    })
  }

  it.each(['addition', 'reduction', 'profile', 'profile with unchanged rights'])(
    'prevents a stale %s PATCH from restoring capabilities after committed group loss',
    async (intent) => {
      if (intent === 'addition') await setCapabilities(['inquiry-retention'])
      await signIn()
      const image = intent.startsWith('profile') ? await uploadProfileImage() : null
      expect((await stored()).profileImage).toBeNull()
      const hooks = payload.collections.platformStaff.config.hooks
      const before = hooks.beforeChange
      const gate = pauseOnce()
      hooks.beforeChange = [
        async ({ data, originalDoc, req }) => {
          if (originalDoc?.id === staff.id && req.user) await gate.pause()
          return data
        },
        ...before,
      ]
      const change =
        image !== null
          ? patchProfile(image, intent === 'profile' ? undefined : staff.capabilities)
          : changeAsAdmin(intent === 'addition' ? staff.capabilities : ['inquiry-retention'])
      try {
        await gate.reached()
        provider.groups.set(provider.roleGroups.admin, { members: [] })
        expect((await attemptSignIn(randomUUID())).status).toBe(403)
        expect(await stored()).toMatchObject({ id: staff.id, capabilities: [] })
      } finally {
        gate.release()
        hooks.beforeChange = before
        await change
      }
      expect((await change).status).toBe(409)
      expect(await stored()).toMatchObject({ id: staff.id, capabilities: [], profileImage: null })
      expect([401, 403, 404]).toContain((await readStaff()).status)
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: [] })
      if (image !== null) {
        const current = await stored()
        const saved = await patchProfile(image, intent === 'profile' ? undefined : current.capabilities)
        expect(saved.status).toBe(200)
        expect(await stored()).toMatchObject({ profileImage: image, capabilities: [] })
      }
    },
  )

  it.each(['commit', 'rollback'])(
    'orders group removal against a concurrent administrator PATCH on %s',
    async (outcome) => {
      await setCapabilities(['inquiry-retention'])
      await signIn()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      const lookup = delaySignInConfirmation()
      const removal = attemptSignIn(randomUUID())
      await lookup.reached()
      const hooks = payload.collections.platformStaff.config.hooks
      const before = hooks.beforeChange
      const gate = pauseOnce()
      hooks.beforeChange = [
        ...before,
        async ({ data, originalDoc, req }) => {
          if (originalDoc?.id === staff.id && req.user && data.capabilities?.includes('conversation-moderation')) {
            await gate.pause()
            if (outcome === 'rollback') throw new Error('Synthetic grant rollback')
          }
          return data
        },
      ]
      const change = changeAsAdmin(staff.capabilities)
      try {
        await gate.reached()
        lookup.release()
        await vi.waitFor(async () => expect([401, 403, 404]).toContain((await readStaff()).status), { timeout: 5000 })
        expect((await stored()).capabilities).toEqual(['inquiry-retention'])
      } finally {
        lookup.release()
        gate.release()
        hooks.beforeChange = before
        await Promise.allSettled([change, removal])
      }
      expect((await change).ok).toBe(outcome === 'commit')
      expect((await removal).status).toBe(403)
      const capabilities = outcome === 'commit' ? ['conversation-moderation'] : []
      expect(await stored()).toMatchObject({ id: staff.id, capabilities })
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, capabilities })
    },
  )

  it('preserves a grant made while a failed group removal is pending after recheck', async () => {
    await expireFirstSession()
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    await withFailedCapabilityRemoval(async () => {
      expect([401, 403, 404]).toContain((await readStaff()).status)
      expect([401, 403, 404]).toContain((await readStaff(provider.secondSession)).status)
      expect((await stored()).capabilities).toEqual(staff.capabilities)
    })
    await setCapabilities(['inquiry-retention'])
    await grantAsAdmin(staff.capabilities)
    await nextSession()
    await signIn()
    expect(await principal()).toMatchObject({ id: staff.id, capabilities: ['conversation-moderation'] })
    expect(await stored()).toMatchObject({ id: staff.id, capabilities: ['conversation-moderation'] })
  })

  it('rejects a late recheck after a newer sign-in revokes all access at the same timestamp', async () => {
    await signIn()
    const previous = provider.sessionId
    await advance(1_800_000)
    const lookup = delayAccountRead()
    const active = readStaff()
    try {
      await lookup.reached()
      await nextSession()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      expect((await attemptSignIn()).status).toBe(403)
      expect((await stored()).capabilities).toEqual([])
    } finally {
      lookup.release()
    }
    expect([401, 403, 404]).toContain((await active).status)
    expect([401, 403, 404]).toContain((await readStaff(previous)).status)
    expect(provider.calls.credentials).toBe(2)
  })

  it('revokes all earlier Google approvals and clears only capabilities on confirmed loss of every group', async () => {
    const post = await payload.create({
      collection: 'posts',
      overrideAccess: true,
      context: { disableRevalidate: true },
      draft: true,
      depth: 0,
      data: {
        _status: 'draft',
        authors: [staff.id],
        content: buildRichText('Draft body'),
        excerpt: 'Draft summary',
        slug: 'recheck-' + subject,
        title: 'Recheck draft',
      },
    })
    try {
      await signIn()
      const first = provider.sessionId
      await advance(60_000)
      await nextSession()
      await signIn()
      const second = provider.sessionId
      await advance(1_740_000)
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: staff.capabilities })
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      expect([401, 403, 404]).toContain((await readStaff(first)).status)
      expect(await stored()).toMatchObject({
        id: staff.id,
        role: staff.role,
        supabaseUserId: subject,
        capabilities: [],
      })
      expect(await principal()).toBeNull()
      expect(provider.calls.directory).toBe(10)
      await nextSession()
      directGroups('content-manager')
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, role: 'content-manager', capabilities: [] })
      for (const prior of [first, second]) expect([401, 403, 404]).toContain((await readStaff(prior)).status)
      expect(provider.calls.directory).toBe(4)
      expect(await payload.findByID({ collection: 'posts', id: post.id, draft: true, depth: 0 })).toMatchObject({
        authors: [staff.id],
      })
    } finally {
      await payload.delete({
        collection: 'posts',
        id: post.id,
        overrideAccess: true,
        context: { disableRevalidate: true },
      })
    }
  })

  it.each(['removed', 'suspended', 'archived'] as const)(
    'also revokes earlier Google approvals when a new sign-in finds the account %s',
    async (reason) => {
      await signIn()
      const previous = provider.sessionId
      await nextSession()
      if (reason === 'removed') provider.groups.set(provider.roleGroups.admin, { members: [] })
      else provider.account[reason] = true
      expect((await attemptSignIn()).status).toBe(403)
      expect([401, 403, 404]).toContain((await readStaff(previous)).status)
      expect((await stored()).capabilities).toEqual(reason === 'removed' ? [] : staff.capabilities)
      expect(provider.calls.revocations).toBe(1)
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({
        id: staff.id,
        capabilities: reason === 'removed' ? [] : staff.capabilities,
      })
      expect([401, 403, 404]).toContain((await readStaff(previous)).status)
      expect(provider.calls.directory).toBe(5)
    },
  )

  it('denies the expired request but cannot revoke a younger session until the first marker write succeeds', async () => {
    await expireFirstSession()
    const { sessionId, secondSession } = provider
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    const hooks = payload.collections['payload-kv'].config.hooks
    const beforeChange = hooks.beforeChange
    let attempts = 0
    hooks.beforeChange = [
      ...beforeChange,
      ({ data }) => {
        if (data.key.includes(':session:revoked:')) {
          attempts++
          throw new Error('Synthetic marker write failed')
        }
        return data
      },
    ]
    try {
      expect([401, 403, 404]).toContain((await readStaff()).status)
      expect(attempts).toBe(1)
      expect((await stored()).capabilities).toEqual(staff.capabilities)
      expect((await readStaff(secondSession)).status).toBe(200)
    } finally {
      hooks.beforeChange = beforeChange
    }
    expect([401, 403, 404]).toContain((await readStaff()).status)
    expect((await stored()).capabilities).toEqual([])
    expect([401, 403, 404]).toContain((await readStaff(secondSession)).status)
    await nextSession()
    await signIn()
    expect(await principal()).toMatchObject({ id: staff.id, capabilities: [] })
    for (const prior of [sessionId, secondSession]) expect([401, 403, 404]).toContain((await readStaff(prior)).status)
  })

  it('rolls back a role change and pending cleanup with a failed approval and keeps prior sessions revoked on retry', async () => {
    await expireFirstSession()
    const { sessionId, secondSession } = provider
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    await withFailedCapabilityRemoval(async () => {
      expect([401, 403, 404]).toContain((await readStaff()).status)
      expect([401, 403, 404]).toContain((await readStaff(secondSession)).status)
      expect(await stored()).toMatchObject({ role: staff.role, capabilities: staff.capabilities })
    })
    browser.clear()
    await nextSession()
    directGroups('support')
    const failed = provider.sessionId
    const hooks = payload.collections['payload-kv'].config.hooks
    const beforeChange = hooks.beforeChange
    let cleaned: PlatformStaff | undefined
    hooks.beforeChange = [
      ...beforeChange,
      async ({ data, req }) => {
        if (data.data?.staffId === staff.id) {
          cleaned = await payload.findByID({
            collection: 'platformStaff',
            id: staff.id,
            overrideAccess: true,
            req,
            depth: 0,
          })
          throw new Error('Synthetic approval write failed')
        }
        return data
      },
    ]
    try {
      expect((await attemptSignIn()).status).toBe(503)
      expect(cleaned).toMatchObject({ id: staff.id, role: 'support', capabilities: [] })
      expect(browser.size).toBe(0)
      expect(provider.calls.revocations).toBe(1)
      expect(await stored()).toMatchObject({ role: staff.role, capabilities: staff.capabilities })
      for (const prior of [sessionId, secondSession, failed])
        expect([401, 403, 404]).toContain((await readStaff(prior)).status)
    } finally {
      hooks.beforeChange = beforeChange
    }
    await nextSession()
    directGroups('support')
    await signIn()
    expect(await principal()).toMatchObject({ id: staff.id, role: 'support', capabilities: [] })
    expect((await stored()).capabilities).toEqual([])
    for (const prior of [sessionId, secondSession, failed])
      expect([401, 403, 404]).toContain((await readStaff(prior)).status)
  })

  it.each(['recheck', 'sign-in'])(
    'keeps earlier sessions revoked and retries a failed capability cleanup before publishing new access after %s',
    async (source) => {
      await signIn()
      const expired = provider.sessionId
      await advance(60_000)
      await nextSession()
      await signIn()
      const current = provider.sessionId
      await advance(1_740_000)
      expect(await principal()).toMatchObject({ id: staff.id, capabilities: staff.capabilities })
      if (source === 'sign-in') await nextSession()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      const hooks = payload.collections.platformStaff.config.hooks
      const beforeChange = hooks.beforeChange
      let failed = 0
      hooks.beforeChange = [
        ...beforeChange,
        ({ operation, data, originalDoc }) => {
          if (operation === 'update' && originalDoc?.id === staff.id && data.capabilities?.length === 0) {
            failed++
            throw new Error('Synthetic staff update failed')
          }
          return data
        },
      ]
      try {
        if (source === 'sign-in') expect((await attemptSignIn()).status).toBe(503)
        else expect([401, 403, 404]).toContain((await readStaff(expired)).status)
        expect(failed).toBe(1)
        expect((await stored()).capabilities).toEqual(staff.capabilities)
        expect([401, 403, 404]).toContain((await readStaff(current)).status)
        browser.clear()
        await nextSession()
        expect((await attemptSignIn()).status).toBe(503)
        expect(browser.size).toBe(0)
        expect(failed).toBe(2)
        expect([401, 403, 404]).toContain((await readStaff()).status)
      } finally {
        hooks.beforeChange = beforeChange
      }
      await nextSession()
      await signIn()
      expect(await principal()).toMatchObject({ id: staff.id, role: staff.role, capabilities: [] })
      expect((await stored()).capabilities).toEqual([])
      for (const previous of [current, expired]) expect([401, 403, 404]).toContain((await readStaff(previous)).status)
    },
  )

  it('prevents a delayed positive sign-in from overriding a newer removal at the same timestamp', async () => {
    await signIn()
    const active = provider.sessionId
    await advance(1_800_000)
    browser.clear()
    await nextSession()
    const lookup = delayAccountRead()
    const pending = attemptSignIn()
    try {
      await lookup.reached()
      provider.groups.set(provider.roleGroups.admin, { members: [] })
      expect([401, 403, 404]).toContain((await readStaff(active)).status)
      expect((await stored()).capabilities).toEqual([])
    } finally {
      lookup.release()
    }
    expect((await pending).status).toBe(403)
    expect(browser.size).toBe(0)
    expect([401, 403, 404]).toContain((await readStaff()).status)
    expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, revocations: 1 })
  })

  it.each(['support', 'admin'] as const)(
    'preserves independent password access for a %s alias beyond the Google deadline and group loss',
    async (role) => {
      await signIn()
      browser.clear()
      const aliasId = randomUUID()
      const credentials = provider.registerAlias(role + '-' + email, aliasId, 'platform')
      const capabilities: PlatformStaff['capabilities'] = role === 'support' ? ['conversation-moderation'] : []
      const alias = await payload.create({
        collection: 'platformStaff',
        overrideAccess: true,
        context: { trustedPlatformStaffOps: true },
        data: {
          firstName: 'Test',
          lastName: 'Alias',
          role,
          email: credentials.email,
          supabaseUserId: aliasId,
          capabilities,
        },
      })
      try {
        const login = await loginWithPassword(
          new NextRequest(provider.origin + '/api/auth/login', {
            method: 'POST',
            headers: {
              ...Object.fromEntries(requestHeaders),
              origin: provider.origin,
              'content-type': 'application/json',
            },
            body: JSON.stringify(credentials),
          }),
        )
        expect(login.status).toBe(200)
        const access = { id: alias.id, role, capabilities }
        expect(await principal()).toMatchObject(access)
        await advance(1_800_001)
        provider.groups.set(provider.roleGroups.admin, { members: [] })
        expect(await principal()).toMatchObject(access)
        expect(provider.calls).toMatchObject({ directory: 5, credentials: 2 })
        expect([401, 403, 404]).toContain((await readStaff()).status)
        expect((await stored()).capabilities).toEqual([])
        expect(await principal()).toMatchObject(access)
        expect(provider.calls).toMatchObject({ directory: 10, credentials: 4, login: 1, unexpected: 0 })
        expect(await signOutAction()).toBe(true)
        expect(await principal()).toBeNull()
      } finally {
        await payload.delete({ collection: 'platformStaff', id: alias.id, overrideAccess: true })
      }
    },
  )

  it('does not renew the previous role if Payload changes it during Directory verification', async () => {
    await signIn()
    await advance(1_800_000)
    const changeRole = (role: PlatformStaff['role']) =>
      payload.update({
        collection: 'platformStaff',
        id: staff.id,
        data: { role },
        context: { trustedPlatformStaffOps: true },
      })
    const lookup = delayAccountRead()
    const pending = readStaff()
    try {
      await lookup.reached()
      await changeRole('support')
    } finally {
      lookup.release()
    }
    expect([401, 403, 404]).toContain((await pending).status)
    await changeRole('admin')
    provider.account.suspended = true
    expect(await principal()).toBeNull()
    expect((await stored()).capabilities).toEqual(staff.capabilities)
  })
})
