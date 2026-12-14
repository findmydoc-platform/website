import {
  PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME,
  PublicAuthRouteShell,
} from '@/app/(frontend)/_components/PublicAuthRouteShell'
import { AuthFlashStatus } from '@/app/(frontend)/_components/AuthFlashStatus'
import { PatientLoginFormContent } from '@/app/(frontend)/_components/PatientLoginFormContent'
import { PATIENT_LOGIN_HOME_PATHS, sanitizePatientLoginNext } from '@/features/favorites/redirects'
import { readInquiryPreparationRegistration } from '@/features/inquiryCommunication/service'
import { readPreparationBinding } from '@/features/inquiryPreparations/context'
import { patientLoginCopy } from '@/features/uiCopy/patientLogin'
import { PatientLoginFormRoot } from '@/features/uiCopy/PatientLoginFormRoot.client'
import { patientInquiriesLocaleFromPath, patientInquiriesPath } from '@/i18n/patientInquiriesPath'
import { clinicProfileLocaleFromPath } from '@/i18n/clinicProfilePath'
import { SAVED_CLINICS_PATHS } from '@/i18n/savedClinicsPath'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'
import { PATIENT_LOGIN_PATH, localizedPatientAuthPath } from '@/i18n/patientAuthPath'
import { ENGLISH_PATIENT_LOGIN_PATH, uiCopyLocaleFromHeaders, type UiCopyLocale } from '@/i18n/requestLocale'
import { headers } from 'next/headers'
import { createLocalReq, getPayload } from 'payload'
import config from '@payload-config'

export const dynamic = 'force-dynamic'

const LOCALIZED_PATIENT_RETURN_PATHS = [PATIENT_LOGIN_HOME_PATHS, LISTING_COMPARISON_PATHS, SAVED_CLINICS_PATHS]

function localizeReturnPath(path: string, locale: UiCopyLocale): string {
  const pathname = path.split(/[?#]/, 1)[0]!
  const normalizedPath = pathname.replace(/\/$/, '') || '/'
  const pathnameLocale = clinicProfileLocaleFromPath(normalizedPath) ?? patientInquiriesLocaleFromPath(normalizedPath)
  if (pathnameLocale) {
    const unprefixed = pathnameLocale === 'en' ? normalizedPath.slice('/en'.length) : normalizedPath
    return `${locale === 'en' ? '/en' : ''}${unprefixed}${path.slice(pathname.length)}`
  }
  const localizedPaths = LOCALIZED_PATIENT_RETURN_PATHS.find(
    ({ de, en }) => normalizedPath === de || normalizedPath === en,
  )

  return localizedPaths ? localizedPaths[locale] + path.slice(pathname.length) : path
}

export default async function LoginPage({
  searchParams: searchParamsPromise,
}: {
  searchParams?: Promise<{ message?: string; next?: string | string[]; inquiry?: string }>
}) {
  const resolvedSearchParams = await searchParamsPromise
  const requestHeaders = await headers()
  const binding = readPreparationBinding(requestHeaders)
  const preparation = binding
    ? await readInquiryPreparationRegistration(
        await createLocalReq({}, await getPayload({ config })),
        binding,
        resolvedSearchParams?.inquiry,
      )
    : null
  const afterRegistration = resolvedSearchParams?.message === 'patient-check-email'
  const copy = await patientLoginCopy(
    uiCopyLocaleFromHeaders(requestHeaders),
    preparation?.expiresAt,
    afterRegistration,
  )
  const registrationHref = localizedPatientAuthPath('/register/patient', copy.locale)
  const recoveryHref = localizedPatientAuthPath('/auth/password/reset', copy.locale)
  const inquiryQuery =
    preparation && resolvedSearchParams?.inquiry ? `?inquiry=${encodeURIComponent(resolvedSearchParams.inquiry)}` : ''
  const resendHref = `${registrationHref}${inquiryQuery}#patient-verification-resend`
  const requestedNext = resolvedSearchParams?.next
  const validatedNext = sanitizePatientLoginNext(typeof requestedNext === 'string' ? requestedNext : null)
  const homeHref = PATIENT_LOGIN_HOME_PATHS[copy.locale]
  const postLoginRedirectPath = localizeReturnPath(
    validatedNext ?? (preparation ? patientInquiriesPath(copy.locale) : homeHref),
    copy.locale,
  )

  const switchQuery = new URLSearchParams()
  if (validatedNext) switchQuery.set('next', validatedNext)
  for (const key of ['message', 'inquiry'] as const) {
    const value = resolvedSearchParams?.[key]
    if (typeof value === 'string') switchQuery.set(key, value)
  }
  const switchSuffix = switchQuery.size ? `?${switchQuery}` : ''
  const languageSwitch = {
    locale: copy.locale,
    targets: {
      de: `${PATIENT_LOGIN_PATH}${switchSuffix}`,
      en: `${ENGLISH_PATIENT_LOGIN_PATH}${switchSuffix}`,
    },
  }

  return (
    <PublicAuthRouteShell>
      <PatientLoginFormRoot
        errors={copy.errors}
        languageSwitch={languageSwitch}
        redirectPath={postLoginRedirectPath}
        validationMessages={copy.validationMessages}
        className={`w-full max-w-md ${PUBLIC_AUTH_FORM_CONTAINER_CLASSNAME}`}
      >
        <PatientLoginFormContent
          copy={copy}
          afterRegistration={afterRegistration}
          homeHref={homeHref}
          registrationHref={registrationHref + inquiryQuery}
          recoveryHref={recoveryHref + inquiryQuery}
          resendHref={resendHref}
          showResendLink={Boolean(preparation)}
          defaultEmail={preparation?.email}
          statusNotice={<AuthFlashStatus messages={{ 'password-reset-complete': copy.passwordResetComplete }} />}
        />
      </PatientLoginFormRoot>
    </PublicAuthRouteShell>
  )
}
