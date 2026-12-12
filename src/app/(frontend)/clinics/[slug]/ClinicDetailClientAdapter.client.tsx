'use client'

import { useEffect, useRef } from 'react'

import { ClinicReviewSubmissionForm } from '@/components/organisms/ClinicDetail/ClinicReviewSubmissionForm'
import { UiLink } from '@/components/molecules/Link'
import { DisclaimerNotice } from '@/components/molecules/DisclaimerNotice'
import { ClinicProfileAdapter } from '@/features/clinicDetail/ClinicProfileAdapter'
import { getClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import type { CookieConsentConfig, CookieConsentState } from '@/features/cookieConsent'
import { useCookieConsentToolAllowed } from '@/features/cookieConsent/useCookieConsentToolAllowed'
import { getSavedClinicsTranslator } from '@/features/favorites/copy'
import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { useFavoriteClinic } from '@/features/favorites/useFavoriteClinic'
import { clinicProfilePath } from '@/i18n/clinicProfilePath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { buildOpenStreetMapDirectionsHref, buildOpenStreetMapViewHref } from '@/utilities/openStreetMap'
import { getServerSideURL } from '@/utilities/getURL'

import { ClinicProfileOpenStreetMap } from './ClinicProfileOpenStreetMap.client'
import {
  ClinicContactRequestError,
  type ClinicDetailAnalyticsPort,
  type ClinicContactRequestSubmitter,
  type ClinicDetailData,
  type PatientInquiryCreationContext,
} from '@/features/clinicDetail/contracts'
import { submitClinicReview } from '@/features/clinicDetail/reviewSubmission'
import { reportClinicReview } from '@/features/clinicDetail/reviewReport'
import { getClinicReviewsCopy } from '@/features/clinicDetail/reviewsCopy'
import { postHogBrowserEvents, usePostHogAnalyticsReady } from '@/posthog/client-api'

const clinicDetailAnalytics: Omit<ClinicDetailAnalyticsPort, 'isReady'> = {
  onInquiryStarted: ({ clinicId }) => postHogBrowserEvents.clinicInquiryStarted({ clinic_id: clinicId }),
  onProfileViewed: ({ clinicId, clinicSlug, hasDoctors, hasTreatments, pagePath, verificationTier }) => {
    return postHogBrowserEvents.clinicProfileViewed({
      clinic_id: clinicId,
      clinic_slug: clinicSlug,
      has_doctors: hasDoctors,
      has_treatments: hasTreatments,
      page_path: pagePath,
      source_route: 'clinic_detail',
      verification_tier: verificationTier,
    })
  },
}

export const submitClinicContactRequest: ClinicContactRequestSubmitter = async (payload, authenticated) => {
  if (!authenticated && !navigator.locks) throw new ClinicContactRequestError('unsupportedBrowser')
  const send = () =>
    fetch(authenticated ? '/api/patient/inquiries' : '/api/patient/inquiry-preparations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  // Let the first response establish its HttpOnly group before another tab saves.
  const response = await (authenticated ? send() : navigator.locks.request('findmydoc-inquiry-preparations', send))

  if (!response.ok) {
    const failure = (await response.json().catch(() => null)) as {
      error?: { code?: string; field?: unknown }
      field?: unknown
    } | null
    if (
      authenticated &&
      (response.status === 401 ||
        failure?.error?.code === 'INQUIRY_UNAUTHORIZED' ||
        failure?.error?.code === 'INQUIRY_ACCESS_DENIED')
    )
      throw new ClinicContactRequestError('sessionExpired')
    const field = failure?.error?.field ?? failure?.field
    if (field === 'doctor') throw new ClinicContactRequestError('doctorUnavailable')
    if (field === 'treatment') throw new ClinicContactRequestError('treatmentUnavailable')
    throw new ClinicContactRequestError('failed')
  }

  const responseBody = (await response.json().catch(() => ({}))) as {
    id?: unknown
    reference?: string
    expiresAt?: string
    status?: string
    inquiry?: { id?: unknown }
  }
  if (!authenticated && responseBody.status === 'saved-not-sent' && responseBody.reference && responseBody.expiresAt)
    return {
      id: responseBody.reference,
      preparation: { reference: responseBody.reference, expiresAt: responseBody.expiresAt },
    }
  if (!authenticated) throw new ClinicContactRequestError('unconfirmedSave')
  const id = responseBody.inquiry?.id ?? responseBody.id
  if (typeof id !== 'string' && typeof id !== 'number') {
    throw new ClinicContactRequestError('unconfirmedSend')
  }

  return { id: String(id) }
}

const guestInquiry: PatientInquiryCreationContext = { kind: 'guest' }

type ClinicDetailClientAdapterProps = {
  data: ClinicDetailData
  locale?: UiCopyLocale
  favorite?: {
    isPatient: boolean
    favoriteId: number | null
    loginHref: string
  }
  inquiryCreation?: PatientInquiryCreationContext
  reviewSubmissionAccess?: { isPatient: boolean; loginHref: string }
  cookieConsentConfig?: CookieConsentConfig | null
  cookieConsentInitialConsent?: CookieConsentState | null
}

export function ClinicDetailClientAdapter({
  data,
  locale = 'en',
  favorite,
  inquiryCreation = guestInquiry,
  reviewSubmissionAccess,
  cookieConsentConfig,
  cookieConsentInitialConsent,
}: ClinicDetailClientAdapterProps) {
  const { clinicId, clinicName, clinicSlug, doctors, treatments, trust } = data
  const pagePath = clinicProfilePath(clinicSlug, locale)
  const shareUrl = new URL(pagePath, getServerSideURL()).href
  const loginHref = favorite?.loginHref ?? buildPatientLoginHref(pagePath, locale)
  const profileCopy = getClinicProfileTranslator(locale)
  const shareData = { url: shareUrl, text: profileCopy('overview.aboutFor', { clinic: clinicName }) }
  const favoriteCopy = getSavedClinicsTranslator(locale)
  const isAnalyticsReady = usePostHogAnalyticsReady()
  const trackedProfile = useRef<string | null>(null)
  const hasDoctors = doctors.length > 0
  const hasTreatments = treatments.length > 0
  const verification = trust.verification

  useEffect(() => {
    const key = `${clinicId}:${clinicSlug}`
    if (!isAnalyticsReady || trackedProfile.current === key) return

    const accepted = clinicDetailAnalytics.onProfileViewed({
      clinicId: String(clinicId),
      clinicSlug,
      hasDoctors,
      hasTreatments,
      pagePath,
      verificationTier: verification,
    })
    if (accepted) trackedProfile.current = key
  }, [clinicId, clinicSlug, hasDoctors, hasTreatments, isAnalyticsReady, pagePath, verification])

  const isMapAllowed = useCookieConsentToolAllowed('openstreetmap', cookieConsentConfig, cookieConsentInitialConsent)
  const viewMapHref = isMapAllowed ? buildOpenStreetMapViewHref(data.location) : undefined
  const directionsHref = isMapAllowed ? buildOpenStreetMapDirectionsHref(data.location) : undefined
  const isPatient = favorite?.isPatient ?? false
  const favoriteState = useFavoriteClinic({ clinicId, initialFavoriteId: favorite?.favoriteId ?? null, isPatient })
  const { isFavorite, isPending, feedbackState, requiresLogin, handleToggle } = favoriteState
  const favoriteStatus = feedbackState === 'saved' || feedbackState === 'removed' ? feedbackState : null

  return (
    <ClinicProfileAdapter
      key={clinicId}
      data={data}
      locale={locale}
      inquiryCreation={inquiryCreation}
      onSubmitContactRequest={submitClinicContactRequest}
      onInquiryEdit={() => {
        if (!isAnalyticsReady) return
        try {
          clinicDetailAnalytics.onInquiryStarted({ clinicId: String(clinicId) })
        } catch {
          // Analytics must never prevent a field edit or an operational submission.
        }
      }}
      favorite={{
        isPatient: isPatient && !requiresLogin,
        saved: isFavorite,
        pending: isPending,
        loginHref: !isPatient || requiresLogin ? loginHref : undefined,
        requiresLoginLabel: requiresLogin ? favoriteCopy('signInAgain') : undefined,
        error: feedbackState === 'error' ? favoriteCopy('updateError') : undefined,
        status: favoriteStatus
          ? favoriteCopy(favoriteStatus === 'saved' ? 'clinicSaved' : 'clinicRemoved', { clinic: clinicName })
          : undefined,
        onToggle: handleToggle,
        onSignIn: () => window.location.assign(loginHref),
      }}
      share={{
        url: shareUrl,
        onCopy: async () => navigator.clipboard.writeText(shareUrl),
        native: {
          isAvailable: () =>
            typeof navigator.share === 'function' &&
            (typeof navigator.canShare !== 'function' || navigator.canShare(shareData)),
          onShare: async () => {
            try {
              await navigator.share(shareData)
            } catch (error) {
              if (!(error instanceof DOMException && error.name === 'AbortError')) throw error
            }
          },
        },
      }}
      map={isMapAllowed ? { allowed: true, Component: ClinicProfileOpenStreetMap } : { allowed: false }}
      locationActions={
        isMapAllowed && (viewMapHref || directionsHref) ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {directionsHref ? (
              <UiLink href={directionsHref} label={profileCopy('location.directions')} newTab appearance="inline" />
            ) : null}
            {viewMapHref ? (
              <UiLink href={viewMapHref} label={profileCopy('location.openStreetMap')} newTab appearance="inline" />
            ) : null}
          </div>
        ) : undefined
      }
      privacyPolicyHref={cookieConsentConfig?.privacyPolicyHref ?? undefined}
      profileNotice={
        <DisclaimerNotice
          lang={locale}
          routeLabel={profileCopy('overview.disclaimerLabel')}
          copy={profileCopy('overview.disclaimer')}
          variant="inline-note"
          size="compact"
          standalone
        />
      }
      reviewReporting={
        reviewSubmissionAccess?.isPatient
          ? { submit: reportClinicReview, loginHref: reviewSubmissionAccess.loginHref }
          : undefined
      }
      reviewSubmission={
        reviewSubmissionAccess ? (
          <ClinicReviewSubmissionForm
            copy={getClinicReviewsCopy(locale).form}
            doctors={doctors}
            treatments={treatments}
            loginHref={reviewSubmissionAccess.loginHref}
            onSubmit={reviewSubmissionAccess.isPatient ? (fields) => submitClinicReview(clinicId, fields) : undefined}
          />
        ) : undefined
      }
    />
  )
}
