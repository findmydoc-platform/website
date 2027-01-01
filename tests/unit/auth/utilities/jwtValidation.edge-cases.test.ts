import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  extractSupabaseUserData,
  validateSupabaseBearerToken,
  validateSupabaseFreshFirstFactor,
} from '@/auth/utilities/jwtValidation'
import type { User } from '@supabase/supabase-js'
import {
  classifyEmailClaims,
  readSupabaseSessionUser,
  verifyEmailSession,
} from '@/auth/utilities/sessionAuthentication'

vi.mock('@/auth/utilities/supaBaseServer', () => ({
  createClient: vi.fn(),
}))

import { createClient } from '@/auth/utilities/supaBaseServer'

const makeSupabaseUser = (overrides: Partial<User> = {}): User => ({
  id: 'user-123',
  email: 'test@example.com',
  app_metadata: { user_type: 'clinic' },
  user_metadata: { first_name: 'John', last_name: 'Doe' },
  aud: 'authenticated',
  role: 'authenticated',
  created_at: '2023-01-01T00:00:00.000Z',
  updated_at: '2023-01-01T00:00:00.000Z',
  identities: [],
  is_anonymous: false,
  factors: [],
  phone: '',
  ...overrides,
})

const logger = {
  debug: vi.fn(),
  error: vi.fn(),
  fatal: vi.fn(),
  info: vi.fn(),
  level: 'info',
  trace: vi.fn(),
  warn: vi.fn(),
}

describe('jwtValidation edge cases', () => {
  const mockSupabaseClient = {
    auth: {
      getSession: vi.fn(),
      getClaims: vi.fn(),
      getUser: vi.fn(),
    },
  }
  const claims = {
    role: 'authenticated',
    aud: 'authenticated',
    sub: 'user-123',
    session_id: '13dabbd1-57d5-4e56-8298-9254fb93c77d',
    amr: [{ method: 'password', timestamp: 1_800_000_000 }],
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockSupabaseClient.auth.getSession.mockResolvedValue({
      data: { session: { access_token: 'cookie-token' } },
      error: null,
    })
    mockSupabaseClient.auth.getClaims.mockResolvedValue({ data: { claims }, error: null })
    vi.mocked(createClient).mockResolvedValue(mockSupabaseClient as unknown as Awaited<ReturnType<typeof createClient>>)
  })

  describe('sign-in evidence', () => {
    it('requires an explicit staff policy before returning a verified email session', async () => {
      const { auth } = mockSupabaseClient
      const user = makeSupabaseUser({ app_metadata: { user_type: 'platform' } })
      auth.getUser.mockResolvedValue({ data: { user }, error: null })
      expect(await readSupabaseSessionUser(auth)).toEqual({ user: null, error: null })
      expect(await readSupabaseSessionUser(auth, undefined, undefined, async () => true)).toEqual({
        user,
        error: null,
        sessionId: claims.session_id,
      })
    })

    it('never promotes a refreshed password session to staff access under conflicting release settings', async () => {
      try {
        vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
        vi.stubEnv('VERCEL_ENV', 'preview')
        const { auth } = mockSupabaseClient
        const user = makeSupabaseUser({ app_metadata: { user_type: 'platform', providers: ['google', 'email'] } })
        auth.getUser.mockResolvedValue({ data: { user }, error: null })
        auth.getClaims.mockResolvedValue({
          data: { claims: { ...claims, amr: [...claims.amr, { method: 'token_refresh', timestamp: 1800000001 }] } },
          error: null,
        })
        expect(await extractSupabaseUserData({ logger })).toBeNull()
        expect(await validateSupabaseBearerToken({ token: 'refreshed', logger })).toEqual({ status: 'invalid' })
      } finally {
        vi.unstubAllEnvs()
      }
    })

    it('never promotes an OAuth session to an email session and never accepts a mixed first factor', async () => {
      const { auth } = mockSupabaseClient
      const user = makeSupabaseUser({ id: claims.sub, app_metadata: { user_type: 'platform' } })
      auth.getUser.mockResolvedValue({ data: { user }, error: null })
      const approval = {
        staffId: 9,
        role: 'admin' as const,
        sessionId: claims.session_id,
        expiresAt: Date.now() + 10000,
      }
      const verify = vi.fn().mockResolvedValue(approval)
      for (const methods of [['oauth'], ['token_refresh', 'oauth', 'mfa/totp']]) {
        const evidence = { ...claims, amr: methods.map((method) => ({ method, timestamp: 1000 })) }
        auth.getClaims.mockResolvedValue({ data: { claims: evidence }, error: null })
        expect(classifyEmailClaims(evidence, claims.sub)).toEqual({ status: 'invalid' })
        expect(await verifyEmailSession(auth, 'token', claims.sub)).toEqual({ status: 'invalid' })
        expect((await readSupabaseSessionUser(auth, 'token')).user).toBeNull()
        expect(await readSupabaseSessionUser(auth, 'token', verify)).toMatchObject({
          user,
          workspace: approval,
          sessionId: claims.session_id,
        })
        expect(verify).toHaveBeenLastCalledWith(user, claims.session_id)
      }
      verify.mockClear()
      for (const methods of [['oauth', 'password'], ['token_refresh'], ['otp', 'oauth'], ['oauth', 'unknown']]) {
        auth.getClaims.mockResolvedValue({
          data: { claims: { ...claims, amr: methods.map((method) => ({ method, timestamp: 1000 })) } },
          error: null,
        })
        expect((await readSupabaseSessionUser(auth, 'token', verify)).user).toBeNull()
      }
      expect(verify).not.toHaveBeenCalled()
    })
    it('never sends an empty token to a provider that might read a different session', async () => {
      await expect(verifyEmailSession(mockSupabaseClient.auth, '', claims.sub)).resolves.toEqual({ status: 'invalid' })
      expect(mockSupabaseClient.auth.getClaims).not.toHaveBeenCalled()
    })
    it('reports an interrupted verification without passing the provider exception to the caller', async () => {
      mockSupabaseClient.auth.getClaims.mockRejectedValue(new Error('offline'))
      await expect(verifyEmailSession(mockSupabaseClient.auth, 'token', claims.sub)).resolves.toEqual({
        status: 'unavailable',
      })
    })

    it.each([
      { data: null, error: { status: 401 } },
      { data: { claims: { ...claims, sub: 'other' } }, error: null },
      { data: { claims: { ...claims, amr: [{ method: 'token_refresh', timestamp: 2 }] } }, error: null },
      { data: { claims: { ...claims, amr: [...claims.amr, { method: 'oauth', timestamp: 2 }] } }, error: null },
    ])('distinguishes rejected credentials from a retryable failure (%j)', async (result) => {
      mockSupabaseClient.auth.getClaims.mockResolvedValue(result)
      await expect(verifyEmailSession(mockSupabaseClient.auth, 'token', claims.sub)).resolves.toEqual({
        status: 'invalid',
      })
    })
  })

  describe('validateSupabaseBearerToken', () => {
    it('returns authenticated data for a valid explicit token', async () => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: makeSupabaseUser() },
        error: null,
      })

      await expect(validateSupabaseBearerToken({ token: 'valid-token', logger })).resolves.toEqual({
        status: 'authenticated',
        authData: {
          supabaseUserId: 'user-123',
          userEmail: 'test@example.com',
          userType: 'clinic',
          firstName: 'John',
          lastName: 'Doe',
        },
      })
      expect(mockSupabaseClient.auth.getUser).toHaveBeenCalledWith('valid-token')
    })

    it('classifies an invalid token separately from an upstream outage', async () => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: { message: 'Invalid JWT', name: 'AuthApiError', status: 401 },
      })

      await expect(validateSupabaseBearerToken({ token: 'invalid-token', logger })).resolves.toEqual({
        status: 'invalid',
      })
    })

    it.each([429, 500, 503])('classifies Supabase status %s as temporarily unavailable', async (status) => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: { message: 'Temporary error', name: 'AuthApiError', status },
      })

      await expect(validateSupabaseBearerToken({ token: 'valid-token', logger })).resolves.toEqual({
        status: 'unavailable',
      })
    })

    it('classifies network failures as temporarily unavailable', async () => {
      mockSupabaseClient.auth.getUser.mockRejectedValue(new TypeError('fetch failed'))

      await expect(validateSupabaseBearerToken({ token: 'valid-token', logger })).resolves.toEqual({
        status: 'unavailable',
      })
    })
  })

  describe('validateSupabaseFreshFirstFactor', () => {
    const verify = (overrides: Record<string, unknown> = {}) =>
      validateSupabaseFreshFirstFactor({
        token: 'explicit-token',
        expectedSubject: 'supabase-user-1',
        maxAgeSeconds: 300,
        nowSeconds: 10_000,
        logger,
        ...overrides,
      })

    it('accepts a verified token with a recent timestamped first factor', async () => {
      mockSupabaseClient.auth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: 'supabase-user-1',
            iat: 10_000,
            amr: [{ method: 'password', timestamp: 9_900 }],
          },
        },
        error: null,
      })

      await expect(verify()).resolves.toEqual({ status: 'authenticated' })
      expect(mockSupabaseClient.auth.getClaims).toHaveBeenCalledWith('explicit-token')
    })

    it('requires reauthentication for stale, refresh-only, or string-only AMR even when token iat is recent', async () => {
      mockSupabaseClient.auth.getClaims
        .mockResolvedValueOnce({
          data: {
            claims: {
              sub: 'supabase-user-1',
              iat: 10_000,
              amr: [{ method: 'password', timestamp: 9_000 }],
            },
          },
          error: null,
        })
        .mockResolvedValueOnce({
          data: {
            claims: {
              sub: 'supabase-user-1',
              iat: 10_000,
              amr: [{ method: 'token_refresh', timestamp: 9_990 }],
            },
          },
          error: null,
        })
        .mockResolvedValueOnce({
          data: { claims: { sub: 'supabase-user-1', iat: 10_000, amr: ['password'] } },
          error: null,
        })

      await expect(verify()).resolves.toEqual({ status: 'reauthentication-required' })
      await expect(verify()).resolves.toEqual({ status: 'reauthentication-required' })
      await expect(verify()).resolves.toEqual({ status: 'reauthentication-required' })
    })

    it('rejects verified claims for a different subject', async () => {
      mockSupabaseClient.auth.getClaims.mockResolvedValue({
        data: {
          claims: {
            sub: 'different-user',
            amr: [{ method: 'password', timestamp: 9_990 }],
          },
        },
        error: null,
      })

      await expect(verify()).resolves.toEqual({ status: 'invalid' })
    })

    it.each([
      [401, 'invalid'],
      [503, 'unavailable'],
    ] as const)('maps claims verification status %s to %s', async (status, expected) => {
      mockSupabaseClient.auth.getClaims.mockResolvedValue({
        data: null,
        error: { message: 'Claims verification failed', name: 'AuthApiError', status },
      })

      await expect(verify()).resolves.toEqual({ status: expected })
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('extractSupabaseUserData', () => {
    it.each(['platform', 'clinic', 'patient'])(
      'blocks OAuth for a %s cookie or Bearer token even after refresh',
      async (user_type) => {
        const user = makeSupabaseUser({
          app_metadata: { user_type, provider: 'email', providers: ['email', 'google'] },
        })
        mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user }, error: null })
        mockSupabaseClient.auth.getClaims.mockResolvedValue({
          data: {
            claims: {
              ...claims,
              amr: [
                { method: 'token_refresh', timestamp: 2 },
                { method: 'oauth', timestamp: 1 },
              ],
            },
          },
          error: null,
        })
        await expect(extractSupabaseUserData({ logger })).resolves.toBeNull()
        const headers = new Headers({ Authorization: 'Bearer refreshed-token' })
        await expect(extractSupabaseUserData({ headers, logger })).resolves.toBeNull()
        expect(mockSupabaseClient.auth.getClaims).toHaveBeenLastCalledWith('refreshed-token')
      },
    )

    it.each([
      { session_id: undefined },
      { session_id: 'not-a-session' },
      { sub: 'another-subject' },
      { role: 'anon' },
      { amr: undefined },
      { amr: [] },
      { amr: [{ method: 'token_refresh', timestamp: 1 }] },
      {
        amr: [
          { method: 'password', timestamp: 1 },
          { method: 'oauth', timestamp: 2 },
        ],
      },
      { amr: [{ method: 'password', timestamp: 1 }, null] },
      { amr: [{ method: 'unknown', timestamp: 1 }] },
    ])('denies a staff session with missing or ambiguous evidence %#', async (change) => {
      const user = makeSupabaseUser({ app_metadata: { user_type: 'platform' } })
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user }, error: null })
      mockSupabaseClient.auth.getClaims.mockResolvedValue({ data: { claims: { ...claims, ...change } }, error: null })
      await expect(extractSupabaseUserData({ logger })).resolves.toBeNull()
    })

    it('uses the supplied bearer credential even with multiple spaces between scheme and token', async () => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: makeSupabaseUser() }, error: null })
      const headers = new Headers({ Authorization: 'Bearer    supplied-token' })
      expect(await extractSupabaseUserData({ headers, logger })).toMatchObject({ supabaseUserId: claims.sub })
      expect(mockSupabaseClient.auth.getSession).not.toHaveBeenCalled()
      expect(mockSupabaseClient.auth.getUser).toHaveBeenCalledWith('supplied-token')
    })
    it.each(['Bearer invalid extra', 'bEaReR'])('does not use a valid cookie for malformed %s', async (value) => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: makeSupabaseUser() }, error: null })
      const headers = new Headers({ Authorization: value })
      await expect(extractSupabaseUserData({ headers, logger })).resolves.toBeNull()
      expect(mockSupabaseClient.auth.getSession).not.toHaveBeenCalled()
    })

    it('accepts a refreshed password session with a second factor and an unrelated authorization scheme', async () => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: makeSupabaseUser() }, error: null })
      mockSupabaseClient.auth.getClaims.mockResolvedValue({
        data: {
          claims: {
            ...claims,
            amr: [
              { method: 'token_refresh', timestamp: 3 },
              { method: 'totp', timestamp: 2 },
              { method: 'password', timestamp: 1 },
            ],
          },
        },
        error: null,
      })
      const headers = new Headers({ Authorization: 'Other bearer' })
      await expect(extractSupabaseUserData({ headers, logger })).resolves.toMatchObject({ supabaseUserId: 'user-123' })
    })

    it.each([
      { data: null, error: null },
      { data: null, error: { status: 401 } },
    ])('distinguishes a rejected proof from an outage', async (result) => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: makeSupabaseUser() }, error: null })
      mockSupabaseClient.auth.getClaims.mockResolvedValue(result)
      await expect(validateSupabaseBearerToken({ token: 'bearer-token', logger })).resolves.toEqual({
        status: 'invalid',
      })
    })

    it('returns a temporary failure when the auth server throws during proof verification', async () => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: makeSupabaseUser() }, error: null })
      mockSupabaseClient.auth.getClaims.mockRejectedValue(new Error('offline'))
      await expect(validateSupabaseBearerToken({ token: 'bearer-token', logger })).resolves.toEqual({
        status: 'unavailable',
      })
    })

    it('reports an unavailable verification provider without falling back to cookies', async () => {
      mockSupabaseClient.auth.getUser.mockResolvedValue({ data: { user: makeSupabaseUser() }, error: null })
      mockSupabaseClient.auth.getClaims.mockResolvedValue({ data: null, error: { status: 503 } })
      await expect(validateSupabaseBearerToken({ token: 'bearer-token', logger })).resolves.toEqual({
        status: 'unavailable',
      })
      expect(mockSupabaseClient.auth.getSession).not.toHaveBeenCalled()
    })

    it('should handle token-based authentication', async () => {
      const headers = new Headers([['authorization', 'Bearer test-token']])

      const mockUser = makeSupabaseUser()

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: mockUser },
        error: null,
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toEqual({
        supabaseUserId: 'user-123',
        userEmail: 'test@example.com',
        userType: 'clinic',
        firstName: 'John',
        lastName: 'Doe',
      })
      expect(mockSupabaseClient.auth.getUser).toHaveBeenCalledWith('test-token')
    })

    it('should fall back to session-based authentication when no token', async () => {
      const headers = new Headers()

      const mockUser = makeSupabaseUser({ app_metadata: { user_type: 'patient' }, user_metadata: {} })

      mockSupabaseClient.auth.getUser.mockResolvedValueOnce({
        data: { user: mockUser },
        error: null,
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toEqual({
        supabaseUserId: 'user-123',
        userEmail: 'test@example.com',
        userType: 'patient',
        firstName: '',
        lastName: '',
      })
      expect(mockSupabaseClient.auth.getUser).toHaveBeenCalledWith('cookie-token')
      expect(mockSupabaseClient.auth.getClaims).toHaveBeenCalledWith('cookie-token')
    })

    it('should return null when token validation fails', async () => {
      const headers = new Headers([['authorization', 'Bearer invalid-token']])

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: { message: 'Invalid token' },
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
    })

    it('should return null when session user is null', async () => {
      const headers = new Headers()

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: null,
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
    })

    it('should log missing session errors as debug instead of warn', async () => {
      const headers = new Headers()

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: {
          message: 'Auth session missing!',
          name: 'AuthSessionMissingError',
          status: 400,
        },
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
      expect(logger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'auth.supabase.session.invalid',
          err: expect.objectContaining({
            message: 'Auth session missing!',
            name: 'AuthSessionMissingError',
          }),
        }),
        'No active Supabase session found',
      )
      expect(logger.warn).not.toHaveBeenCalled()
    })

    it('should log refresh-token-not-found errors as debug instead of warn', async () => {
      const headers = new Headers()

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: {
          code: 'refresh_token_not_found',
          message: 'Invalid Refresh Token: Refresh Token Not Found',
          name: 'AuthApiError',
          status: 400,
        },
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
      expect(logger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'auth.supabase.session.invalid',
          err: expect.objectContaining({
            code: 'refresh_token_not_found',
            name: 'AuthApiError',
          }),
        }),
        'No active Supabase session found',
      )
      expect(logger.warn).not.toHaveBeenCalled()
    })

    it('should log thrown refresh-token-not-found errors as debug instead of error', async () => {
      const headers = new Headers()
      const error = Object.assign(new Error('Invalid Refresh Token: Refresh Token Not Found'), {
        code: 'refresh_token_not_found',
        name: 'AuthApiError',
        status: 400,
      })

      mockSupabaseClient.auth.getUser.mockRejectedValue(error)

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
      expect(logger.debug).toHaveBeenCalledWith(
        expect.objectContaining({
          event: 'auth.supabase.session.invalid',
          err: expect.objectContaining({
            message: 'Invalid Refresh Token: Refresh Token Not Found',
            name: 'AuthApiError',
          }),
        }),
        'No active Supabase session found',
      )
      expect(logger.error).not.toHaveBeenCalled()
    })

    it('should return null when user validation fails', async () => {
      const headers = new Headers([['authorization', 'Bearer valid-token']])

      const invalidUser = makeSupabaseUser({ app_metadata: { user_type: 'invalid' }, user_metadata: {} })

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: invalidUser },
        error: null,
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
    })

    it('should handle missing user metadata gracefully', async () => {
      const headers = new Headers([['authorization', 'Bearer valid-token']])

      const userWithoutMetadata = makeSupabaseUser({
        app_metadata: { user_type: 'platform' },
        user_metadata: {},
      })

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: userWithoutMetadata },
        error: null,
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toEqual({
        supabaseUserId: 'user-123',
        userEmail: 'test@example.com',
        userType: 'platform',
        firstName: '',
        lastName: '',
      })
    })

    it('should handle exceptions gracefully', async () => {
      const headers = new Headers([['authorization', 'Bearer valid-token']])

      mockSupabaseClient.auth.getUser.mockRejectedValue(new Error('Network error'))

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toBeNull()
    })

    it('should accept undefined req and still use session-based authentication', async () => {
      const mockUser = makeSupabaseUser({ app_metadata: { user_type: 'platform' }, user_metadata: {} })

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: mockUser },
        error: null,
      })

      const result = await extractSupabaseUserData({ logger })

      expect(mockSupabaseClient.auth.getUser).toHaveBeenCalledWith('cookie-token')
      expect(result).toEqual({
        supabaseUserId: 'user-123',
        userEmail: 'test@example.com',
        userType: 'platform',
        firstName: '',
        lastName: '',
      })
    })

    it('should trim email and names properly', async () => {
      const headers = new Headers([['authorization', 'Bearer valid-token']])

      const userWithSpaces = makeSupabaseUser({
        email: '  test@example.com  ',
        app_metadata: { user_type: 'clinic' },
        user_metadata: {
          first_name: '  John  ',
          last_name: '  Doe  ',
        },
      })

      mockSupabaseClient.auth.getUser.mockResolvedValue({
        data: { user: userWithSpaces },
        error: null,
      })

      const result = await extractSupabaseUserData({ headers, logger })

      expect(result).toEqual({
        supabaseUserId: 'user-123',
        userEmail: 'test@example.com',
        userType: 'clinic',
        firstName: 'John',
        lastName: 'Doe',
      })
    })
  })
})
