import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from '@/app/auth/callback/route'
import { POST as confirmInvitation } from '@/app/api/auth/callback/route'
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

  const scenarios = [
    { method: 'invite', userType: 'patient', blocked: false },
    { method: 'oauth', userType: 'platform', blocked: true },
    { method: 'invite', userType: 'platform', blocked: true },
  ]
  it.each(scenarios)(
    'publishes only eligible $method invitations for $userType after staff password closure',
    async ({ method, userType, blocked }) => {
      vi.stubEnv('RELEASE_VERSION', 'v1.0.0')
      const revoke = method === 'invite' && blocked
      const requests: Request[] = []
      vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init)
        requests.push(request)
        if (requests.length > 1) return new Response(null, { status: 204 })
        const claims = {
          ...syntheticSessionClaims(subject, method).data?.claims,
          iss: 'https://example.supabase.co/auth/v1',
          exp: Math.floor(Date.now() / 1000) + 3600,
        }
        return Response.json({
          access_token: [encode({ alg: 'ES256', typ: 'JWT' }), encode(claims), encode('offline')].join('.'),
          refresh_token: 'offline',
          expires_in: 3600,
          token_type: 'bearer',
          user: { ...account, app_metadata: { ...account.app_metadata, user_type: userType } },
        })
      })
      const staged = await GET(
        new NextRequest('http://localhost/auth/callback?token_hash=offline&type=invite&next=/auth/invite/complete'),
      )
      const cookie = staged.cookies.get('findmydoc_auth_token_hash')!
      const invitation = new URL(staged.headers.get('location')!)
      const flowId = new URLSearchParams(invitation.hash.slice(1)).get('flow')
      const result = await confirmInvitation(
        new NextRequest('http://localhost/api/auth/callback', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost',
            cookie: `${cookie.name}=${cookie.value}`,
          },
          body: JSON.stringify({ flowId }),
        }),
      )
      expect(requests).toHaveLength(revoke ? 2 : 1)
      if (revoke) expect(requests[1]!.url).toBe('https://example.supabase.co/auth/v1/logout?scope=local')
      expect(requests[0]!.url).toBe('https://example.supabase.co/auth/v1/verify')
      expect(requests[0]!.method).toBe('POST')
      expect(requests[0]!.redirect).toBe('error')
      expect(requests[0]!.cache).toBe('no-store')
      expect(await requests[0]!.json()).toMatchObject({ token_hash: 'offline', type: 'invite' })
      expect(result.headers.get('cache-control')).toBe('private, no-store')
      if (blocked) {
        expect(result.status).toBe(400)
        expect(cookieStore.set).not.toHaveBeenCalled()
      } else {
        expect(result.status).toBe(200)
        expect(await result.json()).toStrictEqual({
          redirectTo: '/auth/invite/complete',
          invitation: expect.stringMatching(/^[a-f0-9]{64}$/),
        })
        expect(cookieStore.set).toHaveBeenCalledWith(storage, expect.stringMatching(/^base64-/), expect.any(Object))
      }
    },
  )

  it.each(scenarios)(
    'publishes only eligible $method codes for $userType after staff password closure',
    async ({ method, userType, blocked }) => {
      vi.stubEnv('RELEASE_VERSION', 'v1.0.0')
      const revocations: string[] = []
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
            user: { ...account, app_metadata: { ...account.app_metadata, user_type: userType } },
          })
        }
        if (url.pathname === '/auth/v1/logout') {
          revocations.push(url.searchParams.get('scope')!)
          return new Response(null, { status: 204 })
        }
        if (url.pathname === '/auth/v1/user') {
          userLookup(request.headers.get('authorization'))
          return Response.json({ ...account, app_metadata: { ...account.app_metadata, user_type: userType } })
        }
        return Response.json({}, { status: 400 })
      })
      const result = await GET(
        new NextRequest('http://localhost/auth/callback?code=offline&next=/auth/invite/complete'),
      )
      expect(revocations).toEqual(method === 'invite' && blocked ? ['local'] : [])
      expect(exchange).toHaveBeenCalledWith({ auth_code: 'offline', code_verifier: 'offline-challenge' })
      expect(userLookup).toHaveBeenCalledWith(`Bearer ${token}`)
      expect(result.headers.get('cache-control')).toBe('private, no-store')
      if (blocked) {
        expect(result.headers.get('location')).toBe('http://localhost/admin/login?message=auth_callback_failed')
        expect(cookieStore.set).not.toHaveBeenCalled()
      } else {
        expect(result.headers.get('location')).toMatch(
          /^http:\/\/localhost\/auth\/invite\/complete#invitation=[a-f0-9]{64}$/,
        )
        expect(cookieStore.set).toHaveBeenCalledWith(storage, expect.stringMatching(/^base64-/), expect.any(Object))
      }
    },
  )
})
