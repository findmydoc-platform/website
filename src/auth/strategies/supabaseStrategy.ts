import { createLocalReq, type AuthStrategy, type AuthStrategyResult, type Payload, type PayloadRequest } from 'payload'

import type { AuthData, UserResult } from '@/auth/types/authTypes'
import { getUserConfig } from '@/auth/config/authConfig'
import {
  AUTH_FLOW_ERROR_CODES,
  AuthFlowError,
  isAuthFlowError,
  isConflictErrorMessage,
  isInvalidEmailErrorMessage,
  toErrorMessage,
} from '@/auth/errors/authFlowError'
import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { isFindmydocPlatformEmail } from '@/auth/utilities/platformStaffEmailPolicy'
import { findUserBySupabaseId } from '@/auth/utilities/userLookup'
import { extractSupabaseUserData } from '@/auth/utilities/jwtValidation'
import { bindWorkspacePrincipal } from '@/auth/workspace/access'
import { validateUserAccess } from '@/auth/utilities/accessValidation'
import { recordPlatformPrincipalLookupFailure } from '@/features/databaseAvailability'
import { identifyPostHogActor, resolvePostHogActor } from '@/posthog/api'
import { ensurePatientOnAuth } from '@/hooks/ensurePatientOnAuth'
import { createScopedLogger, getRequestLogContext, hashLogValue, type ServerLogger } from '@/utilities/logging/shared'

async function createOrFindUser(
  payload: Payload,
  authData: AuthData,
  req: PayloadRequest | undefined,
  logger: ServerLogger,
): Promise<UserResult> {
  const config = getUserConfig(authData.userType)
  const { collection } = config

  if (authData.userType === 'patient') {
    const patient = await ensurePatientOnAuth({ payload, authData, logger, req })
    if (!patient) {
      throw new AuthFlowError({
        code: AUTH_FLOW_ERROR_CODES.PATIENT_PROVISION_FAILED,
        message: 'Failed to ensure patient record during authentication',
        retryable: true,
      })
    }
    return { user: patient, collection }
  }

  const existingUser = await findUserBySupabaseId(payload, authData, req, logger).catch((error: unknown) => {
    if (authData.userType === 'platform' && req) {
      recordPlatformPrincipalLookupFailure(req, isAuthFlowError(error) ? error.causeError : error)
    }
    throw error
  })

  if (existingUser) {
    return { user: existingUser, collection }
  }

  logger.warn(
    {
      event: 'auth.supabase.staff_principal.not_provisioned',
      supabaseUserIdHash: hashLogValue(authData.supabaseUserId),
      userEmailHash: hashLogValue(normalizeEmail(authData.userEmail)),
      userType: authData.userType,
    },
    'Staff Supabase user is not provisioned in Payload',
  )
  throw new AuthFlowError({
    code: AUTH_FLOW_ERROR_CODES.PLATFORM_USER_NOT_PROVISIONED,
    message: 'Staff user is not provisioned in Payload',
  })
}

const toAuthFlowError = (
  error: unknown,
  defaultCode: (typeof AUTH_FLOW_ERROR_CODES)[keyof typeof AUTH_FLOW_ERROR_CODES],
): AuthFlowError => {
  if (isAuthFlowError(error)) {
    return error
  }

  const message = toErrorMessage(error)

  if (isInvalidEmailErrorMessage(message)) {
    return new AuthFlowError({
      code: AUTH_FLOW_ERROR_CODES.INVALID_EMAIL,
      message,
      causeError: error,
    })
  }

  if (isConflictErrorMessage(message)) {
    return new AuthFlowError({
      code: AUTH_FLOW_ERROR_CODES.USER_CREATE_CONFLICT,
      message,
      retryable: true,
      causeError: error,
    })
  }

  return new AuthFlowError({
    code: defaultCode,
    message,
    retryable: true,
    causeError: error,
  })
}

const toAuthUser = (result: UserResult): NonNullable<AuthStrategyResult['user']> => {
  const base = { ...result.user, collection: result.collection }
  return base as NonNullable<AuthStrategyResult['user']>
}

const isDisallowedPlatformEmail = (authData: AuthData): boolean => {
  return authData.userType === 'platform' && !isFindmydocPlatformEmail(authData.userEmail)
}

const authenticate: AuthStrategy['authenticate'] = async (args) => {
  const { payload } = args
  const req = (args as typeof args & { req?: PayloadRequest }).req
  const logger = createScopedLogger(payload.logger as ServerLogger, {
    scope: 'auth.supabase',
    ...getRequestLogContext({ headers: args.headers, req }),
  })
  try {
    logger.debug(
      {
        event: 'auth.supabase.authenticate.start',
      },
      'Supabase auth strategy started',
    )

    const authData = await extractSupabaseUserData({ headers: args.headers, logger, payload })
    if (!authData) {
      logger.debug(
        {
          event: 'auth.supabase.authenticate.no_auth',
        },
        'No auth data found in request',
      )
      return { user: null }
    }

    logger.info(
      {
        event: 'auth.supabase.authenticate.auth_data',
        supabaseUserIdHash: hashLogValue(authData.supabaseUserId),
        userEmailHash: hashLogValue(normalizeEmail(authData.userEmail)),
        userType: authData.userType,
      },
      'Auth data extracted',
    )

    if (isDisallowedPlatformEmail(authData)) {
      logger.warn(
        {
          event: 'auth.supabase.platform_user.invalid_email_domain',
          supabaseUserIdHash: hashLogValue(authData.supabaseUserId),
          userEmailHash: hashLogValue(normalizeEmail(authData.userEmail)),
        },
        'Platform Supabase user email is outside the allowed domain',
      )
      return { user: null }
    }

    const result = await createOrFindUser(payload, authData, req, logger)

    logger.info(
      {
        collection: result.collection,
        event: 'auth.supabase.user.ready',
        userId: result.user.id,
      },
      'User found or created',
    )

    const accessReq = req ?? (await createLocalReq({ req: { headers: args.headers } }, payload))
    const hasAccess = await validateUserAccess(payload, authData, result, logger, accessReq)
    if (!hasAccess) {
      logger.warn(
        {
          event: 'auth.supabase.access.denied',
          userId: result.user.id,
        },
        'User access validation failed',
      )
      return { user: null }
    }

    const postHogActor = await resolvePostHogActor({ authData })
    await identifyPostHogActor(postHogActor)

    logger.info(
      {
        event: 'auth.supabase.authenticate.succeeded',
        userId: result.user.id,
        userType: authData.userType,
      },
      'Authentication successful',
    )

    const user = toAuthUser(result)
    if (authData.workspace) bindWorkspacePrincipal(user, authData.workspace)

    return { user }
  } catch (error: unknown) {
    const authError = toAuthFlowError(error, AUTH_FLOW_ERROR_CODES.USER_CREATE_FAILED)
    logger.error(
      {
        code: authError.code,
        err: authError,
        event: 'auth.supabase.authenticate.failed',
        retryable: authError.retryable,
      },
      'Supabase auth strategy error',
    )
    return { user: null }
  }
}

export const supabaseStrategy: AuthStrategy = {
  name: 'supabase',
  authenticate,
}
