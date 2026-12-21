'use client'

import { useCallback, useMemo, useRef } from 'react'
import { iso, uuid } from 'zod/mini'

import { ClinicReviewSubmissionForm } from '@/components/organisms/ClinicDetail/ClinicReviewSubmissionForm'
import { UiLink } from '@/components/molecules/Link'
import { DisclaimerNotice } from '@/components/molecules/DisclaimerNotice'
import { ClinicProfileAdapter } from '@/features/clinicDetail/ClinicProfileAdapter'
import { createClinicProfileCopy, type ClinicProfileCopyInput } from '@/features/clinicDetail/profileCopy'
import type { CookieConsentConfig, CookieConsentState } from '@/features/cookieConsent'
import { useCookieConsentToolAllowed } from '@/features/cookieConsent/useCookieConsentToolAllowed'
import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { useFavoriteClinic } from '@/features/favorites/useFavoriteClinic'
import { clinicProfilePath } from '@/i18n/clinicProfilePath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { isObject } from '@/utilities/deepMerge'
import { buildOpenStreetMapDirectionsHref, buildOpenStreetMapViewHref } from '@/utilities/openStreetMap'
import { getServerSideURL } from '@/utilities/getURL'

import { ClinicProfileOpenStreetMap, ClinicProfilePreviewMap } from './ClinicProfileOpenStreetMap.client'
import {
  ClinicContactRequestError,
  type ClinicDetailAnalyticsPort,
  type ClinicContactRequestSubmitter,
  type ClinicDetailData,
  type PatientInquiryCreationContext,
} from '@/features/clinicDetail/contracts'
import { submitClinicReview } from '@/features/clinicDetail/reviewSubmission'
import { reportClinicReview } from '@/features/clinicDetail/reviewReport'
import { loadClinicReviews } from '@/features/clinicDetail/reviewDirectory'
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

const preparationReference = uuid()
const preparationExpiration = iso.datetime({ offset: true })

export const submitClinicContactRequest: ClinicContactRequestSubmitter = async (payload, authenticated) => {
  if (!authenticated && !navigator.locks) throw new ClinicContactRequestError('unsupportedBrowser')
  const send = () =>
    fetch(authenticated ? '/api/patient/inquiries' : '/api/patient/inquiry-preparations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  const response = await (authenticated ? send() : navigator.locks.request('findmydoc-inquiry-preparations', send))
  const result: unknown = await response.json().catch(() => null)
  const body: Record<string, unknown> = isObject(result) ? result : {}

  if (!response.ok) {
    const error = isObject(body.error) ? body.error : null
    if (
      authenticated &&
      (response.status === 401 || error?.code === 'INQUIRY_UNAUTHORIZED' || error?.code === 'INQUIRY_ACCESS_DENIED')
    )
      throw new ClinicContactRequestError('sessionExpired')
    const field = error?.field ?? body.field
    if (field === 'pair') throw new ClinicContactRequestError('pairUnavailable')
    if (field === 'doctor') throw new ClinicContactRequestError('doctorUnavailable')
    if (field === 'treatment') throw new ClinicContactRequestError('treatmentUnavailable')
    throw new ClinicContactRequestError('failed')
  }

  if (!authenticated) {
    const reference = preparationReference.safeParse(body.reference)
    const expiresAt = preparationExpiration.safeParse(body.expiresAt)
    if (body.status !== 'saved-not-sent' || !reference.success || !expiresAt.success)
      throw new ClinicContactRequestError('unconfirmedSave')
    return { id: reference.data, preparation: { reference: reference.data, expiresAt: expiresAt.data } }
  }
  if ('status' in body && body.status !== 'submitted') throw new ClinicContactRequestError('unconfirmedSend')
  const inquiry = 'inquiry' in body ? body.inquiry : body
  const id = isObject(inquiry) ? inquiry.id : null
  if (typeof id === 'string' && id.trim()) return { id }
  if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) return { id: String(id) }
  throw new ClinicContactRequestError('unconfirmedSend')
}

const guestInquiry: PatientInquiryCreationContext = { kind: 'guest' }

const previewFavoriteApi = {
  createFavorite: async (clinicId: number) => clinicId,
  deleteFavorite: async () => {},
  findExistingFavoriteId: async () => null,
}
const previewSubmitInquiry: ClinicContactRequestSubmitter = async () => ({
  id: 'preview',
  preparation: { reference: 'preview', expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() },
})

type ClinicDetailClientAdapterProps = {
  data: ClinicDetailData
  copyInput: ClinicProfileCopyInput
  favoriteFeedback: { requiresLogin: string; error: string; saved: string; removed: string }
  preview?: boolean
  consentEvidence?: string
  locale?: UiCopyLocale
  favorite?: {
    isPatient: boolean
    favoriteId: number | null
    loginHref: string
  }
  inquiryCreation?: PatientInquiryCreationContext
  reviewSubmissionAccess?: { isPatient: boolean; loginHref: string }
  reviewDirectoryEnabled?: boolean
  cookieConsentConfig?: CookieConsentConfig | null
  cookieConsentInitialConsent?: CookieConsentState | null
}

export function ClinicDetailClientAdapter({
  data,
  copyInput,
  favoriteFeedback,
  preview = false,
  consentEvidence,
  locale = 'en',
  favorite,
  inquiryCreation = guestInquiry,
  reviewSubmissionAccess,
  reviewDirectoryEnabled,
  cookieConsentConfig,
  cookieConsentInitialConsent,
}: ClinicDetailClientAdapterProps) {
  const { clinicId, clinicName, clinicSlug, doctors, treatments, trust } = data
  const pagePath = clinicProfilePath(clinicSlug, locale)
  const reviewLoader = useMemo(() => loadClinicReviews(pagePath), [pagePath])
  const shareUrl = new URL(pagePath, getServerSideURL()).href
  const loginHref = favorite?.loginHref ?? buildPatientLoginHref(pagePath, locale)
  const profileCopy = createClinicProfileCopy(locale, copyInput)
  const shareData = { url: shareUrl, text: profileCopy.overview.aboutFor(clinicName) }
  const isAnalyticsReady = usePostHogAnalyticsReady()
  const trackedProfile = useRef<string | null>(null)
  const hasDoctors = doctors.length > 0
  const hasTreatments = treatments.length > 0
  const verification = trust.verification

  const trackProfileView = useCallback(
    (profile: HTMLDivElement | null) => {
      if (!profile) return
      const key = `${clinicId}:${clinicSlug}`
      if (preview || !isAnalyticsReady || trackedProfile.current === key) return

      const accepted = clinicDetailAnalytics.onProfileViewed({
        clinicId: String(clinicId),
        clinicSlug,
        hasDoctors,
        hasTreatments,
        pagePath,
        verificationTier: verification,
      })
      if (accepted) trackedProfile.current = key
    },
    [clinicId, clinicSlug, hasDoctors, hasTreatments, isAnalyticsReady, pagePath, preview, verification],
  )

  const isMapAllowed = useCookieConsentToolAllowed('openstreetmap', cookieConsentConfig, cookieConsentInitialConsent)
  const viewMapHref = isMapAllowed ? buildOpenStreetMapViewHref(data.location) : undefined
  const directionsHref = isMapAllowed ? buildOpenStreetMapDirectionsHref(data.location) : undefined
  const isPatient = preview || (favorite?.isPatient ?? false)
  const favoriteState = useFavoriteClinic({
    clinicId,
    initialFavoriteId: favorite?.favoriteId ?? null,
    isPatient,
    favoriteApi: preview ? previewFavoriteApi : undefined,
  })
  const { isFavorite, isPending, feedbackState, requiresLogin, handleToggle } = favoriteState
  const favoriteStatus = feedbackState === 'saved' || feedbackState === 'removed' ? feedbackState : null

  return (
    <ClinicProfileAdapter
      key={clinicId}
      profileRef={trackProfileView}
      data={data}
      locale={locale}
      copy={profileCopy}
      consentEvidence={consentEvidence}
      preview={preview}
      inquiryCreation={inquiryCreation}
      onSubmitContactRequest={preview ? previewSubmitInquiry : submitClinicContactRequest}
      onInquiryEdit={() => {
        if (preview || !isAnalyticsReady) return
        try {
          clinicDetailAnalytics.onInquiryStarted({ clinicId: String(clinicId) })
        } catch {}
      }}
      favorite={{
        isPatient: isPatient && !requiresLogin,
        saved: isFavorite,
        pending: isPending,
        loginHref: !isPatient || requiresLogin ? loginHref : undefined,
        requiresLoginLabel: requiresLogin ? favoriteFeedback.requiresLogin : undefined,
        error: feedbackState === 'error' ? favoriteFeedback.error : undefined,
        status: favoriteStatus ? favoriteFeedback[favoriteStatus] : undefined,
        onToggle: handleToggle,
        onSignIn: () => window.location.assign(loginHref),
      }}
      share={{
        url: shareUrl,
        onCopy: async () => {
          if (!preview) await navigator.clipboard.writeText(shareUrl)
        },
        native: preview
          ? undefined
          : {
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
      map={
        preview
          ? { allowed: true, Component: ClinicProfilePreviewMap }
          : isMapAllowed
            ? { allowed: true, Component: ClinicProfileOpenStreetMap }
            : { allowed: false }
      }
      locationActions={
        isMapAllowed && (viewMapHref || directionsHref) ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {directionsHref ? (
              <UiLink href={directionsHref} label={profileCopy.directions} newTab appearance="inline" />
            ) : null}
            {viewMapHref ? (
              <UiLink href={viewMapHref} label={profileCopy.openStreetMap} newTab appearance="inline" />
            ) : null}
          </div>
        ) : undefined
      }
      privacyPolicyHref={cookieConsentConfig?.privacyPolicyHref ?? undefined}
      profileNotice={
        <DisclaimerNotice
          lang={locale}
          routeLabel={profileCopy.disclaimerLabel}
          copy={profileCopy.disclaimer}
          variant="inline-note"
          size="compact"
          standalone
        />
      }
      reviewLoader={reviewDirectoryEnabled && data.reviews.hasMore ? reviewLoader : undefined}
      reviewReporting={
        preview
          ? { submit: async () => 'received', loginHref: '#' }
          : reviewSubmissionAccess?.isPatient
            ? { submit: reportClinicReview, loginHref: reviewSubmissionAccess.loginHref }
            : undefined
      }
      reviewSubmission={
        preview || reviewSubmissionAccess ? (
          <ClinicReviewSubmissionForm
            copy={profileCopy.review.form}
            doctors={doctors}
            treatments={treatments}
            loginHref={reviewSubmissionAccess?.loginHref ?? '#'}
            onSubmit={
              preview
                ? async () => 'pending'
                : reviewSubmissionAccess?.isPatient
                  ? (fields) => submitClinicReview(clinicId, fields)
                  : undefined
            }
          />
        ) : undefined
      }
    />
  )
}
