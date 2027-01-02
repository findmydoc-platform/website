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
import type { ClinicDetailData, ClinicDetailDoctor, ClinicDetailTreatment } from '@/features/clinicDetail/contracts'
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
    alt?: string
  }
  galleryImages: Array<Omit<ClinicDetailData['galleryImages'][number], 'alt'> & { alt?: string }>
  doctorMediaByDoctorId?: ReadonlyMap<number, MediaDescriptor>
  clinicTreatments: Clinictreatment[]
  doctors: Doctor[]
  doctorSpecialties: Doctorspecialty[]
  doctorTreatmentAssignments: DoctorTreatmentAssignment[]
  clinicReviewCount: number
  approvedClinicReviews: Review[]
  reviewResponses: ReviewResponse[]
  doctorReviewCounts: Map<number, number>
  reviewPairs: ReadonlyMap<number, ReadonlySet<number>>
  accreditations: Accreditation[]
  cities: City[]
}

export type ClinicDetailServerDataResult = ClinicDetailData | null

export type ClinicDoctorTitleKey =
  | 'doctors.titleDr'
  | 'doctors.titleSpecialist'
  | 'doctors.titleSpecialistFemale'
  | 'doctors.titleSpecialistMale'
  | 'doctors.titleSurgeon'
  | 'doctors.titleSurgeonFemale'
  | 'doctors.titleSurgeonMale'
  | 'doctors.titleAssocProf'
  | 'doctors.titleProfDr'

export type ClinicDoctorData = Omit<ClinicDetailDoctor, 'name'> & {
  name?: string
  titleKey?: ClinicDoctorTitleKey
  hasPortrait: boolean
}

export type ClinicTreatmentData = Omit<ClinicDetailTreatment, 'name' | 'comparisonLink'> & {
  name?: string
  comparisonHref?: string
}

export type ClinicDetailSourceData = Omit<
  ClinicDetailData,
  | 'breadcrumbs'
  | 'heroImage'
  | 'galleryImages'
  | 'doctors'
  | 'treatments'
  | 'facilities'
  | 'arrival'
  | 'internationalCare'
> &
  Pick<ClinicDetailMappingArgs, 'heroImage' | 'galleryImages'> & {
    arrival?: NonNullable<Clinic['visitInformation']>['arrival']
    internationalCare?: NonNullable<Clinic['visitInformation']>['internationalCare']
    facilities?: NonNullable<Clinic['visitInformation']>['facilities']
    doctors: ClinicDoctorData[]
    treatments: ClinicTreatmentData[]
  }
