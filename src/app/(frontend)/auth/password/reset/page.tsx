import Link from 'next/link'
import { ResetPasswordRequestForm, type ResetPasswordReason } from './ResetPasswordRequestForm'
import { recoveryRequestMetadata } from './recoveryRequestMetadata'
import { headers } from 'next/headers'
import { PublicAuthRouteShell } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { createLocalReq, getPayload } from 'payload'
import config from '@payload-config'
import { readPreparationBinding } from '@/features/inquiryPreparations/context'
import { readInquiryPreparationRegistration } from '@/features/inquiryCommunication/service'
import { recoveryRequestCopy } from '@/features/uiCopy/passwordRecovery'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import { patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { uiCopyLocaleFromHeaders } from '@/i18n/requestLocale'

export function generateMetadata() {
  return recoveryRequestMetadata('de')
}

const signInOptionLinkClassName =
  'inline-flex min-h-11 items-center rounded-sm text-sm text-primary underline underline-offset-4 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

type ResetPasswordPageProps = {
  searchParams?: Promise<{
    reason?: string | string[]
    inquiry?: string | string[]
  }>
}

function resolvePasswordResetReason(reason: string | string[] | undefined): ResetPasswordReason | null {
  const value = Array.isArray(reason) ? reason[0] : reason

  return value === 'expired' ? 'expired' : null
}

export default async function ResetPasswordPage({ searchParams }: ResetPasswordPageProps = {}) {
  const params = await searchParams
  const reason = resolvePasswordResetReason(params?.reason)
  const requestHeaders = await headers()
  const binding = readPreparationBinding(requestHeaders)
  const inquiry = typeof params?.inquiry === 'string' ? params.inquiry : undefined
  const preparation =
    binding && !Array.isArray(params?.inquiry)
      ? await readInquiryPreparationRegistration(
          await createLocalReq({}, await getPayload({ config })),
          binding,
          inquiry,
        )
      : null
  const locale = uiCopyLocaleFromHeaders(requestHeaders)
  const copy = await recoveryRequestCopy(preparation?.expiresAt, locale)
  const patientSignInHref =
    preparation && inquiry
      ? `${copy.patientSignInHref}?inquiry=${encodeURIComponent(inquiry)}&next=${patientInquiriesPath(locale)}`
      : copy.patientSignInHref

  const languageSwitchParams = new URLSearchParams()
  if (reason) languageSwitchParams.set('reason', reason)
  if (preparation && inquiry) languageSwitchParams.set('inquiry', inquiry)
  const suffix = languageSwitchParams.size ? `?${languageSwitchParams}` : ''

  return (
    <PublicAuthRouteShell>
      <ResetPasswordRequestForm
        signInOptions={
          <nav
            aria-label={copy.signInOptions}
            className="mt-4 flex flex-wrap gap-x-4 border-t border-site-divider pt-1"
          >
            <Link href={patientSignInHref} className={signInOptionLinkClassName}>
              {copy.patientSignIn}
            </Link>
            <Link href="/admin/login" className={signInOptionLinkClassName}>
              {copy.staffSignIn}
            </Link>
          </nav>
        }
        copy={copy.form}
        reason={reason}
        initialEmail={preparation?.email}
        preparationNotice={copy.preparationNotice}
        languageSwitch={{
          locale,
          targets: {
            de: localizedPatientAuthPath('/auth/password/reset', 'de') + suffix,
            en: localizedPatientAuthPath('/auth/password/reset', 'en') + suffix,
          },
        }}
      />
    </PublicAuthRouteShell>
  )
}
