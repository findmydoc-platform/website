import { createClient } from '@/auth/utilities/supaBaseServer'
import type { Payload } from 'payload'
import { workspaceApproval } from '@/auth/workspace/access'
import { staffPasswordAllowed } from '@/auth/workspace/staffPolicy'
import type { AuthData } from '@/auth/types/authTypes'
import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { readSupabaseSessionUser } from '@/auth/utilities/sessionAuthentication'
import {
  readBearerCredential,
  isTemporarySupabaseAuthError,
  type SupabaseAuthErrorLike,
  validateSupabaseUser,
} from '@/auth/utilities/supabaseAuthPolicy'
import { getSupabaseLogger } from './supabaseLogger'
import type { User } from '@supabase/supabase-js'
import { hashLogValue, toLoggedError, type ServerLogger } from '@/utilities/logging/shared'

export { extractTokenFromHeader } from '@/auth/utilities/supabaseAuthPolicy'

export type SupabaseBearerValidationResult =
  { status: 'authenticated'; authData: AuthData } | { status: 'invalid' } | { status: 'unavailable' }

export type SupabaseFreshAuthenticationResult =
  | { status: 'authenticated' }
  | { status: 'reauthentication-required' }
  | { status: 'invalid' }
  | { status: 'unavailable' }

const FIRST_FACTOR_AMR_METHODS = new Set(['email/signup', 'magiclink', 'oauth', 'otp', 'password', 'sso/saml'])

const FRESH_AUTH_CLOCK_SKEW_SECONDS = 30

const isExpectedMissingSessionError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false

  const authError = error as SupabaseAuthErrorLike
  const normalizedMessage = authError.message?.toLowerCase() ?? ''

  return (
    authError.name === 'AuthSessionMissingError' ||
    authError.code === 'refresh_token_not_found' ||
    normalizedMessage.includes('auth session missing') ||
    normalizedMessage.includes('refresh token not found')
  )
}

export function transformSupabaseUser(user: User): AuthData {
  return {
    supabaseUserId: user.id,
    userEmail: normalizeEmail(user.email),
    userType: user.app_metadata.user_type as 'clinic' | 'platform' | 'patient',
    firstName: user.user_metadata?.first_name?.trim() || '',
    lastName: user.user_metadata?.last_name?.trim() || '',
  }
}

export async function validateSupabaseBearerToken({
  token,
  headers,
  logger,
  payload,
}: {
  token: string
  headers?: Headers
  logger?: ServerLogger
  payload?: Payload
}): Promise<SupabaseBearerValidationResult> {
  const activeLogger = await getSupabaseLogger({ headers, logger })

  try {
    const supabaseClient = await createClient()
    const { user, error, workspace } = await readSupabaseSessionUser(
      supabaseClient.auth,
      token,
      workspaceApproval(payload, headers),
      () => staffPasswordAllowed(payload, headers),
    )

    if (error) {
      const unavailable = isTemporarySupabaseAuthError(error)
      activeLogger[unavailable ? 'error' : 'warn'](
        {
          event: unavailable ? 'auth.supabase.token.unavailable' : 'auth.supabase.token.invalid',
          err: error,
        },
        unavailable ? 'Supabase bearer validation is temporarily unavailable' : 'Supabase bearer token is invalid',
      )
      return { status: unavailable ? 'unavailable' : 'invalid' }
    }

    if (!user || !validateSupabaseUser(user)) {
      activeLogger.warn(
        {
          event: 'auth.supabase.user.invalid',
          supabaseUserIdHash: user?.id ? hashLogValue(user.id) : undefined,
          userEmailHash: user?.email ? hashLogValue(user.email) : undefined,
        },
        'Supabase user payload is missing required fields',
      )
      return { status: 'invalid' }
    }

    return { status: 'authenticated', authData: { ...transformSupabaseUser(user), ...(workspace && { workspace }) } }
  } catch (error: unknown) {
    activeLogger.error(
      {
        err: toLoggedError(error),
        event: 'auth.supabase.token.unavailable',
      },
      'Supabase bearer validation is temporarily unavailable',
    )
    return { status: 'unavailable' }
  }
}

export async function validateSupabaseFreshFirstFactor({
  token,
  expectedSubject,
  maxAgeSeconds,
  headers,
  logger,
  nowSeconds = Math.floor(Date.now() / 1_000),
}: {
  token: string
  expectedSubject: string
  maxAgeSeconds: number
  headers?: Headers
  logger?: ServerLogger
  nowSeconds?: number
}): Promise<SupabaseFreshAuthenticationResult> {
  const activeLogger = await getSupabaseLogger({ headers, logger })

  try {
    const supabaseClient = await createClient()
    const { data, error } = await supabaseClient.auth.getClaims(token)

    if (error) {
      const unavailable = isTemporarySupabaseAuthError(error)
      activeLogger[unavailable ? 'error' : 'warn'](
        {
          event: unavailable ? 'auth.supabase.claims.unavailable' : 'auth.supabase.claims.invalid',
          err: error,
        },
        unavailable ? 'Supabase bearer claims are temporarily unavailable' : 'Supabase bearer claims are invalid',
      )
      return { status: unavailable ? 'unavailable' : 'invalid' }
    }

    if (!data?.claims || data.claims.sub !== expectedSubject) {
      activeLogger.warn(
        {
          event: 'auth.supabase.claims.subject_mismatch',
          expectedSubjectHash: hashLogValue(expectedSubject),
          subjectHash: data?.claims.sub ? hashLogValue(data.claims.sub) : undefined,
        },
        'Supabase bearer claims do not match the current principal',
      )
      return { status: 'invalid' }
    }

    const recentFirstFactor = Array.isArray(data.claims.amr)
      ? data.claims.amr.some((entry) => {
          if (!entry || typeof entry !== 'object') return false
          const method = 'method' in entry && typeof entry.method === 'string' ? entry.method : ''
          const timestamp = 'timestamp' in entry && typeof entry.timestamp === 'number' ? entry.timestamp : NaN
          if (!FIRST_FACTOR_AMR_METHODS.has(method) || !Number.isSafeInteger(timestamp) || timestamp <= 0) return false
          const ageSeconds = nowSeconds - timestamp
          return ageSeconds >= -FRESH_AUTH_CLOCK_SKEW_SECONDS && ageSeconds <= maxAgeSeconds
        })
      : false

    return { status: recentFirstFactor ? 'authenticated' : 'reauthentication-required' }
  } catch (error: unknown) {
    activeLogger.error(
      {
        err: toLoggedError(error),
        event: 'auth.supabase.claims.unavailable',
      },
      'Supabase bearer claims are temporarily unavailable',
    )
    return { status: 'unavailable' }
  }
}

export async function extractSupabaseUserData({
  headers,
  logger,
  payload,
}: {
  headers?: Headers
  logger?: ServerLogger
  payload?: Payload
} = {}): Promise<AuthData | null> {
  const { status, token } = readBearerCredential(headers)
  if (status === 'invalid') return null
  const activeLogger = await getSupabaseLogger({ headers, logger })

  try {
    let user: User | null
    let workspace: AuthData['workspace']

    if (token) {
      const result = await validateSupabaseBearerToken({ token, headers, logger: activeLogger, payload })
      return result.status === 'authenticated' ? result.authData : null
    } else {
      const supabaseClient = await createClient()
      const {
        user: sessionUser,
        error,
        workspace: grant,
      } = await readSupabaseSessionUser(supabaseClient.auth, undefined, workspaceApproval(payload, headers), () =>
        staffPasswordAllowed(payload, headers),
      )
      workspace = grant

      if (error) {
        const logPayload = {
          event: 'auth.supabase.session.invalid',
          err: error,
        }

        if (isExpectedMissingSessionError(error)) {
          activeLogger.debug(logPayload, 'No active Supabase session found')
        } else {
          activeLogger.warn(logPayload, 'Supabase session validation failed')
        }
      }

      if (!sessionUser) {
        activeLogger.debug(
          {
            event: 'auth.supabase.session.missing',
          },
          'No Supabase session user found',
        )
        return null
      }
      user = sessionUser
    }

    if (!user || !validateSupabaseUser(user)) {
      activeLogger.warn(
        {
          event: 'auth.supabase.user.invalid',
          supabaseUserIdHash: user?.id ? hashLogValue(user.id) : undefined,
          userEmailHash: user?.email ? hashLogValue(user.email) : undefined,
        },
        'Supabase user payload is missing required fields',
      )
      return null
    }

    return { ...transformSupabaseUser(user), ...(workspace && { workspace }) }
  } catch (error: unknown) {
    if (isExpectedMissingSessionError(error)) {
      activeLogger.debug(
        {
          err: toLoggedError(error),
          event: 'auth.supabase.session.invalid',
        },
        'No active Supabase session found',
      )
      return null
    }

    activeLogger.error(
      {
        err: toLoggedError(error),
        event: 'auth.supabase.extract.failed',
      },
      'Failed to extract Supabase user data',
    )
    return null
  }
}
