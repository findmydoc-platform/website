import type { User } from '@supabase/supabase-js'

import { VALID_USER_TYPES } from '@/auth/config/authConfig'

type UserTypeCarrier = Pick<User, 'app_metadata'> | null

export const isPlatformUser = (user: UserTypeCarrier): boolean => {
  const userType = user?.app_metadata?.user_type
  return typeof userType === 'string' && userType.trim().toLowerCase() === 'platform'
}

export type SupabaseAuthErrorLike = {
  code?: string
  message?: string
  name?: string
  status?: number
}

export const isTemporarySupabaseAuthError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false

  const authError = error as SupabaseAuthErrorLike
  const normalizedMessage = authError.message?.toLowerCase() ?? ''

  return (
    authError.name === 'AuthRetryableFetchError' ||
    authError.status === 0 ||
    authError.status === 429 ||
    (typeof authError.status === 'number' && authError.status >= 500) ||
    normalizedMessage.includes('fetch failed') ||
    normalizedMessage.includes('network error') ||
    normalizedMessage.includes('timed out')
  )
}

export function readBearerCredential(headers?: Headers) {
  const [scheme, token, ...extra] = headers?.get('authorization')?.split(/\s+/) ?? []
  if (scheme?.toLowerCase() !== 'bearer') return { status: 'absent' } as const
  if (!token || extra.length > 0) return { status: 'invalid' } as const
  return { status: 'present', token } as const
}

export function extractTokenFromHeader(headers?: Headers): string | undefined {
  return readBearerCredential(headers).token
}

export function validateSupabaseUser(user: User | null): boolean {
  if (!user?.id || !user?.email) return false

  const userType = user.app_metadata?.user_type
  return typeof userType === 'string' && VALID_USER_TYPES.some((validUserType) => validUserType === userType)
}

export function isSupabasePasswordRejection(
  error?: SupabaseAuthErrorLike | null,
): error is { status: 422; code: 'weak_password' | 'same_password' } {
  return error?.status === 422 && (error.code === 'weak_password' || error.code === 'same_password')
}
