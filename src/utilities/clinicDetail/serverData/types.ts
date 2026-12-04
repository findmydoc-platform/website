import type { Payload } from 'payload'
import type { UiCopyLocale } from '@/i18n/requestLocale'

import type {
  Accreditation,
  City,
  Clinic,
  Clinictreatment,
  Doctor,
  Doctorspecialty,
  Doctortreatment,
  Review,
  ReviewResponse,
} from '@/payload-types'
import type { ClinicDetailData } from '@/features/clinicDetail/contracts'
import type { MediaDescriptor } from '@/utilities/media/relationMedia'

export type ClinicDetailServerDataOptions = {
  draft: boolean
  locale: UiCopyLocale
}

export type ClinicDetailRepositoryContext = {
  payload: Payload
}

export type DoctorTreatmentAssignment = Pick<Doctortreatment, 'doctor' | 'treatment' | 'updatedAt'>

export type ClinicDetailMappingArgs = {
  clinic: Clinic
  locale: UiCopyLocale
  heroImage: {
    src: string
    alt: string
  }
  galleryImages: ClinicDetailData['galleryImages']
  doctorMediaByDoctorId?: ReadonlyMap<number, MediaDescriptor>
  clinicTreatments: Clinictreatment[]
  doctors: Doctor[]
  doctorSpecialties: Doctorspecialty[]
  doctorTreatmentAssignments: DoctorTreatmentAssignment[]
  clinicReviewCount: number
  approvedClinicReviews: Review[]
  reviewResponses: ReviewResponse[]
  doctorReviewCounts: Map<number, number>
  accreditations: Accreditation[]
  cities: City[]
}

export type ClinicDetailServerDataResult = ClinicDetailData | null
