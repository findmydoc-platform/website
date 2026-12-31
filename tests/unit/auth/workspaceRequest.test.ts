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
  revokeSession: vi.fn(),
}))
const { getPayload, lookup, cookie } = vi.hoisted(() => ({ getPayload: vi.fn(), lookup: vi.fn(), cookie: vi.fn() }))
vi.mock('payload', () => ({ getPayload }))
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next/headers.js', () => ({ cookies: async () => ({ getAll: () => [], set: cookie }) }))
vi.mock('@/auth/workspace/approvals', () => storage)
vi.mock('@/auth/utilities/userLookup', () => ({ findUserBySupabaseId: lookup }))

const endpoint = workspaceOrigin + '/api/auth/workspace'
const server = { secret: randomUUID() }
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
    provider = await workspaceProvider(subject, email)
    provider.install()
    getPayload.mockResolvedValue(server)
    lookup.mockResolvedValue({ id: 9, supabaseUserId: subject, email, role: 'admin' })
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
    storage.approveSession.mockImplementationOnce(async () => {
      expect(provider.calls.directory).toBe(5)
      expect(cookie).not.toHaveBeenCalled()
    })
    expect((await complete()).status).toBe(200)
    expect(storage.approveSession).toHaveBeenCalledWith(
      server,
      expect.objectContaining({ subject, sessionId: provider.sessionId }),
      { staffId: 9, role: 'admin' },
      expect.any(Number),
    )
    expect(cookie).toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(0)
  })

  it.each([
    'other google',
    'other email',
    'other subject',
    'no principal',
    'password',
    'directory',
    'unknown identity',
  ] as const)('does not deliver cookies after %s', async (reason) => {
    const overrides: Record<string, unknown> = {}
    if (reason === 'other google') overrides.sub = 'other-account'
    if (reason === 'other email') overrides.email = 'other@findmydoc.eu'
    if (reason === 'other subject') provider.auth.user.id = randomUUID()
    if (reason === 'no principal') lookup.mockResolvedValueOnce(null)
    if (reason === 'password') provider.auth.method = 'password'
    if (reason === 'directory') provider.account.suspended = true
    if (reason === 'unknown identity') provider.auth.user.identities = []
    const result = await complete(overrides)
    expect(result.status).toBe(403)
    expect(storage.approveSession).not.toHaveBeenCalled()
    expect(cookie).not.toHaveBeenCalled()
    expect(provider.calls.revocations).toBe(1)
    if (reason !== 'directory') expect(provider.calls.directory).toBe(0)
    if (reason !== 'directory' && reason !== 'no principal') expect(lookup).not.toHaveBeenCalled()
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
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init)
      if (req.url.includes('/users/')) {
        stop.abort()
        req.signal.throwIfAborted()
      }
      return network(input, init)
    })
    expect((await complete({}, stop.signal)).ok).toBe(false)
    expect(cookie).not.toHaveBeenCalled()
    expect(storage.approveSession).not.toHaveBeenCalled()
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
