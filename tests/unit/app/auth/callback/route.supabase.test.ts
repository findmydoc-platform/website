import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/auth/callback/route'
import { syntheticSessionClaims } from '../../../../fixtures/supabaseSession'

const cookieStore = vi.hoisted(() => ({ set: vi.fn(), getAll: vi.fn() }))
vi.mock('next/headers.js', () => ({ cookies: async () => cookieStore }))

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

describe('callback with the Supabase server client and offline Auth HTTP responses', () => {
  const storage = 'sb-example-auth-token'
  const subject = '10a9bc51-a1a9-49b7-b193-46c9fd320a90'
  const account = { id: subject, app_metadata: { provider: 'email', providers: ['email', 'google'] } }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'offline')
    cookieStore.getAll.mockReturnValue([
      { name: storage, value: 'previous-session' },
      { name: `${storage}-code-verifier`, value: JSON.stringify('offline-challenge') },
    ])
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it.each(['invite', 'oauth'])('exchanges the code and only publishes an eligible %s session', async (method) => {
    const claims = {
      ...syntheticSessionClaims(subject, method).data?.claims,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }
    const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode(claims), encode('offline')].join('.')
    const exchange = vi.fn()
    const userLookup = vi.fn()
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init)
      const url = new URL(request.url)
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
        exchange(await request.json())
        return Response.json({
          access_token: token,
          refresh_token: 'offline',
          expires_in: 3600,
          token_type: 'bearer',
          user: account,
        })
      }
      if (url.pathname === '/auth/v1/user') {
        userLookup(request.headers.get('authorization'))
        return Response.json(account)
      }
      return Response.json({}, { status: 400 })
    })
    const result = await GET(new NextRequest('http://localhost/auth/callback?code=offline&next=/auth/invite/complete'))
    expect(exchange).toHaveBeenCalledWith({ auth_code: 'offline', code_verifier: 'offline-challenge' })
    expect(userLookup).toHaveBeenCalledWith(`Bearer ${token}`)
    expect(result.headers.get('cache-control')).toBe('private, no-store')
    if (method === 'oauth') {
      expect(result.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
      expect(cookieStore.set).not.toHaveBeenCalled()
    } else {
      expect(result.headers.get('location')).toMatch(
        /^http:\/\/localhost\/auth\/invite\/complete#invitation=[a-f0-9]{64}$/,
      )
      expect(cookieStore.set).toHaveBeenCalledWith(storage, expect.stringMatching(/^base64-/), expect.any(Object))
    }
  })
})
