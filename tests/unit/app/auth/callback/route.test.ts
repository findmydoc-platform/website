import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { syntheticSessionClaims } from '../../../../fixtures/supabaseSession'

const { exchangeCodeForSessionMock, getClaims, commitSession } = vi.hoisted(() => ({
  exchangeCodeForSessionMock: vi.fn(),
  getClaims: vi.fn(),
  commitSession: vi.fn(),
}))

vi.mock('@/auth/utilities/supaBaseServer', () => ({
  createCodeExchangeClient: async () => ({
    auth: { exchangeCodeForSession: exchangeCodeForSessionMock, getClaims },
    commitSession,
  }),
}))

import { GET } from '@/app/auth/callback/route'

describe('GET /auth/callback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    exchangeCodeForSessionMock.mockResolvedValue({
      data: { session: { access_token: 'exchanged', user: { id: 'account' } } },
      error: null,
    })
    getClaims.mockResolvedValue(syntheticSessionClaims('account', 'invite'))
  })

  it.each(['/admin', '/auth/invite/complete', '/auth/password/reset/complete'])(
    'does not install an OAuth session through the generic callback targeting %s',
    async (next) => {
      getClaims.mockResolvedValueOnce(syntheticSessionClaims('account', 'oauth'))
      const request = new NextRequest(`http://localhost/auth/callback?code=secret-code&next=${next}`)
      const response = await GET(request)
      expect(response.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
      expect(response.headers.get('set-cookie')).toBeNull()
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(commitSession).not.toHaveBeenCalled()
    },
  )

  it.each([undefined, { session: null }, { session: { access_token: 'unbound', user: {} } }])(
    'does not accept an exchange that lacks a bound user (%j)',
    async (data) => {
      exchangeCodeForSessionMock.mockResolvedValueOnce({ data, error: null })
      const response = await GET(new NextRequest('http://localhost/auth/callback?code=private-code&next=/admin'))
      expect(response.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
      expect(getClaims).not.toHaveBeenCalled()
      expect(commitSession).not.toHaveBeenCalled()
    },
  )

  it('does not install a session if the provider cannot verify the exchanged token', async () => {
    getClaims.mockRejectedValueOnce(new Error('private-provider-detail'))
    const response = await GET(new NextRequest('http://localhost/auth/callback?code=private-code&next=/admin'))
    expect(response.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
    expect(commitSession).not.toHaveBeenCalled()
  })

  it.each(['code=one&code=two', 'code=one&type=invite', 'code=one&token_hash=hash', 'code=', 'code=one&error=denied'])(
    'rejects an ambiguous or incomplete code callback before exchange (%s)',
    async (query) => {
      const response = await GET(new NextRequest(`http://localhost/auth/callback?${query}&next=/admin`))
      expect(response.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(exchangeCodeForSessionMock).not.toHaveBeenCalled()
      expect(commitSession).not.toHaveBeenCalled()
    },
  )

  it('does not expose an exchange failure to the browser or install cookies', async () => {
    exchangeCodeForSessionMock.mockRejectedValueOnce(new Error('private-provider-detail'))
    const response = await GET(new NextRequest('http://localhost/auth/callback?code=private-code&next=/admin'))
    expect(response.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
    expect(commitSession).not.toHaveBeenCalled()
  })

  it('falls back to internal reset path for protocol-relative next path', async () => {
    const request = new NextRequest('http://localhost/auth/callback?next=//evil.example')

    const response = await GET(request)

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/auth/password/reset/complete')
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled()
  })

  it('falls back to internal reset path for absolute external next path', async () => {
    const request = new NextRequest('http://localhost/auth/callback?next=https://evil.example/path')

    const response = await GET(request)

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/auth/password/reset/complete')
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled()
  })

  it('redirects with a generic error when Supabase code exchange fails', async () => {
    exchangeCodeForSessionMock.mockResolvedValueOnce({ error: { message: 'provider leaked details' } })

    const request = new NextRequest('http://localhost/auth/callback?code=bad-code')

    const response = await GET(request)

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(
      'http://localhost/auth/password/reset/complete?error=auth_callback_failed',
    )
  })

  it.each([['invite', '/auth/invite/complete']] as const)(
    'stages %s TokenHash confirmation with an action id without consuming the token',
    async (type, next) => {
      const request = new NextRequest(
        `http://localhost/auth/callback?authActionId=45&token_hash=secret-token&type=${type}&next=${next}`,
      )

      const response = await GET(request)

      expect(response.status).toBe(303)
      const location = new URL(response.headers.get('location')!)
      const pending = JSON.parse(
        Buffer.from(response.cookies.get('findmydoc_auth_token_hash')!.value, 'base64url').toString(),
      )
      expect(location.pathname + location.search).toBe(`/auth/confirm?type=${type}`)
      expect(pending.flowId).toMatch(/^[a-f0-9-]{36}$/)
      expect(location.hash).toBe(`#flow=${pending.flowId}`)
      expect(response.headers.get('location')).not.toContain('secret-token')
      expect(response.headers.get('set-cookie')).toContain('findmydoc_auth_token_hash=')
      expect(response.headers.get('set-cookie')).toContain('HttpOnly')
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(exchangeCodeForSessionMock).not.toHaveBeenCalled()
    },
  )

  it('preserves code exchange and its internal destination when an action id is present', async () => {
    const response = await GET(
      new NextRequest('http://localhost/auth/callback?authActionId=45&code=auth-code&next=/auth/invite/complete'),
    )

    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toMatch(
      /^http:\/\/localhost\/auth\/invite\/complete#invitation=[a-f0-9]{64}$/,
    )
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith('auth-code')
    expect(getClaims).toHaveBeenCalledWith('exchanged')
    expect(commitSession).toHaveBeenCalledOnce()
  })

  it('commits verified non-invitation code sessions without attaching an invitation', async () => {
    const response = await GET(new NextRequest('http://localhost/auth/callback?code=auth-code&next=/admin'))
    expect(response.headers.get('location')).toBe('http://localhost/admin')
    expect(commitSession).toHaveBeenCalledOnce()
  })

  it.each(['type=invite', 'token_hash=other', 'next=/auth/invite/complete'])(
    'rejects invitations with repeated parameters (%s)',
    async (extra) => {
      const response = await GET(
        new NextRequest(
          'http://localhost/auth/callback?type=invite&token_hash=first&next=/auth/invite/complete&' + extra,
        ),
      )
      expect(response.headers.get('location')).toBe('http://localhost/auth/password/reset?reason=expired')
      expect(response.headers.has('set-cookie')).toBe(false)
    },
  )

  it('rejects mismatched TokenHash flow destinations before verification', async () => {
    const request = new NextRequest(
      'http://localhost/auth/callback?token_hash=secret-token&type=invite&next=/auth/password/reset/complete',
    )

    const response = await GET(request)

    expect(response.headers.get('location')).toBe('http://localhost/auth/password/reset?reason=expired')
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled()
  })
})
