import type { ClinicOfferDetails } from '@/features/clinicTreatments/offerDetails'
import type { UiCopyLocale } from '@/i18n/requestLocale'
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
  offerDetails?: ClinicOfferDetails
  priceFrom?: number
  category?: string
  specialtyId?: number
  doctorIds?: string[]
  comparisonLink?: {
    href: string
    label: string
  }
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

export const clinicReviewPageSize = 6

export type ClinicReviewQuery = {
  page: number
  query: string
  treatment: string
  doctor: string
  rating: string
  sort: string
}

export type ClinicReviewPage = { items: ClinicDetailReview[]; page: number; totalCount: number }
export type LoadClinicReviews = (request: ClinicReviewQuery, signal?: AbortSignal) => Promise<ClinicReviewPage>

export type ClinicDetailReviews = {
  doctorsByTreatment?: Record<string, string[]>
  totalCount: number
  items: ClinicDetailReview[]
  hasMore?: boolean
}

export type ClinicDetailLocation = {
  fullAddress?: string
  city?: string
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
  openingHours?: ClinicDetailOpeningHours
  arrival?: Array<{ label: string; value: string }>
  internationalCare?: Array<{ label: string; value: string }>
  facilities?: Array<{ label: string; value: string }>
  freshness: FreshnessSignals
  contact?: ClinicDetailContact
  contactHref: string
}

export type ClinicContactRequestPayload = {
  expectedPatientId?: string
  clinicId: string
  doctorId?: string
  treatmentId?: string
  idempotencyKey: string
  journeyLocale?: UiCopyLocale
  treatmentTimeline?: string
  preferredContactWindow?: string
  message: string
  consent: boolean
  consentEvidence?: string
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
  | 'pairUnavailable'
  | 'doctorUnavailable'
  | 'treatmentUnavailable'
  | 'unsupportedBrowser'
  | 'unconfirmedSave'
  | 'unconfirmedSend'
  | 'failed'

export type PatientInquiryCreationContext =
  | { kind: 'guest' }
  | {
      kind: 'authenticated'
      account: { id: string; email: string; firstName: string; lastName: string; phoneNumber: string }
      loginHref: string
    }

export class ClinicContactRequestError extends Error {
  constructor(readonly reason: ClinicContactRequestFailure) {
    super(reason)
    this.name = 'ClinicContactRequestError'
  }
}
