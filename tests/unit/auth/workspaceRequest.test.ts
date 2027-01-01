import { randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { POST } from '@/app/api/auth/workspace/route'
import * as authentication from '@/auth/utilities/sessionAuthentication'
import { revokePendingSession } from '@/auth/utilities/supaBaseServer'
import { previewOrigin, workspaceOrigin, workspaceProvider } from '../../fixtures/workspaceSignIn'

const storage = vi.hoisted(() => ({
  consumeChallenge: vi.fn(),
  challengeConsumed: vi.fn(),
  approveSession: vi.fn(),
  revokeWorkspaceAccess: vi.fn(),
  workspaceRevision: vi.fn(),
  revokeSession: vi.fn(),
}))
const { getPayload, lookup, cookie } = vi.hoisted(() => ({ getPayload: vi.fn(), lookup: vi.fn(), cookie: vi.fn() }))
vi.mock('payload', () => ({
  getPayload,
  createLocalReq: async ({ req, context }: { req?: object; context?: object }, payload: unknown) => ({
    ...req,
    context,
    payload,
  }),
  initTransaction: async (req: { transactionID: string }) => {
    req.transactionID = crypto.randomUUID()
    return true
  },
  commitTransaction: vi.fn(),
  killTransaction: vi.fn(),
}))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next/headers.js', () => ({ cookies: async () => ({ getAll: () => [], set: cookie }) }))
vi.mock('@/auth/workspace/approvals', () => storage)

const endpoint = workspaceOrigin + '/api/auth/workspace'
const server = { logger: { warn: vi.fn() }, secret: randomUUID(), find: lookup, create: vi.fn(), delete: vi.fn() }
const subject = randomUUID()
const email = 'workspace@findmydoc.eu'
let provider: Awaited<ReturnType<typeof workspaceProvider>>
const start = JSON.stringify({ action: 'start' })
const post = (body: string, headers: Record<string, string> = {}, url = endpoint, signal?: AbortSignal) =>
  POST(
    new NextRequest(url, {
      method: 'POST',
      signal,
      headers: { origin: workspaceOrigin, host: new URL(url).host, 'content-type': 'application/json', ...headers },
      body,
    }),
  )

async function complete(overrides: Record<string, unknown> = {}, signal?: AbortSignal) {
  const init = await post(start)
  const { nonce } = await init.json()
  const credential = await provider.google(nonce, overrides)
  provider.auth.idToken = credential
  return post(
    JSON.stringify({ action: 'complete', credential }),
    {
      cookie: init.headers.get('set-cookie')!.split(';')[0]!,
    },
    endpoint,
    signal,
  )
}

describe('Staff Google sign-in request', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    storage.approveSession.mockResolvedValue(true)
    storage.consumeChallenge.mockResolvedValue(101)
    provider = await workspaceProvider(subject, email)
    provider.install()
    getPayload.mockResolvedValue(server)
    lookup.mockImplementation(async ({ collection }) => ({
      docs: collection === 'platformStaff' ? [{ id: 9, supabaseUserId: subject, email, role: 'admin' }] : [],
    }))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('accepts a same-origin JSON start and sets a private five-minute challenge', async () => {
    const result = await post(start, {
      'sec-fetch-site': 'same-origin',
      'content-type': 'Application/JSON ; charset=utf-8',
    })
    expect(result.status).toBe(200)
    expect(result.headers.get('cache-control')).toContain('no-store')
    expect(result.headers.get('set-cookie')).toMatch(/Max-Age=300/i)
    expect(result.headers.get('set-cookie')).toMatch(/path=\/api\/auth\/workspace/i)
    expect(result.headers.get('set-cookie')).toMatch(/httponly/i)
    expect(result.headers.get('set-cookie')).not.toMatch(/; Secure(?:;|$)/i)
    expect(result.headers.get('set-cookie')).toMatch(/samesite=strict/i)
  })
  it('starts on the exact shared Preview origin with a Secure challenge cookie', async () => {
    const preview = await workspaceProvider(subject, email, 'preview')
    preview.install()
    const url = previewOrigin + '/api/auth/workspace'
    const headers = { origin: previewOrigin, host: new URL(previewOrigin).host }
    const result = await post(start, headers, url)
    expect(result.status).toBe(200)
    expect(result.headers.get('set-cookie')).toMatch(/; Secure(?:;|$)/i)
    expect((await post(start, { ...headers, host: 'other.vercel.app' }, url)).status).toBe(404)
    expect((await post(start, { ...headers, origin: workspaceOrigin }, url)).status).toBe(403)
    expect((await post(start, headers, endpoint)).status).toBe(403)
    expect(getPayload).toHaveBeenCalledTimes(1)
  })
  it('lets the user keep a live sign-in open ten times without contacting an identity provider', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const first = await post(start)
    const { nonce } = await first.json()
    const extend = JSON.stringify({ action: 'extend', nonce })
    let cookie = first.headers.get('set-cookie')!.split(';')[0]!
    for (let i = 1; i <= 10; i++) {
      vi.advanceTimersByTime(299999)
      const response = await post(extend, { cookie })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true, canExtend: i < 10 })
      expect(response.headers.get('set-cookie')).toMatch(/Max-Age=300/i)
      cookie = response.headers.get('set-cookie')!.split(';')[0]!
    }
    vi.advanceTimersByTime(240000)
    expect((await post(extend, { cookie })).status).toBe(403)
    expect(provider.calls.login).toBe(0)
    expect(storage.consumeChallenge).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
  })

  it('never extends an expired, consumed, mismatched or cross-origin sign-in', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const first = await post(start)
    const { nonce } = await first.json()
    const cookie = first.headers.get('set-cookie')!.split(';')[0]!
    const other = await post(start)
    const extend = JSON.stringify({ action: 'extend', nonce })
    vi.advanceTimersByTime(240000)
    expect((await post(extend, { cookie: other.headers.get('set-cookie')!.split(';')[0]! })).status).toBe(403)
    expect((await post(extend, { cookie, origin: 'https://example.invalid' })).status).toBe(403)
    expect((await post(extend)).status).toBe(403)
    storage.challengeConsumed.mockResolvedValueOnce(true)
    expect((await post(extend, { cookie })).status).toBe(403)
    vi.advanceTimersByTime(60000)
    expect((await post(extend, { cookie })).status).toBe(403)
    expect(storage.consumeChallenge).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
  })

  it.each([
    { origin: 'https://example.invalid' },
    { origin: '' },
    { 'sec-fetch-site': 'same-site' },
    { 'sec-fetch-site': 'cross-site' },
    { authorization: 'Bearer fixture' },
    { 'content-type': 'text/plain' },
    { 'content-type': 'application/jsonx' },
    { 'content-type': '' },
  ] as Record<string, string>[])(
    'denies a cross-origin, authenticated or ambiguous request, case %#',
    async (headers) => {
      expect((await post(start, headers)).status).toBe(403)
      expect(getPayload).not.toHaveBeenCalled()
    },
  )
  it('rejects requests without a declared media type', async () => {
    const req = new NextRequest(endpoint, { method: 'POST', headers: { origin: workspaceOrigin } })
    expect((await POST(req)).status).toBe(403)
    expect(getPayload).not.toHaveBeenCalled()
  })
  it('rejects inconsistent deployment settings before parsing client data', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    expect((await post('invalid', { origin: 'https://example.invalid' })).status).toBe(404)
    expect(getPayload).not.toHaveBeenCalled()
  })
  it('rejects a foreign destination even with an allowed Origin header', async () => {
    expect((await post(start, {}, 'https://example.invalid/api/auth/workspace')).status).toBe(403)
  })
  it('bounds the streamed request even if no length is declared', async () => {
    expect((await post(start, { 'content-length': '16385' })).status).toBe(413)
    expect((await post(start.padEnd(16385, ' '))).status).toBe(413)
    expect((await post(start.padEnd(16384, ' '), { 'content-length': '16384' })).status).toBe(200)
  })
  it.each([
    '{',
    'null',
    '{}',
    JSON.stringify({ action: 'start', nonce: 'external' }),
    JSON.stringify({ action: 'complete', credential: '' }),
  ])('rejects malformed or extra data, case %#', async (body) => {
    expect((await post(body)).status).toBe(400)
    expect(getPayload).not.toHaveBeenCalled()
  })
  it('keeps the latest sign-in usable when an older tab submits its Google credential', async () => {
    const first = await post(start)
    const latest = await post(start)
    const headers = { cookie: latest.headers.get('set-cookie')!.split(';')[0]! }
    const staleCredential = await provider.google((await first.json()).nonce)
    const rejected = await post(JSON.stringify({ action: 'complete', credential: staleCredential }), headers)
    expect(rejected.status).toBe(403)
    expect(rejected.headers.get('set-cookie')).toBeNull()
    expect(storage.consumeChallenge).not.toHaveBeenCalled()
    expect(provider.calls.login).toBe(0)

    const credential = await provider.google((await latest.json()).nonce)
    provider.auth.idToken = credential
    const accepted = await post(JSON.stringify({ action: 'complete', credential }), headers)
    expect(accepted.status).toBe(200)
    expect(accepted.headers.get('set-cookie')).toMatch(/Max-Age=0/i)
    expect(storage.consumeChallenge).toHaveBeenCalledTimes(1)
  })

  it('publishes the matching session only after both the role check and private grant', async () => {
    lookup.mockResolvedValueOnce({
      docs: [
        { id: 8, supabaseUserId: randomUUID(), email: 'alias-' + email, role: 'support' },
        { id: 9, supabaseUserId: subject, email: email.toUpperCase(), role: 'admin' },
      ],
    })
    storage.workspaceRevision.mockImplementationOnce(async () => {
      expect(provider.calls.directory).toBe(0)
      return { version: 31, generation: 18 }
    })
    storage.approveSession.mockImplementationOnce(async () => {
      expect(provider.calls.directory).toBe(5)
      expect(cookie).not.toHaveBeenCalled()
      return true
    })
    expect((await complete()).status).toBe(200)
    expect(storage.approveSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId, revision: { version: 31, generation: 18 } }),
      { staffId: 9, role: 'admin' },
      { role: 'admin', checkedAt: expect.any(Number), id: 101 },
    )
    expect(cookie).toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(0)
  })

  function newAccount(initial: object | null = null, reserved = initial) {
    provider.auth.user.app_metadata = { provider: 'google', providers: ['google'] }
    let staff = initial
    const keys: object[] = []
    lookup.mockImplementation(async ({ collection }) => ({
      docs: collection === 'payload-kv' ? keys : collection === 'platformStaff' && staff ? [staff] : [],
    }))
    server.create.mockImplementation(async ({ collection, data }) => {
      if (collection === 'payload-kv') {
        staff = reserved
        const key = { id: keys.length + 1, ...data }
        keys.push(key)
        return key
      }
      staff = { id: 9, ...data }
      return staff
    })
  }

  it('completes provisioning after a previous attempt classified the identity without creating the staff account', async () => {
    newAccount()
    provider.auth.user.app_metadata.user_type = 'platform'
    expect((await complete()).status).toBe(200)
    expect(provider.calls.updates).toBe(0)
    expect(storage.approveSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
      { staffId: 9, role: 'admin' },
      { role: 'admin', checkedAt: expect.any(Number), id: 101 },
    )
    expect(cookie).toHaveBeenCalled()
  })

  it('provisions an eligible new Google identity without taking role or permissions from user metadata', async () => {
    newAccount()
    provider.auth.user.user_metadata = { role: 'admin', capabilities: ['conversation-moderation'] }
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
    expect((await complete()).status).toBe(200)
    expect(provider.calls.updates).toBe(1)
    expect(storage.approveSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
      { staffId: 9, role: 'support' },
      { role: 'support', checkedAt: expect.any(Number), id: 101 },
    )
    expect(cookie).toHaveBeenCalled()
  })

  it.each([
    { user_type: 'patient' },
    { user_type: 'clinic' },
    { user_type: '' },
    { user_type: null },
    { providers: ['email', 'google'] },
    { providers: ['google', 'email'] },
    { providers: null },
    { providers: { 0: 'google', length: 1 } },
    { providers: ['email'] },
    { provider: 'email' },
    { onboarding_key: 'pending' },
    { user_type: 'platform', onboarding_key: 'reserved' },
  ])('refuses ambiguous or conflicting provider classifications, case %#', async (metadata) => {
    newAccount()
    Object.assign(provider.auth.user.app_metadata, metadata)
    provider.auth.user.user_metadata = { user_type: 'platform', role: 'admin' }
    expect((await complete()).status).toBe(403)
    expect(provider.calls).toMatchObject({ directory: 0, updates: 0, revocations: 1 })
    expect(cookie).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
  })

  it('refuses an unclassified account linked to a second identity', async () => {
    newAccount()
    provider.auth.user.identities.push({ ...provider.auth.user.identities[0]!, provider: 'email' })
    expect((await complete()).status).toBe(403)
    expect(provider.calls).toMatchObject({ directory: 0, updates: 0, revocations: 1 })
    expect(cookie).not.toHaveBeenCalled()
  })

  it.each(['app_metadata', 'identities'] as const)(
    'rejects a missing %s before attempting enrollment',
    async (field) => {
      newAccount()
      Reflect.deleteProperty(provider.auth.user, field)
      expect((await complete()).status).toBe(403)
      expect(provider.calls).toMatchObject({ directory: 0, updates: 0, revocations: 1 })
      expect(cookie).not.toHaveBeenCalled()
    },
  )

  it.each(['role', 'principal', 'removed', 'duplicate', 'earlier mismatch'] as const)(
    'rejects a changed staff binding when the second check reports %s',
    async (change) => {
      const current = { id: 9, supabaseUserId: subject, email, role: 'admin' }
      let first = true
      lookup.mockImplementation(async ({ collection }) => {
        if (collection !== 'platformStaff') return { docs: [] }
        if (first) {
          first = false
          return { docs: [change === 'earlier mismatch' ? { ...current, role: 'support' } : current] }
        }
        if (change === 'removed') return { docs: [] }
        if (change === 'duplicate') return { docs: [current, { ...current, id: 12 }] }
        if (change === 'role') return { docs: [{ ...current, role: 'support' }] }
        if (change === 'principal') return { docs: [{ ...current, id: 12 }] }
        return { docs: [current] }
      })
      expect((await complete()).status).toBe(403)
      expect(cookie).not.toHaveBeenCalled()
      expect(storage.approveSession).not.toHaveBeenCalled()
    },
  )

  it.each([undefined, 17] as const)(
    'checks a concurrent role change against the original revision %s',
    async (version) => {
      const current = { id: 9, supabaseUserId: subject, email }
      lookup.mockImplementation(async ({ collection }) => ({
        docs:
          collection === 'platformStaff' ? [{ ...current, role: provider.calls.directory ? 'admin' : 'support' }] : [],
      }))
      const revision = version ? { version, generation: 11 } : undefined
      storage.workspaceRevision.mockResolvedValueOnce(revision).mockResolvedValueOnce({ version: 18 })
      provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
      expect((await complete()).status).toBe(200)
      expect(storage.approveSession).toHaveBeenCalledExactlyOnceWith(
        server,
        expect.objectContaining({ subject, revision }),
        { staffId: 9, role: 'support' },
        { role: 'support', checkedAt: expect.any(Number), id: 101 },
      )
    },
  )

  it.each(['removed', 'replaced'] as const)(
    'rejects first classification if the matched staff record was %s before reservation',
    async (change) => {
      const current = { id: 9, supabaseUserId: subject, email, role: 'admin' }
      newAccount(current, change === 'removed' ? null : { ...current, id: 12 })
      expect((await complete()).status).toBe(403)
      expect(provider.calls).toMatchObject({ login: 1, updates: 0, revocations: 1 })
      expect(server.create).not.toHaveBeenCalledWith(expect.objectContaining({ collection: 'platformStaff' }))
      expect(storage.approveSession).not.toHaveBeenCalled()
      expect(cookie).not.toHaveBeenCalled()
    },
  )

  it('classifies a Google-only account once when the same staff record remains reserved', async () => {
    newAccount({ id: 17, supabaseUserId: subject, email, role: 'admin' })
    expect((await complete()).status).toBe(200)
    expect(provider.calls).toMatchObject({ login: 1, updates: 1, revocations: 0 })
    expect(server.create).not.toHaveBeenCalledWith(expect.objectContaining({ collection: 'platformStaff' }))
    expect(storage.approveSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
      { staffId: 17, role: 'admin' },
      { role: 'admin', checkedAt: expect.any(Number), id: 101 },
    )
    expect(cookie).toHaveBeenCalled()
  })

  it('withholds a first Google session when the server cannot classify the account', async () => {
    newAccount()
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined)
    expect((await complete()).status).toBe(503)
    expect(provider.calls).toMatchObject({ login: 1, updates: 0, revocations: 1 })
    expect(server.create).not.toHaveBeenCalledWith(expect.objectContaining({ collection: 'platformStaff' }))
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })

  it('reuses an existing platform identity without requiring a classification write', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined)
    expect((await complete()).status).toBe(200)
    expect(provider.calls).toMatchObject({ login: 1, updates: 0, revocations: 0 })
    expect(storage.approveSession).toHaveBeenCalledOnce()
    expect(cookie).toHaveBeenCalled()
  })

  it('withholds the grant when the browser cancels during the final principal check', async () => {
    const stop = new AbortController()
    lookup.mockImplementation(async ({ collection }) => {
      if (collection !== 'platformStaff') return { docs: [] }
      if (provider.calls.directory) stop.abort()
      return { docs: [{ id: 9, supabaseUserId: subject, email, role: 'admin' }] }
    })
    expect((await complete({}, stop.signal)).status).toBe(503)
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(1)
    expect(cookie).not.toHaveBeenCalled()
  })

  it('does not release an existing staff session if classification changes during eligibility checks', async () => {
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(input, init)
      if (request.url.includes('/users/' + provider.googleId)) provider.auth.user.app_metadata.user_type = 'clinic'
      return response
    })
    expect((await complete()).status).toBe(403)
    expect(provider.calls).toMatchObject({ updates: 0, revocations: 1 })
    expect(cookie).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
  })

  it.each([
    'same subject with a different address',
    'same address with no subject',
    'duplicate staff',
    'duplicate staff after a full page of similar addresses',
    'patient binding',
    'clinic reservation',
  ] as const)('refuses %s without granting or rewriting a principal', async (conflict) => {
    const staff = { id: 9, supabaseUserId: subject, email, role: 'admin' }
    const competing = { id: 12, supabaseUserId: randomUUID(), email: email.toUpperCase(), role: 'support' }
    lookup.mockImplementation(async ({ collection }) => {
      if (collection === 'patients' && conflict === 'patient binding')
        return { docs: [{ supabaseUserId: subject, email: 'different-' + email }] }
      if (collection === 'clinicStaff' && conflict === 'clinic reservation')
        return { docs: [{ supabaseUserId: null, email: email.toUpperCase() }] }
      if (collection !== 'platformStaff') return { docs: [] }
      if (conflict === 'same subject with a different address') return { docs: [{ ...staff, email: 'other-' + email }] }
      if (conflict === 'same address with no subject') return { docs: [{ ...staff, supabaseUserId: null }] }
      if (conflict === 'duplicate staff') return { docs: [staff, { ...staff, id: 10 }] }
      if (conflict === 'duplicate staff after a full page of similar addresses')
        return { docs: [staff, ...Array.from({ length: 32 }, (_, id) => ({ email: id + '-' + email })), competing] }
      return { docs: [staff] }
    })
    expect((await complete()).status).toBe(403)
    expect(provider.calls).toMatchObject({ directory: 0, updates: 0, revocations: 1 })
    expect(server.create).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
  })

  it.each(['platform', 'unclassified'])(
    'keeps the original %s principal until the new role is approved',
    async (kind) => {
      if (kind === 'unclassified') newAccount({ id: 9, supabaseUserId: subject, email, role: 'admin' })
      provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
      expect((await complete()).status).toBe(200)
      expect(storage.approveSession).toHaveBeenCalledExactlyOnceWith(
        server,
        expect.objectContaining({ subject, sessionId: provider.sessionId }),
        { staffId: 9, role: 'admin' },
        { role: 'support', checkedAt: expect.any(Number), id: 101 },
      )
      expect(server.logger.warn).toHaveBeenCalledExactlyOnceWith({
        event: 'auth.workspace.role_overlap',
        roles: ['admin', 'support'],
      })
      expect(cookie).toHaveBeenCalled()
    },
  )

  it.each(['missing group', 'incomparable groups', 'incomplete list'] as const)(
    'does not create or change a principal when Directory returns %s',
    async (reason) => {
      newAccount()
      const { groups, roleGroups, direct } = provider
      if (reason === 'missing group') groups.set(roleGroups.admin, { members: [] })
      if (reason === 'incomparable groups') {
        groups.set(roleGroups.support, { members: [direct] })
        groups.set(roleGroups['content-manager'], { members: [direct] })
      }
      if (reason === 'incomplete list') groups.set(roleGroups.support, {})
      expect((await complete()).status).toBe(403)
      expect(provider.calls).toMatchObject({ updates: 0, revocations: 1 })
      expect(server.create).not.toHaveBeenCalled()
      expect(cookie).not.toHaveBeenCalled()
      expect(storage.approveSession).not.toHaveBeenCalled()
    },
  )

  it.each([
    'changed before update',
    'rejected response',
    'different subject',
    'onboarding in response',
    'patient in response',
    'changed after update',
  ] as const)('withholds the new session for conflicting trusted metadata, %s', async (conflict) => {
    newAccount()
    const { user } = provider.auth
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(input, init)
      if (conflict === 'changed before update' && request.url.includes('/users/' + provider.googleId))
        user.app_metadata.user_type = 'clinic'
      if (request.method === 'PUT') {
        if (conflict === 'rejected response') return Response.json({ code: 'rejected' }, { status: 403 })
        if (conflict === 'different subject') {
          const id = randomUUID()
          return Response.json({
            ...user,
            id,
            identities: user.identities.map((identity) => ({ ...identity, user_id: id })),
          })
        }
        if (conflict === 'onboarding in response')
          return Response.json({ ...user, app_metadata: { ...user.app_metadata, onboarding_key: 'pending' } })
        if (conflict === 'patient in response')
          return Response.json({ ...user, app_metadata: { ...user.app_metadata, user_type: 'patient' } })
        if (conflict === 'changed after update') user.app_metadata.user_type = 'patient'
      }
      return response
    })
    expect((await complete()).status).toBe(403)
    expect(provider.calls.updates).toBe(conflict === 'changed before update' ? 0 : 1)
    expect(server.create.mock.calls.some(([input]) => input.collection === 'platformStaff')).toBe(false)
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(1)
  })

  it.each(['removed', 'suspended'] as const)('leaves other sessions alone for a new %s account', async (reason) => {
    newAccount()
    if (reason === 'removed') provider.groups.set(provider.roleGroups.admin, { members: [] })
    else provider.account.suspended = true
    expect((await complete()).status).toBe(403)
    expect(provider.calls).toMatchObject({ updates: 0, revocations: 1 })
    expect(server.create).not.toHaveBeenCalled()
    expect(storage.revokeWorkspaceAccess).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })

  it('requires an existing Payload binding to revoke a classified Google account after group loss', async () => {
    newAccount()
    provider.auth.user.app_metadata.user_type = 'platform'
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    expect((await complete()).status).toBe(403)
    expect(provider.calls).toMatchObject({ directory: 5, revocations: 1, updates: 0 })
    expect(server.create).not.toHaveBeenCalled()
    expect(storage.revokeWorkspaceAccess).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })

  it('does not revoke other sessions if the verified staff identity changes during a negative check', async () => {
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const response = await network(request)
      if (request.url.includes('/users/' + provider.googleId)) provider.auth.user.app_metadata.user_type = 'clinic'
      return response
    })
    expect((await complete()).status).toBe(403)
    expect(provider.calls.revocations).toBe(1)
    expect(storage.revokeWorkspaceAccess).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })

  it('discards the pending session if a later revocation prevents approving it', async () => {
    storage.approveSession.mockResolvedValueOnce(false)
    expect((await complete()).status).toBe(403)
    expect(storage.revokeSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
    )
    expect(provider.calls.revocations).toBe(1)
    expect(cookie).not.toHaveBeenCalled()
  })

  it('revokes an approved session if the request ends before the cookies can be published', async () => {
    const stop = new AbortController()
    storage.approveSession.mockImplementationOnce(async () => {
      stop.abort()
      return true
    })
    expect((await complete({}, stop.signal)).status).toBe(503)
    expect(cookie).not.toHaveBeenCalled()
    expect(storage.revokeSession).toHaveBeenCalledExactlyOnceWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
    )
    expect(provider.calls.revocations).toBe(1)
  })

  it.each(['removed', 'suspended', 'unavailable', 'ambiguous'] as const)(
    'limits revocation to conclusive evidence at sign-in (%s)',
    async (problem) => {
      storage.workspaceRevision.mockResolvedValueOnce({ version: 15, generation: 15 })
      const grants = { 'conversation-moderation': 19 }
      lookup.mockImplementation(async ({ collection }) => ({
        docs:
          collection === 'payload-kv'
            ? [{ data: grants }]
            : collection === 'platformStaff'
              ? [{ id: 9, supabaseUserId: subject, email, role: 'admin' }]
              : [],
      }))
      if (problem === 'removed') provider.groups.set(provider.roleGroups.admin, { members: [] })
      if (problem === 'suspended') provider.account.suspended = true
      if (problem === 'unavailable') provider.groups.set(provider.roleGroups.support, {})
      if (problem === 'ambiguous') {
        provider.groups.set(provider.roleGroups.support, { members: [provider.direct] })
        provider.groups.set(provider.roleGroups['content-manager'], { members: [provider.direct] })
      }
      expect((await complete()).status).toBe(403)
      if (problem !== 'unavailable') {
        expect(storage.revokeWorkspaceAccess).toHaveBeenCalledExactlyOnceWith(
          server,
          expect.objectContaining({
            subject,
            sessionId: provider.sessionId,
            revision: { version: 15, generation: 15 },
            grants: problem === 'removed' ? grants : undefined,
          }),
          { staffId: 9, role: 'admin' },
          problem,
        )
      } else {
        expect(storage.revokeWorkspaceAccess).not.toHaveBeenCalled()
      }
      expect(storage.approveSession).not.toHaveBeenCalled()
      expect(cookie).not.toHaveBeenCalled()
      expect(provider.calls.revocations).toBe(1)
    },
  )

  it.each([
    ['suspended', 'absent', 'removed'],
    ['archived', 'absent', 'removed'],
    ['suspended', 'unknown', 'suspended'],
    ['archived', 'inactive', 'suspended'],
  ] as const)('revokes a %s account with %s membership as %s', async (status, membership, reason) => {
    provider.account[status] = true
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    if (membership === 'unknown') provider.groups.set(provider.roleGroups.admin, {})
    if (membership === 'inactive')
      provider.groups.set(provider.roleGroups.admin, { members: [{ ...provider.direct, status: 'SUSPENDED' }] })
    expect((await complete()).status).toBe(403)
    expect(storage.revokeWorkspaceAccess).toHaveBeenCalledExactlyOnceWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
      { staffId: 9, role: 'admin' },
      reason,
    )
    expect(cookie).not.toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(1)
  })

  it.each([
    'other google',
    'other email',
    'other subject',
    'conflicting principal',
    'password',
    'directory',
    'unknown identity',
  ] as const)('does not deliver cookies after %s', async (reason) => {
    const overrides: Record<string, unknown> = {}
    if (reason === 'other google') overrides.sub = 'other-account'
    if (reason === 'other email') overrides.email = 'other@findmydoc.eu'
    if (reason === 'other subject') provider.auth.user.id = randomUUID()
    if (reason === 'conflicting principal')
      lookup.mockResolvedValueOnce({ docs: [{ id: 9, supabaseUserId: randomUUID(), email, role: 'admin' }] })
    if (reason === 'password') provider.auth.method = 'password'
    if (reason === 'directory') provider.account.suspended = true
    if (reason === 'unknown identity') provider.auth.user.identities = []
    const result = await complete(overrides)
    expect(result.status).toBe(403)
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(1)
    if (reason !== 'directory') expect(provider.calls.directory).toBe(0)
    if (reason !== 'directory' && reason !== 'conflicting principal') expect(lookup).not.toHaveBeenCalled()
  })
  it.each(['missing', 'malformed', 'unavailable', 'changed'] as const)(
    'rejects a %s user when checking the current Auth identity after token verification',
    async (state) => {
      const network = globalThis.fetch
      vi.spyOn(authentication, 'verifySession').mockResolvedValue({
        status: 'verified',
        subject,
        sessionId: provider.sessionId,
        oauth: true,
      })
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init)
        if (request.url.endsWith('/auth/v1/user')) {
          if (state === 'unavailable') return Response.json({ code: 'bad_jwt' }, { status: 401 })
          if (state === 'malformed') return Response.json(null)
          if (state === 'missing') return Response.json({})
          const other = randomUUID()
          return Response.json({
            ...provider.auth.user,
            id: other,
            identities: provider.auth.user.identities.map((identity) => ({ ...identity, user_id: other })),
          })
        }
        return network(input, init)
      })
      const result = await complete()
      expect(result.status).toBe(state === 'malformed' ? 503 : 403)
      expect(lookup).not.toHaveBeenCalled()
      expect(cookie).not.toHaveBeenCalled()
      expect(provider.calls.revocations).toBe(1)
    },
  )
  it('revokes only the pending Supabase session when the browser cancels during Directory checks', async () => {
    const stop = new AbortController()
    const network = globalThis.fetch
    let interrupted = false
    provider.account.suspended = true
    provider.groups.set(provider.roleGroups.admin, { members: [] })
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init)
      if (req.url.includes('/hasMember/')) {
        stop.abort()
        interrupted = req.signal.aborted
      }
      return network(input, init)
    })
    expect((await complete({}, stop.signal)).ok).toBe(false)
    expect(interrupted).toBe(true)
    expect(cookie).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(storage.revokeWorkspaceAccess).not.toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(1)
  })

  it('reports an unconfirmed pending-session revocation to the handler without forwarding provider details', async () => {
    await expect(revokePendingSession('invalid-session')).rejects.toThrow('Pending session revocation failed')
    expect(provider.calls.revocations).toBe(0)
    expect(cookie).not.toHaveBeenCalled()
  })

  it('keeps the session unpublished when Supabase fails to revoke the pending token', async () => {
    provider.account.suspended = true
    const network = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (new Request(input, init).url.includes('/auth/v1/logout'))
        return Response.json({ code: 'bad_jwt' }, { status: 401 })
      return network(input, init)
    })
    expect((await complete()).status).toBe(503)
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
  })

  it('aborts publication and revokes a new grant if the response cookie store fails', async () => {
    cookie.mockImplementationOnce(() => {
      throw new Error('test store unavailable')
    })
    expect((await complete()).ok).toBe(false)
    expect(storage.revokeSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
    )
    expect(provider.calls.revocations).toBe(1)
  })
  it('never sends a second request to Supabase after a rejected challenge claim', async () => {
    storage.consumeChallenge.mockRejectedValueOnce(new Error('Already consumed'))
    expect((await complete()).ok).toBe(false)
    expect(provider.calls.login).toBe(0)
    expect(cookie).not.toHaveBeenCalled()
  })
})
