import type { ReactNode } from 'react'

import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { CookieConsentConfig, CookieConsentState } from '@/features/cookieConsent'
import type { PatientInquiryCreationContext } from '@/features/patientInquiries/creationContext'
import type { FreshnessSignals } from '@/utilities/freshness'

export type ClinicVerificationTier = 'unverified' | 'bronze' | 'silver' | 'gold'

export type ClinicDetailBreadcrumbItem = {
  label: string
  href: string
  current?: boolean
}

export type ClinicDetailDoctorSocialLink = {
  kind: 'facebook' | 'linkedin' | 'meta' | 'twitter' | 'x'
  href: string
  label: string
}

export type ClinicDetailDoctor = {
  id: string
  name: string
  specialty?: string
  ratingValue?: number
  reviewCount?: number
  qualifications?: string[]
  yearsExperience?: number
  languages?: string[]
  description?: string
  image: { src: string; alt: string }
  contactHref: string
  socialLinks?: ClinicDetailDoctorSocialLink[]
}

export type ClinicDetailTreatment = {
  id: string
  name: string
  /** The clinic's estimated treatment price in EUR. Zero is a valid estimate. */
  priceFrom?: number
  category?: string
  /** Doctors publicly listed for this treatment at the clinic. */
  doctorIds?: string[]
  comparisonLink?: {
    href: string
    label: string
  }
}

export type ClinicBeforeAfterEntry = {
  id: string
  title: string
  before: { src: string; alt: string }
  after: { src: string; alt: string }
  description?: string
  category?: string
  durationLabel?: string
}

export type ClinicDetailTrust = {
  ratingValue: number | null
  reviewCount: number
  verification: ClinicVerificationTier
  accreditations: string[]
  languages: string[]
}

type ClinicDetailReviewBase = {
  id: string
  reviewDate: string
  authorName?: string
  ratingValue: number
}

export type ClinicDetailReviewReference = {
  id: string
  /** A name already published with the review, available when the detail can no longer be opened. */
  publicName?: string
}

export type ClinicDetailReview = ClinicDetailReviewBase &
  (
    | {
        kind: 'text'
        comment: string
        notice?: { kind: 'context'; text: string } | { kind: 'redaction' }
        doctor?: ClinicDetailReviewReference
        treatment?: ClinicDetailReviewReference
        response?: {
          body: string
          clinicName: string
          approvedAt: string
        }
      }
    | {
        kind: 'placeholder'
      }
  )

export type ClinicDetailReviews = {
  totalCount: number
  items: ClinicDetailReview[]
  hasMore?: boolean
}

export type ClinicDetailLocation = {
  fullAddress?: string
  coordinates?: { lat: number; lng: number }
  openStreetMapHref?: string
}

export type ClinicDetailContact = {
  phoneNumber?: string
  email?: string
  website?: string
}

export const clinicDetailWeekdays = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const

type ClinicDetailOpeningDay = { isClosed: true } | { isClosed: false; opensAt: string; closesAt: string }

/** A complete Monday-to-Sunday schedule. Times use local HH:mm as entered by the clinic. */
export type ClinicDetailOpeningHours = Record<(typeof clinicDetailWeekdays)[number], ClinicDetailOpeningDay>

export type ClinicDetailGalleryImage = {
  id: string
  src: string
  alt: string
  caption?: string
}

export type ClinicDetailData = {
  clinicId: number
  clinicSlug: string
  clinicName: string
  breadcrumbs: ClinicDetailBreadcrumbItem[]
  heroImage: { src: string; alt: string }
  galleryImages: ClinicDetailGalleryImage[]
  description: string
  trust: ClinicDetailTrust
  reviews: ClinicDetailReviews
  treatments: ClinicDetailTreatment[]
  doctors: ClinicDetailDoctor[]
  location: ClinicDetailLocation
  /**
   * The public clinic detail mapper should project a configured, validated Payload
   * Clinic.openingHours week here. Omit unconfigured weeks and preserve explicit closures.
   */
  openingHours?: ClinicDetailOpeningHours
  freshness: FreshnessSignals
  contact?: ClinicDetailContact
  contactHref: string
}

export type ClinicContactRequestPayload = {
  clinicId: string
  doctorId?: string
  treatmentId?: string
  idempotencyKey: string
  journeyLocale?: UiCopyLocale
  treatmentTimeline?: string
  preferredContactWindow?: string
  message: string
  consent: boolean
  email?: string
  fullName?: string
  firstName?: string
  lastName?: string
  accountAuthorization?: boolean
  phoneNumber?: string
}

export type ClinicContactRequestSubmitter = (
  payload: ClinicContactRequestPayload,
  authenticated: boolean,
) => Promise<{ id: string; preparation?: { reference: string; expiresAt: string } }>

export type ClinicDetailProfileViewedEvent = {
  clinicId: string
  clinicSlug: string
  hasDoctors: boolean
  hasTreatments: boolean
  pagePath: string
  verificationTier: ClinicVerificationTier
}

export type ClinicDetailAnalyticsPort = {
  isReady: boolean
  onInquiryStarted: (event: { clinicId: string }) => boolean
  onProfileViewed: (event: ClinicDetailProfileViewedEvent) => boolean
}

export type ClinicContactRequestFailure =
  | 'sessionExpired'
  | 'doctorUnavailable'
  | 'treatmentUnavailable'
  | 'unsupportedBrowser'
  | 'unconfirmedSave'
  | 'unconfirmedSend'
  | 'failed'

export class ClinicContactRequestError extends Error {
  constructor(readonly reason: ClinicContactRequestFailure) {
    super(reason)
    this.name = 'ClinicContactRequestError'
  }

  get requiresReauthentication() {
    return this.reason === 'sessionExpired'
  }
}

export type ClinicDetailConceptProps = {
  data: ClinicDetailData
  locale?: UiCopyLocale
  className?: string
  favorite?: {
    isPatient: boolean
    favoriteId?: number | null
    loginHref: string
    locale?: UiCopyLocale
  }
  inquiryCreation?: PatientInquiryCreationContext
  reviewSubmission?: ReactNode
  analytics: ClinicDetailAnalyticsPort
  onSubmitContactRequest: ClinicContactRequestSubmitter
  cookieConsentConfig?: CookieConsentConfig | null
  cookieConsentInitialConsent?: CookieConsentState | null
}
