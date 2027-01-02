import { getPublicHomeDestination } from '@/app/(frontend)/_data/holdingLegalLinks'
import { resolveDraftPayload } from '@/app/(frontend)/_data/resolveDraftPayload'
import { readHoldingViewRequestHeader } from '@/features/temporaryLandingMode'
import type { Metadata } from 'next'
import { cookies, draftMode, headers } from 'next/headers'
import { notFound } from 'next/navigation'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { getMessages, getTranslations } from 'next-intl/server'

import { COOKIE_CONSENT_COOKIE_NAME, parseCookieConsentState } from '@/features/cookieConsent'
import { CmsLanguageSwitchRoute } from '@/features/languageSwitch/CmsLanguageSwitchRoute.client'
import { Heading } from '@/components/atoms/Heading'
import { clinicInquirySectionId, clinicProfilePath } from '@/i18n/clinicProfilePath'
import { informationalCopyHref } from '@/i18n/informationalCopyPaths'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { getCookieConsentConfigs } from '@/app/(frontend)/_data/cookieConsent'
import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { createInquiryFormTranslator } from '@/features/inquiryRequest/copy'
import { issueInquiryConsentEvidence } from '@/features/inquiryCommunication/consent'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { buildPatientLoginHref, PATIENT_LOGIN_HOME_PATHS } from '@/features/favorites/redirects'
import { findFavoriteClinicStateRecord, resolveFavoriteClinicAuthContext } from '@/features/favorites/server'
import { getCachedPublicClinicDetailServerData, getClinicDetailServerData } from '@/utilities/clinicDetail/serverData'
import { createSiteMetadata } from '@/utilities/generateMeta'
import { JsonLdScript, buildClinicDetailPageJsonLd } from '@/utilities/structuredData'

import { ClinicDetailClientAdapter } from './ClinicDetailClientAdapter.client'

export type ClinicDetailPageArgs = {
  params: Promise<{
    slug: string
  }>
}

export async function renderClinicProfile(
  { params }: ClinicDetailPageArgs,
  locale: UiCopyLocale,
  previewRoot?: string,
) {
  const { slug } = await params
  const [requestHeaders, requestCookies, { website }] = await Promise.all([
    headers(),
    cookies(),
    getMessages({ locale }),
  ])
  const copyPreview = isClinicCopyPreview(requestHeaders)
  const draftPayload = copyPreview ? null : await resolveDraftPayload()
  const draft = draftPayload !== null
  const payload = draftPayload ?? (await getPayload({ config: configPromise }))
  const translate = createClinicProfileTranslator(locale, website.clinicProfile)

  const clinicDetailData = draft
    ? await getClinicDetailServerData(payload, slug, { draft, locale }, translate)
    : await getCachedPublicClinicDetailServerData(slug, locale, translate)
  if (!clinicDetailData) notFound()

  const [cookieConsentConfigs, favoriteAuthContext, home, retry, favorites, listing] = await Promise.all([
    copyPreview ? null : getCookieConsentConfigs(),
    copyPreview
      ? { patient: null, isPatient: false }
      : resolveFavoriteClinicAuthContext({ payload, headers: requestHeaders }),
    getPublicHomeDestination(locale, Boolean(readHoldingViewRequestHeader(requestHeaders))),
    getTranslations({ locale, namespace: 'website.errors' }),
    getTranslations({ locale, namespace: 'website.savedClinics' }),
    getTranslations({ locale, namespace: 'website.listingComparison' }),
  ])
  const { form, options, feedback, validation, inbox } = website.inquiry
  const inquiry = { form, options, feedback, validation }
  const cookieConsentConfig = cookieConsentConfigs?.[locale]
  const cookieConsentInitialConsent = cookieConsentConfig
    ? parseCookieConsentState(
        requestCookies.get(COOKIE_CONSENT_COOKIE_NAME)?.value ?? null,
        cookieConsentConfig.consentVersion,
      )
    : null

  const favoriteStateByClinicId = favoriteAuthContext.patient
    ? await findFavoriteClinicStateRecord({
        payload,
        patientId: favoriteAuthContext.patient.id,
        clinicIds: [clinicDetailData.clinicId],
      })
    : {}
  const clinicPath = clinicProfilePath(clinicDetailData.clinicSlug, locale)
  const loginHref = buildPatientLoginHref(clinicPath, locale)
  const inquiryCreation = favoriteAuthContext.patient
    ? {
        account: {
          id: String(favoriteAuthContext.patient.id),
          email: favoriteAuthContext.patient.email,
          firstName: favoriteAuthContext.patient.firstName,
          lastName: favoriteAuthContext.patient.lastName,
          phoneNumber: favoriteAuthContext.patient.phoneNumber ?? '',
        },
        kind: 'authenticated' as const,
        loginHref: buildPatientLoginHref(PATIENT_LOGIN_HOME_PATHS[locale], locale),
      }
    : { kind: 'guest' as const }

  let consentEvidence: string | undefined
  if (!copyPreview) {
    const consent = createInquiryFormTranslator(locale, inquiry)('form.consent')
    const guest = inquiryCreation.kind === 'guest'
    const displayedConsent = guest ? [consent, translate('inquiry.accountAuthorization')].join('\n') : consent
    consentEvidence = issueInquiryConsentEvidence(
      { clinicId: String(clinicDetailData.clinicId), locale, kind: guest ? 'preparation' : 'direct' },
      displayedConsent,
    )
  }

  const data = {
    ...clinicDetailData,
    treatments: previewRoot
      ? clinicDetailData.treatments.map((treatment) => {
          const { comparisonLink } = treatment
          if (!comparisonLink) return treatment
          return { ...treatment, comparisonLink: { ...comparisonLink, href: previewRoot + comparisonLink.href } }
        })
      : clinicDetailData.treatments,
    breadcrumbs: clinicDetailData.breadcrumbs.map((item, index) => {
      if (index === 0) return { ...item, ...home, href: informationalCopyHref(home.href, previewRoot) }
      if (index === 1 && previewRoot) return { ...item, href: previewRoot + item.href }
      return item
    }),
  }
  return (
    <>
      {!draft && !copyPreview ? (
        <CmsLanguageSwitchRoute locale={locale} targets={clinicLanguagePaths(clinicDetailData.clinicSlug)} />
      ) : null}
      <JsonLdScript data={draft || copyPreview ? null : buildClinicDetailPageJsonLd(data, locale)} />
      <ClinicDetailClientAdapter
        key={clinicDetailData.clinicId}
        data={data}
        locale={locale}
        preview={copyPreview}
        consentEvidence={consentEvidence}
        copyInput={{
          overview: website.clinicProfile,
          inquiry,
          reviewReport: {
            moderation: { report: inbox.moderation.report },
            error: { rateLimit: inbox.error.rateLimit },
          },
          retry: retry('retry'),
          favoriteControls: {
            save: favorites('save'),
            saved: favorites('saved'),
            saving: favorites('saving'),
            removing: favorites('removing'),
          },
          listing: {
            allSpecialties: listing('allSpecialties'),
            filters: listing('filters'),
            searchTreatments: listing('searchTreatments'),
            highestRated: listing('sortHighestRated'),
            previousPage: listing('previousPage'),
            nextPage: listing('nextPage'),
          },
        }}
        favoriteFeedback={{
          requiresLogin: favorites('signInAgain'),
          error: favorites('updateError'),
          saved: favorites('clinicSaved', { clinic: data.clinicName }),
          removed: favorites('clinicRemoved', { clinic: data.clinicName }),
        }}
        favorite={{
          isPatient: favoriteAuthContext.isPatient,
          favoriteId: favoriteStateByClinicId[String(clinicDetailData.clinicId)] ?? null,
          loginHref,
        }}
        inquiryCreation={inquiryCreation}
        reviewSubmissionAccess={draft ? undefined : { isPatient: favoriteAuthContext.isPatient, loginHref }}
        reviewDirectoryEnabled={!draft}
        cookieConsentConfig={cookieConsentConfig}
        cookieConsentInitialConsent={cookieConsentInitialConsent}
      />
    </>
  )
}

function isClinicCopyPreview(requestHeaders: Headers): boolean {
  return requestHeaders.has(PERSONAL_COPY_PREVIEW_HEADER) || requestHeaders.has(TEAM_COPY_REVIEW_HEADER)
}

export async function renderClinicCopyPreview(locale: UiCopyLocale, slug: string | null, root: string) {
  if (!isClinicCopyPreview(await headers())) notFound()
  if (!slug) {
    const payload = await getPayload({ config: configPromise })
    const { docs } = await payload.find({
      collection: 'clinics',
      overrideAccess: false,
      where: { status: { equals: 'approved' } },
      select: { slug: true },
      sort: 'id',
      depth: 0,
      limit: 1,
      pagination: false,
    })
    slug = docs[0]?.slug ?? null
  }
  if (!slug) {
    const inquiry = await getTranslations({ locale, namespace: 'website.clinicProfile.inquiry' })
    return (
      <section id={clinicInquirySectionId} className="container scroll-mt-20 py-12" lang={locale} tabIndex={-1}>
        <Heading as="h1" size="h4" align="left">
          {inquiry('online')}
        </Heading>
        <p role="status" className="mt-3">
          {inquiry('unavailable')}
        </p>
      </section>
    )
  }
  return renderClinicProfile({ params: Promise.resolve({ slug }) }, locale, root)
}

function clinicLanguagePaths(slug: string) {
  return { de: clinicProfilePath(slug, 'de'), en: clinicProfilePath(slug, 'en') }
}

export async function generateClinicProfileMetadata(
  { params }: ClinicDetailPageArgs,
  locale: UiCopyLocale,
): Promise<Metadata> {
  const { slug } = await params
  const [{ isEnabled: draft }, requestHeaders] = await Promise.all([draftMode(), headers()])
  if (draft || isClinicCopyPreview(requestHeaders)) return { robots: { index: false, follow: false } }

  const messages = await getMessages({ locale })
  const translate = createClinicProfileTranslator(locale, messages.website.clinicProfile)
  const clinic = await getCachedPublicClinicDetailServerData(slug, locale, translate)
  if (!clinic) return { robots: { index: false, follow: false } }

  const paths = clinicLanguagePaths(clinic.clinicSlug)
  return {
    ...createSiteMetadata({
      title: clinic.clinicName,
      description: clinic.description || translate('overview.noDescription'),
      path: paths[locale],
      freshness: clinic.freshness,
    }),
    alternates: { canonical: paths[locale], languages: { ...paths, 'x-default': paths.de } },
  }
}
