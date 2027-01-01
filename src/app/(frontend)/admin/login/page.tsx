import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { getLocalPlatformStaffUserState } from '@/auth/utilities/firstAdminCheck'
import { extractSupabaseUserData } from '@/auth/utilities/jwtValidation'
import { AuthFlashStatus } from '@/app/(frontend)/_components/AuthFlashStatus'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { findUserBySupabaseId } from '@/auth/utilities/userLookup'
import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { isFindmydocPlatformEmail } from '@/auth/utilities/platformStaffEmailPolicy'
import { createScopedLogger, getRequestLogContext, hashLogValue } from '@/utilities/logging/shared'
import { isNonProductionRuntime } from '@/features/runtimePolicy'
import { readHoldingViewRequestHeader } from '@/features/temporaryLandingMode'
import { sanitizeInternalRedirectPath } from '@/utilities/routing/sanitizeInternalRedirectPath'
import { staffLoginMethods } from '@/auth/workspace/staffPolicy'
import { StaffLoginView } from './StaffLoginView'

export const dynamic = 'force-dynamic'

export default async function LoginPage({
  searchParams: searchParamsPromise,
}: {
  searchParams?: Promise<{ message?: string; next?: string }>
} = {}) {
  const resolvedSearchParams = await searchParamsPromise
  const requestHeaders = await headers()
  const payload = await getPayload({ config: configPromise })
  const logger = createScopedLogger(payload.logger, {
    scope: 'auth.admin_login',
    component: 'admin-login',
    ...getRequestLogContext({ headers: requestHeaders }),
  })
  const authData = await extractSupabaseUserData({ headers: requestHeaders, payload })
  const postLoginRedirectPath = sanitizeInternalRedirectPath({
    nextPath: resolvedSearchParams?.next,
    fallbackPath: '/admin',
    blockedPaths: ['/admin/login'],
  })
  const showPreviewBadge = isNonProductionRuntime(process.env)
  const showPreviewLogo = readHoldingViewRequestHeader(requestHeaders) === 'standalone'

  let statusMessage: string | undefined
  let statusVariant: 'success' | 'info' | 'warning' | undefined
  let methods: Awaited<ReturnType<typeof staffLoginMethods>>

  if (authData?.userType === 'platform') {
    if (!isFindmydocPlatformEmail(authData.userEmail)) {
      logger.warn(
        {
          event: 'auth.admin_login.platform_user.invalid_email_domain',
          supabaseUserIdHash: hashLogValue(authData.supabaseUserId),
          userEmailHash: hashLogValue(normalizeEmail(authData.userEmail)),
        },
        'Platform Supabase user email is outside the allowed domain',
      )
      statusMessage = 'Your account is not available for admin access. Please contact support.'
      statusVariant = 'warning'
    } else {
      const user = await findUserBySupabaseId(payload, authData)

      if (user) {
        redirect('/admin')
      } else {
        statusMessage =
          'Your Supabase session is active, but no admin account could be found in the CMS. Please contact support.'
        statusVariant = 'warning'
      }
    }
    methods = await staffLoginMethods(payload, requestHeaders)
  } else {
    const [localPlatformStaffUserState, availableMethods] = await Promise.all([
      getLocalPlatformStaffUserState(payload),
      staffLoginMethods(payload, requestHeaders),
    ])
    methods = availableMethods
    if (localPlatformStaffUserState.status === 'no_platform_staff') {
      logger.warn(
        {
          event: 'auth.admin_login.no_platform_staff',
        },
        'No platform staff account exists',
      )
    } else if (localPlatformStaffUserState.status === 'no_login_capable_platform_staff') {
      logger.warn(
        {
          event: 'auth.admin_login.no_login_capable_platform_staff',
          hasPlatformAdmin: localPlatformStaffUserState.hasPlatformAdmin,
        },
        'No login-capable platform staff account exists',
      )
    }

    if (
      (localPlatformStaffUserState.status === 'has_platform_staff' ||
        localPlatformStaffUserState.status === 'no_login_capable_platform_staff') &&
      !localPlatformStaffUserState.hasPlatformAdmin
    ) {
      logger.warn(
        {
          event: 'auth.admin_login.no_platform_admins',
        },
        'Platform staff accounts exist, but no platform admin role exists',
      )
    } else if (localPlatformStaffUserState.status === 'check_failed') {
      logger.warn(
        {
          event: 'auth.admin_login.platform_admin_check_failed',
          reason: localPlatformStaffUserState.reason,
        },
        'Failed to determine whether platform staff accounts exist',
      )
    }
  }

  if (!statusMessage && resolvedSearchParams?.message === 'auth_callback_failed') {
    statusMessage = 'We could not verify your sign-in. Please try again.'
    statusVariant = 'warning'
  }

  return (
    <StaffLoginView
      redirectPath={postLoginRedirectPath}
      google={Boolean(methods.google)}
      password={methods.password}
      showPreviewBadge={showPreviewBadge}
      showPreviewLogo={showPreviewLogo}
      statusMessage={statusMessage}
      statusVariant={statusVariant}
    >
      <AuthFlashStatus />
    </StaffLoginView>
  )
}
