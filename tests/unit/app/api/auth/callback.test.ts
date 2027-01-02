import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { syntheticEmailVerification } from '../../../../fixtures/supabaseSession'

const flowId = 'c0dede24-a894-40a1-a9de-b3f1799142ff'
const { verifyOtpMock, getClaims, commitSession } = vi.hoisted(() => ({
  verifyOtpMock: vi.fn(),
  getClaims: vi.fn(),
  commitSession: vi.fn(),
}))

vi.mock('@/auth/utilities/supaBaseServer', () => ({
  createVerificationClient: () => ({ auth: { verifyOtp: verifyOtpMock, getClaims }, commitSession }),
}))

import { POST } from '@/app/api/auth/callback/route'

function pendingCookie(type: 'invite' | 'recovery') {
  const next = type === 'invite' ? '/auth/invite/complete' : '/auth/password/reset/complete'
  const value = Buffer.from(JSON.stringify({ next, tokenHash: 'secret-token-hash', type, flowId })).toString(
    'base64url',
  )
  return { next, value }
}

function request(type: 'invite' | 'recovery', origin = 'http://localhost', body = JSON.stringify({ flowId })) {
  const pending = pendingCookie(type)
  return {
    next: pending.next,
    request: new NextRequest('http://localhost/api/auth/callback', {
      body,
      headers: {
        'content-type': 'application/json',
        cookie: `findmydoc_auth_token_hash=${pending.value}`,
        origin,
      },
      method: 'POST',
    }),
  }
}

describe('POST /api/auth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://auth.example.invalid')
    verifyOtpMock.mockReset().mockResolvedValue(syntheticEmailVerification({ id: 'account' }, 'invite'))
    getClaims.mockRejectedValue(new Error('offline'))
  })
  afterEach(() => vi.unstubAllEnvs())

  it.each([
    undefined,
    { next: '/other' },
    { tokenHash: 23 },
    { tokenHash: '' },
    { flowId: 'invalid' },
    { flowId: null },
  ])('leaves Supabase untouched for a missing or malformed pending cookie (%j)', async (changes) => {
    const input = request('invite').request
    if (!changes) input.cookies.delete('findmydoc_auth_token_hash')
    else
      input.cookies.set(
        'findmydoc_auth_token_hash',
        Buffer.from(
          JSON.stringify({ type: 'invite', next: '/auth/invite/complete', tokenHash: 'offline', flowId, ...changes }),
        ).toString('base64url'),
      )
    const response = await POST(input)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: 'INVALID_OR_EXPIRED_LINK' })
    expect(verifyOtpMock).not.toHaveBeenCalled()
  })

  it.each([
    '{}',
    JSON.stringify({ flowId, next: '/admin' }),
    '{',
    'null',
    'true',
    '"bad-body"',
    JSON.stringify({ flowId: 'aa4a2dcd-cc20-418d-b837-73715a5194c7' }),
  ])('does not consume another tab’s pending invitation with body %s', async (body) => {
    const response = await POST(request('invite', 'http://localhost', body).request)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: 'INVALID_OR_EXPIRED_LINK' })
    expect(verifyOtpMock).not.toHaveBeenCalled()
    expect(response.headers.has('set-cookie')).toBe(false)
  })

  it.each([
    ['account', 'oauth'],
    ['other', 'invite'],
  ])('does not publish an invalid %s / %s verification', async (subject, method) => {
    verifyOtpMock.mockResolvedValueOnce(syntheticEmailVerification({ id: 'account' }, method, { sub: subject }))
    const response = await POST(request('invite').request)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: 'INVALID_OR_EXPIRED_LINK' })
    expect(commitSession).not.toHaveBeenCalled()
  })

  it.each([null, {}, { id: 'other' }])('rejects a provider session with a mismatched user (%j)', async (user) => {
    const { data } = syntheticEmailVerification({ id: 'account' }, 'invite')
    verifyOtpMock.mockResolvedValueOnce({ data: { ...data, session: { ...data.session, user } }, error: null })
    const response = await POST(request('invite').request)
    expect(response.status).toBe(400)
    expect(commitSession).not.toHaveBeenCalled()
  })

  it('requires an authenticated user in addition to the session identity', async () => {
    const { data } = syntheticEmailVerification({ id: 'account' }, 'invite')
    verifyOtpMock.mockResolvedValueOnce({ data: { ...data, user: null }, error: null })
    expect((await POST(request('invite').request)).status).toBe(400)
    expect(commitSession).not.toHaveBeenCalled()
  })

  it('does not publish cookies for a verification without a session', async () => {
    verifyOtpMock.mockResolvedValueOnce({ data: { session: null, user: { id: 'account' } }, error: null })
    const response = await POST(request('invite').request)
    expect(response.status).toBe(400)
    expect(commitSession).not.toHaveBeenCalled()
  })

  it.each([
    { iss: 'https://other.example.invalid/auth/v1' },
    { exp: 0 },
    { exp: 'not-an-expiry' },
    { session_id: 'bad-session' },
    { role: 'anon' },
    { aud: 'anon' },
  ])('does not publish inconsistent provider evidence (%j)', async (change) => {
    verifyOtpMock.mockResolvedValueOnce(syntheticEmailVerification({ id: 'account' }, 'invite', change))
    expect((await POST(request('invite').request)).status).toBe(400)
    expect(commitSession).not.toHaveBeenCalled()
  })

  it.each(['missing-signature', 'unknown-algorithm', 'bad-encoding', 'expired'])(
    'rejects %s in the direct provider response',
    async (invalid) => {
      const now = Date.now()
      const clock = vi.spyOn(Date, 'now').mockReturnValue(Math.floor(now / 1000) * 1000)
      try {
        const response = syntheticEmailVerification(
          { id: 'account' },
          'invite',
          invalid === 'expired' ? { exp: Math.floor(now / 1000) } : {},
        )
        const parts = response.data.session.access_token.split('.')
        if (invalid === 'missing-signature') parts[2] = ''
        if (invalid === 'unknown-algorithm')
          parts[0] = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')
        if (invalid === 'bad-encoding') parts[1] = 'unreadable'
        response.data.session.access_token = parts.join('.')
        verifyOtpMock.mockResolvedValueOnce(response)
        expect((await POST(request('invite').request)).status).toBe(400)
        expect(commitSession).not.toHaveBeenCalled()
      } finally {
        clock.mockRestore()
      }
    },
  )

  it('keeps the original link available when a secure provider is not configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://auth.example.invalid')
    const response = await POST(request('invite').request)
    expect(response.status).toBe(503)
    expect(verifyOtpMock).not.toHaveBeenCalled()
    expect(commitSession).not.toHaveBeenCalled()
  })

  it.each(['invite'] as const)('verifies %s only after same-origin POST', async (type) => {
    const input = request(type)
    const response = await POST(input.request)

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      redirectTo: input.next,
      invitation: expect.stringMatching(/^[a-f0-9]{64}$/),
    })
    expect(getClaims).not.toHaveBeenCalled()
    expect(commitSession).toHaveBeenCalledOnce()
    expect(verifyOtpMock).toHaveBeenCalledWith({ token_hash: 'secret-token-hash', type })
    expect(response.headers.get('set-cookie')).toContain('findmydoc_auth_token_hash=;')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })
  it('rejects legacy unbound recovery before consuming a token', async () => {
    const response = await POST(request('recovery').request)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ code: 'INVALID_OR_EXPIRED_LINK' })
    expect(verifyOtpMock).not.toHaveBeenCalled()
  })

  it('rejects cross-origin requests without calling Supabase', async () => {
    const response = await POST(request('invite', 'https://attacker.example').request)
    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({ code: 'REQUEST_REJECTED' })
    expect(verifyOtpMock).not.toHaveBeenCalled()
  })

  it('clears the pending callback after a definitive provider rejection', async () => {
    verifyOtpMock.mockResolvedValueOnce({
      error: { message: 'provider details', status: 400 },
    })
    const response = await POST(request('invite').request)
    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ code: 'INVALID_OR_EXPIRED_LINK' })
    expect(response.headers.get('set-cookie')).toContain('findmydoc_auth_token_hash=;')
  })

  it.each([
    {
      error: { message: 'rate limited', status: 429 },
      label: 'a rate limit response',
    },
    {
      error: { message: 'upstream unavailable', status: 503 },
      label: 'an upstream failure',
    },
    {
      error: { message: 'fetch failed' },
      label: 'an unclassified provider failure',
    },
  ])('retains the pending callback after $label', async ({ error }) => {
    verifyOtpMock.mockResolvedValueOnce({ error })
    const response = await POST(request('invite').request)

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      code: 'VERIFICATION_TEMPORARILY_UNAVAILABLE',
    })
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('retains the pending callback after a thrown transport failure', async () => {
    verifyOtpMock.mockRejectedValueOnce(new Error('connection closed'))
    const response = await POST(request('invite').request)

    expect(response.status).toBe(503)
    await expect(response.json()).resolves.toEqual({
      code: 'VERIFICATION_TEMPORARILY_UNAVAILABLE',
    })
    expect(response.headers.get('set-cookie')).toBeNull()
  })
})
