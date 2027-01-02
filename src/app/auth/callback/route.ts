import { patientAuthLocaleSchema } from '@/auth/actions/patientAuthLocale'
import { AUTH_CONFIRMATION_PATH, localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import { preparationCookie } from '@/features/inquiryPreparations/context'
import { NextRequest, NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { openWebsiteRecovery, confirmWebsiteRecovery } from '@/auth/actions/websiteRecoveryHttp'
import { createCodeExchangeClient, revokePendingSession } from '@/auth/utilities/supaBaseServer'
import { emailAccountAllowed } from '@/auth/workspace/staffPolicy'
import { invitationBinding } from '@/auth/utilities/invitationSession'
import { tokenHashDestinations } from '@/auth/utilities/tokenHashDestinations'
import { callbackErrorKeys, verifyEmailSession } from '@/auth/utilities/sessionAuthentication'
import { supabaseEmailTokenHashSchema } from '@/auth/utilities/supabaseEmailTokenHash'
import { sanitizeInternalRedirectPath } from '@/utilities/routing/sanitizeInternalRedirectPath'
import { InvalidPatientVerification, patientVerificationAuthority } from '@/auth/actions/patientVerificationCompletion'
import {
  clearPatientVerificationContext,
  PATIENT_VERIFICATION_COOKIE,
  pendingPatientContext,
  readPatientVerificationContext,
  setPatientVerificationContext,
} from '@/auth/actions/patientVerificationContext'
import {
  applyPrivateAuthHeaders,
  setPendingTokenHashCookie,
  validateTokenHashCallback,
} from '@/auth/utilities/tokenHashCallback'

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url)
  const code = requestUrl.searchParams.get('code')
  if (requestUrl.searchParams.getAll('type').includes('magiclink')) {
    const locale = patientAuthLocaleSchema.safeParse(requestUrl.searchParams.get('locale'))
    const confirmPath = localizedPatientAuthPath(AUTH_CONFIRMATION_PATH, locale.data ?? 'de')
    const confirmUrl = new URL(confirmPath, requestUrl.origin)
    confirmUrl.searchParams.set('type', 'patient-verification')
    const response = NextResponse.redirect(confirmUrl, { status: 303 })
    clearPatientVerificationContext(response)
    const id = requestUrl.searchParams.get('authActionId') ?? ''
    const token = requestUrl.searchParams.get('token_hash') ?? ''
    if (
      code ||
      requestUrl.searchParams.has('next') ||
      requestUrl.searchParams.get('type') !== 'magiclink' ||
      !/^[1-9]\d*$/.test(id) ||
      !Number.isSafeInteger(Number(id)) ||
      !supabaseEmailTokenHashSchema.safeParse(token).success ||
      (requestUrl.searchParams.has('locale') &&
        (!locale.success || requestUrl.searchParams.getAll('locale').length !== 1)) ||
      [...requestUrl.searchParams.keys()].some(
        (key) => !['authActionId', 'token_hash', 'type', 'locale'].includes(key),
      ) ||
      ['authActionId', 'token_hash', 'type'].some((key) => requestUrl.searchParams.getAll(key).length !== 1)
    )
      return applyPrivateAuthHeaders(response)
    try {
      const authority = await patientVerificationAuthority()
      let subject: string = randomUUID()
      try {
        const { action } = await authority.load(Number(id))
        subject = action.supabaseSubject!
      } catch {}
      setPatientVerificationContext(
        response,
        pendingPatientContext(Number(id), subject, authority.environment, token),
        authority.keys,
      )
    } catch {}
    return applyPrivateAuthHeaders(response)
  }
  if (requestUrl.searchParams.getAll('type').includes('recovery')) return openWebsiteRecovery(request)
  const next = sanitizeInternalRedirectPath({
    nextPath: requestUrl.searchParams.get('next'),
    fallbackPath: '/auth/password/reset/complete',
  })
  const destination = new URL(next, requestUrl.origin)
  const hasTokenHashParameters = requestUrl.searchParams.has('token_hash') || requestUrl.searchParams.has('type')

  if (requestUrl.searchParams.has('code')) {
    const rejectCode = () =>
      applyPrivateAuthHeaders(NextResponse.redirect(`${requestUrl.origin}/admin/login?message=auth_callback_failed`))
    if (
      !code?.trim() ||
      requestUrl.searchParams.getAll('code').length !== 1 ||
      hasTokenHashParameters ||
      callbackErrorKeys.some((key) => requestUrl.searchParams.has(key))
    )
      return rejectCode()
    try {
      const supabase = await createCodeExchangeClient()
      const { data, error } = await supabase.auth.exchangeCodeForSession(code)
      if (error) {
        return applyPrivateAuthHeaders(
          NextResponse.redirect(`${requestUrl.origin}/auth/password/reset/complete?error=auth_callback_failed`),
        )
      }
      const session = data?.session
      if (!session?.user?.id) return rejectCode()
      const proof = await verifyEmailSession(supabase.auth, session.access_token, session.user.id)
      if (proof.status !== 'verified') return rejectCode()
      if (!(await emailAccountAllowed(session.user.app_metadata?.user_type, request.headers))) {
        await revokePendingSession(session.access_token)
        return rejectCode()
      }
      if (destination.pathname === tokenHashDestinations.invite)
        destination.hash = `invitation=${await invitationBinding(proof)}`
      await supabase.commitSession()
    } catch {
      return rejectCode()
    }
  }

  if (!code && hasTokenHashParameters) {
    const callback = validateTokenHashCallback(request)
    if (!callback) {
      return applyPrivateAuthHeaders(NextResponse.redirect(`${requestUrl.origin}/auth/password/reset?reason=expired`))
    }

    const confirmationUrl = new URL('/auth/confirm', requestUrl.origin)
    confirmationUrl.searchParams.set('type', callback.type)
    confirmationUrl.hash = `flow=${callback.flowId}`
    const response = NextResponse.redirect(confirmationUrl, { status: 303 })
    setPendingTokenHashCookie(response, callback)
    return applyPrivateAuthHeaders(response)
  }

  return applyPrivateAuthHeaders(NextResponse.redirect(destination))
}

export async function POST(request: NextRequest) {
  if (request.nextUrl.searchParams.get('flow') === 'recovery') return confirmWebsiteRecovery(request)
  const response = applyPrivateAuthHeaders(NextResponse.json({ code: 'INVALID_OR_EXPIRED_LINK' }, { status: 400 }))
  if (
    request.headers.get('origin') !== request.nextUrl.origin ||
    !request.headers.get('content-type')?.toLowerCase().startsWith('application/json')
  ) {
    return applyPrivateAuthHeaders(NextResponse.json({ code: 'REQUEST_REJECTED' }, { status: 403 }))
  }
  try {
    const authority = await patientVerificationAuthority()
    const context = readPatientVerificationContext(
      request.cookies.get(PATIENT_VERIFICATION_COOKIE)?.value,
      authority.environment,
      authority.keys,
    )
    if (!context) {
      clearPatientVerificationContext(response)
      return response
    }
    const body: unknown = await request.json().catch(() => null)
    if (
      !body ||
      typeof body !== 'object' ||
      Object.keys(body).length !== 1 ||
      !('csrf' in body) ||
      body.csrf !== context.csrf
    ) {
      return applyPrivateAuthHeaders(NextResponse.json({ code: 'REQUEST_REJECTED' }, { status: 403 }))
    }
    let preparationBinding: string | undefined
    let inquiryContinuationPending = false
    const redirectTo = await authority.confirm(
      context,
      (receipt) => setPatientVerificationContext(response, receipt, authority.keys),
      (binding) => {
        preparationBinding = binding
      },
      () => {
        inquiryContinuationPending = true
      },
    )
    const success = applyPrivateAuthHeaders(
      NextResponse.json({ redirectTo, ...(inquiryContinuationPending ? { inquiryContinuationPending: true } : {}) }),
    )
    if (inquiryContinuationPending) {
      const receipt = response.cookies.get(PATIENT_VERIFICATION_COOKIE)
      if (receipt) success.cookies.set(receipt)
      else setPatientVerificationContext(success, context, authority.keys)
    } else clearPatientVerificationContext(success)
    if (preparationBinding) success.headers.append('Set-Cookie', preparationCookie(preparationBinding))
    return success
  } catch (error) {
    if (error instanceof InvalidPatientVerification) {
      clearPatientVerificationContext(response)
      return response
    }
    const retry = applyPrivateAuthHeaders(
      NextResponse.json({ code: 'VERIFICATION_TEMPORARILY_UNAVAILABLE' }, { status: 503 }),
    )
    const receipt = response.cookies.get(PATIENT_VERIFICATION_COOKIE)
    if (receipt) retry.cookies.set(receipt)
    return retry
  }
}
