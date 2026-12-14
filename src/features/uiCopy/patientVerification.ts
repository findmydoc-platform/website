import { getTranslations } from 'next-intl/server'
import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'

import { authCopySentences } from './patientAuthPresentation'

export async function patientVerificationResendCopy(locale: UiCopyLocale) {
  const translate = await getTranslations({ locale, namespace: 'auth.patientVerification.resend' })

  return {
    title: translate('title'),
    description: translate('description'),
    announcementPending: translate('announcementPending'),
    success: translate('success'),
    error: translate('error'),
    email: translate('email'),
    emailValidation: {
      typeMismatch: translate('invalidEmail'),
      valueMissing: translate('requiredEmail'),
    },
    requesting: translate('requesting'),
    submit: translate('submit'),
  }
}

export type PatientVerificationResendCopy = Awaited<ReturnType<typeof patientVerificationResendCopy>>

export async function patientVerificationCopy(locale: UiCopyLocale) {
  const translate = await getTranslations({ locale, namespace: 'auth.patientVerification.confirmation' })
  const registrationPath = localizedPatientAuthPath('/register/patient', locale)
  const invalidMessage = translate('invalid')
  const [invalidTitle, ...invalidDetails] = authCopySentences(invalidMessage, locale)

  return {
    invalidTitle,
    copy: {
      title: translate('title'),
      description: translate('description'),
      announcementPending: translate('announcementPending'),
      invalid: invalidDetails.join(' ') || invalidMessage,
      retry: translate('retry'),
      inquiryContinuation: translate('inquiryContinuation'),
      completed: translate('completed'),
      confirming: translate('confirming'),
      retryAction: translate('retryAction'),
      continueAction: translate('continueAction'),
      confirm: translate('confirm'),
      resendLink: translate('resendLink'),
      resendHref: `${registrationPath}#patient-verification-resend`,
    },
  }
}

export type PatientVerificationCopy = Awaited<ReturnType<typeof patientVerificationCopy>>['copy']

export async function patientVerificationMetadataTitle(locale: UiCopyLocale) {
  const translate = await getTranslations({ locale, namespace: 'auth.patientVerification.confirmation' })
  return translate('pageTitle')
}
