import { getMessages } from 'next-intl/server'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { PatientLoginFormContent } from '@/app/(frontend)/_components/PatientLoginFormContent'
import { PublicAuthRouteShell } from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'
import { selectInquiryMessages } from '@/features/uiCopy/inquiry'
import {
  recoveryCompletionCopy,
  recoveryConfirmationCopy,
  recoveryRequestCopy,
} from '@/features/uiCopy/passwordRecovery'
import { authCopySentences } from '@/features/uiCopy/patientAuthPresentation'
import { patientLoginCopy } from '@/features/uiCopy/patientLogin'
import { patientRegistrationCopy } from '@/features/uiCopy/patientRegistration'
import { patientVerificationCopy, patientVerificationResendCopy } from '@/features/uiCopy/patientVerification'
import { HOME_COPY_PREVIEW_PATHS } from '@/i18n/informationalCopyPaths'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'

import {
  PatientLoginPreview,
  PatientRegistrationPreview,
  PatientVerificationPreview,
  RecoveryCompletionPreview,
  RecoveryConfirmationPreview,
} from './PatientAccountPreviewForms.client'
import { PatientInquiriesCopyPreview } from './PatientInquiriesCopyPreview.client'
import type { PatientAccountPreviewTarget } from './patientAccount'

const savedInquiryExpiresAt = '2030-01-10T08:00:00.000Z'

export async function PatientAccountCopyPreview({
  root,
  target,
}: {
  root: string
  target: PatientAccountPreviewTarget
}) {
  const { kind, locale } = target
  const homeHref = root + HOME_COPY_PREVIEW_PATHS[locale]
  const loginHref = root + localizedPatientAuthPath('/login/patient', locale)
  const registrationHref = root + localizedPatientAuthPath('/register/patient', locale)
  const recoveryHref = root + localizedPatientAuthPath('/auth/password/reset', locale)
  let view: ReactNode
  switch (kind) {
    case 'patient-inquiry-index':
    case 'patient-inquiry-detail': {
      const detail = kind === 'patient-inquiry-detail'
      const messages = selectInquiryMessages(await getMessages({ locale }), detail ? 'detail' : 'index')
      return <PatientInquiriesCopyPreview locale={locale} messages={messages} detail={detail} root={root} />
    }
    case 'patient-login':
    case 'patient-login-check-email':
    case 'patient-login-saved-inquiry': {
      const afterRegistration = kind !== 'patient-login'
      const copy = await patientLoginCopy(
        locale,
        kind === 'patient-login-saved-inquiry' ? savedInquiryExpiresAt : undefined,
        afterRegistration,
      )
      view = (
        <PatientLoginPreview
          invalidCredentials={copy.errors.invalidCredentials}
          validationMessages={copy.validationMessages}
        >
          <PatientLoginFormContent
            copy={copy}
            afterRegistration={afterRegistration}
            homeHref={homeHref}
            registrationHref={registrationHref}
            recoveryHref={recoveryHref}
            resendHref={registrationHref + '#patient-verification-resend'}
          />
        </PatientLoginPreview>
      )
      break
    }
    case 'patient-registration':
    case 'patient-registration-saved': {
      const [copy, resend] = await Promise.all([
        patientRegistrationCopy(locale, kind === 'patient-registration-saved' ? savedInquiryExpiresAt : undefined),
        patientVerificationResendCopy(locale),
      ])
      view = <PatientRegistrationPreview copy={copy} resend={resend} loginHref={loginHref} homeHref={homeHref} />
      break
    }
    case 'patient-verification':
    case 'patient-verification-invalid': {
      const copy = await patientVerificationCopy(locale)
      const [invalidTitle, ...invalidDetails] = authCopySentences(copy.invalid, locale)
      view = (
        <PatientVerificationPreview
          copy={{ ...copy, invalid: invalidDetails.join(' ') || copy.invalid, resendHref: root + copy.resendHref }}
          invalid={kind === 'patient-verification-invalid'}
          invalidTitle={invalidTitle}
        />
      )
      break
    }
    case 'patient-recovery-confirmation': {
      const copy = await recoveryConfirmationCopy(locale)
      view = (
        <RecoveryConfirmationPreview
          copy={{
            ...copy,
            shared: { ...copy.shared, requestLink: { ...copy.shared.requestLink, href: recoveryHref } },
          }}
        />
      )
      break
    }
    case 'patient-recovery-completion':
    case 'patient-recovery-invalid': {
      const copy = await recoveryCompletionCopy(locale)
      view = (
        <RecoveryCompletionPreview
          invalid={kind === 'patient-recovery-invalid'}
          copy={{
            ...copy,
            shared: { ...copy.shared, requestLink: { ...copy.shared.requestLink, href: recoveryHref } },
          }}
        />
      )
      break
    }
    case 'patient-recovery-saved': {
      const copy = await recoveryRequestCopy(savedInquiryExpiresAt, locale)
      view = (
        <ResetPasswordRequestForm
          copy={copy.form}
          preparationNotice={copy.preparationNotice}
          signInOptions={
            <nav
              aria-label={copy.signInOptions}
              className="mt-4 flex flex-wrap gap-x-4 border-t border-site-divider pt-1 text-sm text-primary"
            >
              <Link href={loginHref} className="inline-flex min-h-11 items-center underline">
                {copy.patientSignIn}
              </Link>
              <span className="inline-flex min-h-11 items-center">{copy.staffSignIn}</span>
            </nav>
          }
          preview
        />
      )
      break
    }
  }
  return <PublicAuthRouteShell>{view}</PublicAuthRouteShell>
}
