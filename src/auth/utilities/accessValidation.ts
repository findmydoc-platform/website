import type { AuthData, UserResult } from '@/auth/types/authTypes'
import { VALID_USER_TYPES } from '@/auth/config/authConfig'
import type { Payload, PayloadRequest } from 'payload'
import { createScopedLogger, getRequestLogContext, type ServerLogger } from '@/utilities/logging/shared'
import { readClinicPrincipalAccess } from '@/auth/utilities/clinicPrincipalAccess'

export async function validateClinicAccess(
  payload: Payload,
  authData: AuthData,
  userResult: UserResult,
  logger?: ServerLogger,
  req?: PayloadRequest,
): Promise<boolean> {
  const activeLogger = createScopedLogger((logger ?? payload.logger) as ServerLogger, {
    scope: 'auth.supabase',
    ...getRequestLogContext(),
  })

  if (authData.userType !== 'clinic') {
    return true
  }

  const userId = userResult.user.id

  try {
    const isApproved = Boolean(await readClinicPrincipalAccess(payload, userId, req))

    if (!isApproved) {
      activeLogger.warn(
        {
          event: 'auth.supabase.access.denied',
          reason: 'clinic_not_access_ready',
          userId: userResult.user.id,
        },
        'Clinic principal is not approved for authorized access',
      )
    }

    return isApproved
  } catch (error: unknown) {
    activeLogger.error(
      {
        err: error instanceof Error ? error : new Error(String(error)),
        event: 'auth.supabase.clinic_approval_check_failed',
        userId,
      },
      'Error checking clinic staff approval',
    )
    return false
  }
}

export function validateUserTypePermissions(authData: AuthData): boolean {
  if (!VALID_USER_TYPES.includes(authData.userType)) {
    return false
  }

  return true
}

export async function validateUserAccess(
  payload: Payload,
  authData: AuthData,
  userResult: UserResult,
  logger?: ServerLogger,
  req?: PayloadRequest,
): Promise<boolean> {
  if (!validateUserTypePermissions(authData)) {
    return false
  }

  if (!(await validateClinicAccess(payload, authData, userResult, logger, req))) {
    return false
  }

  return true
}
