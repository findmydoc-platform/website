import type { CollectionSlug } from 'payload'
import type { RelationMapping } from './import-collection'
import { specialtyParentSource } from './specialty-order'
import type { SeedUpsertPolicy } from './upsert'

type CollectionPlanStep = {
  kind: 'collection'
  name: string
  collection: CollectionSlug
  fileName: string
  atomicGroup?: string
  mapping?: RelationMapping[]
  context?: Record<string, unknown>
  localizedFields?: string[]
  reqUserStableId?: string
  requiresPlatformUser?: boolean
  upsertPolicy?: SeedUpsertPolicy
}

type GlobalsPlanStep = {
  kind: 'globals'
  name: string
  fileName: string
}

export type SeedPlanStep = CollectionPlanStep | GlobalsPlanStep

export const baselinePlan: SeedPlanStep[] = [
  {
    kind: 'collection',
    name: 'platform-staff',
    collection: 'platformStaff',
    fileName: 'platformStaff',
    context: { trustedPlatformStaffOps: true },
  },
  {
    kind: 'collection',
    name: 'platform-content-media',
    collection: 'platformContentMedia',
    fileName: 'platformContentMedia',
    localizedFields: ['localizedAlt', 'localizedCaption'],
    requiresPlatformUser: true,
  },
  { kind: 'globals', name: 'globals', fileName: 'globals' },
  { kind: 'collection', name: 'countries', collection: 'countries', fileName: 'countries' },
  {
    kind: 'collection',
    name: 'cities',
    collection: 'cities',
    fileName: 'cities',
    localizedFields: ['displayName'],
    mapping: [
      {
        sourceField: 'countryStableId',
        targetField: 'country',
        collection: 'countries',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'medical-specialties',
    collection: 'medical-specialties',
    fileName: 'medicalSpecialties',
    localizedFields: ['displayName', 'localizedDescription'],
    mapping: [
      {
        sourceField: specialtyParentSource,
        targetField: 'parentSpecialty',
        collection: 'medical-specialties',
      },
    ],
  },
  {
    kind: 'collection',
    name: 'medical-specialties-feature-images',
    collection: 'medical-specialties',
    fileName: 'medicalSpecialties',
    localizedFields: ['displayName', 'localizedDescription'],
    mapping: [
      {
        sourceField: 'featureImageStableId',
        targetField: 'featureImage',
        collection: 'platformContentMedia',
      },
    ],
    requiresPlatformUser: true,
  },
  {
    kind: 'collection',
    name: 'accreditations',
    collection: 'accreditation',
    fileName: 'accreditations',
    localizedFields: ['localizedDescription'],
  },
  { kind: 'collection', name: 'tags', collection: 'tags', fileName: 'tags', localizedFields: ['displayName'] },
  {
    kind: 'collection',
    name: 'categories',
    collection: 'categories',
    fileName: 'categories',
    localizedFields: ['title'],
  },
  {
    kind: 'collection',
    name: 'treatments',
    collection: 'treatments',
    fileName: 'treatments',
    localizedFields: ['displayName', 'localizedDescription'],
    mapping: [
      {
        sourceField: 'medicalSpecialtyStableId',
        targetField: 'medicalSpecialty',
        collection: 'medical-specialties',
        required: true,
      },
      {
        sourceField: 'tagsStableIds',
        targetField: 'tags',
        collection: 'tags',
        many: true,
      },
    ],
  },
]

export const demoPlan: SeedPlanStep[] = [
  {
    kind: 'collection',
    name: 'platform-staff',
    collection: 'platformStaff',
    fileName: 'platformStaff',
    context: { trustedPlatformStaffOps: true },
  },
  {
    kind: 'collection',
    name: 'user-profile-media',
    collection: 'userProfileMedia',
    fileName: 'userProfileMedia',
    mapping: [
      {
        sourceField: 'userStableId',
        targetField: 'user.value',
        collection: 'platformStaff',
        required: true,
      },
      {
        sourceField: 'createdByStableId',
        targetField: 'createdBy.value',
        collection: 'platformStaff',
        required: true,
      },
    ],
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: {
      recreateUploadOnRelationDrift: ['user', 'createdBy'],
    },
  },
  {
    kind: 'collection',
    name: 'platform-staff-profile-images',
    collection: 'platformStaff',
    fileName: 'platformStaff',
    mapping: [
      {
        sourceField: 'profileImageStableId',
        targetField: 'profileImage',
        collection: 'userProfileMedia',
      },
    ],
  },
  {
    kind: 'collection',
    name: 'patients',
    collection: 'patients',
    fileName: 'patients',
    context: { skipSupabaseUserCreation: true },
  },
  {
    kind: 'collection',
    name: 'platform-content-media',
    collection: 'platformContentMedia',
    fileName: 'platformContentMedia',
    localizedFields: ['localizedAlt', 'localizedCaption'],
    reqUserStableId: 'seed-platform-admin',
  },
  {
    kind: 'collection',
    name: 'posts',
    collection: 'posts',
    fileName: 'posts',
    context: { resetSeedPublishedAt: true },
    localizedFields: ['title', 'content', 'excerpt', 'meta.title', 'meta.description'],
    mapping: [
      {
        sourceField: 'heroImageStableId',
        targetField: 'heroImage',
        collection: 'platformContentMedia',
      },
      {
        sourceField: 'metaImageStableId',
        targetField: 'meta.image',
        collection: 'platformContentMedia',
      },
      {
        sourceField: 'tagsStableIds',
        targetField: 'tags',
        collection: 'tags',
        many: true,
      },
      {
        sourceField: 'categoriesStableIds',
        targetField: 'categories',
        collection: 'categories',
        many: true,
      },
      {
        sourceField: 'authorsUserStableIds',
        targetField: 'authors',
        collection: 'platformStaff',
        many: true,
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'clinic-groups',
    collection: 'clinicGroups',
    fileName: 'clinicGroups',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { skipIfCurrentMatches: true },
  },
  {
    kind: 'collection',
    name: 'clinics',
    collection: 'clinics',
    fileName: 'clinics',
    localizedFields: ['localizedDescription'],
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { initialState: { status: 'pending' } },
    mapping: [
      {
        sourceField: 'groupStableId',
        targetField: 'group',
        collection: 'clinicGroups',
        required: true,
        nullable: true,
      },
      {
        sourceField: 'cityStableId',
        targetField: 'address.city',
        collection: 'cities',
        required: true,
      },
      {
        sourceField: 'countryStableId',
        targetField: 'address.country',
        collection: 'countries',
        required: true,
      },
      {
        sourceField: 'tagsStableIds',
        targetField: 'tags',
        collection: 'tags',
        many: true,
      },
      {
        sourceField: 'accreditationsStableIds',
        targetField: 'accreditations',
        collection: 'accreditation',
        many: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'clinic-media',
    collection: 'clinicMedia',
    fileName: 'clinicMedia',
    localizedFields: ['localizedAlt', 'localizedCaption'],
    mapping: [
      {
        sourceField: 'clinicStableId',
        targetField: 'clinic',
        collection: 'clinics',
        required: true,
      },
    ],
    reqUserStableId: 'seed-platform-admin',
  },
  {
    kind: 'collection',
    name: 'clinic-profile-galleries',
    collection: 'clinics',
    fileName: 'clinics',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { updateOnlyField: 'profileGallery', skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'profileGalleryStableIds',
        targetField: 'profileGallery',
        collection: 'clinicMedia',
        many: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'doctors',
    collection: 'doctors',
    fileName: 'doctors',
    localizedFields: ['qualificationTranslations'],
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { initialState: { active: false } },
    mapping: [
      {
        sourceField: 'clinicStableId',
        targetField: 'clinic',
        collection: 'clinics',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'doctor-media',
    collection: 'doctorMedia',
    fileName: 'doctorMedia',
    localizedFields: ['localizedAlt'],
    mapping: [
      {
        sourceField: 'doctorStableId',
        targetField: 'doctor',
        collection: 'doctors',
        required: true,
      },
      {
        sourceField: 'clinicStableId',
        targetField: 'clinic',
        collection: 'clinics',
        required: true,
      },
    ],
    reqUserStableId: 'seed-platform-admin',
  },
  {
    kind: 'collection',
    name: 'doctor-profile-images',
    collection: 'doctors',
    fileName: 'doctors',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { updateOnlyField: 'profileImage', skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'profileImageStableId',
        targetField: 'profileImage',
        collection: 'doctorMedia',
      },
    ],
  },
  {
    kind: 'collection',
    name: 'clinic-treatments',
    collection: 'clinictreatments',
    fileName: 'clinicTreatments',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { initialState: { active: false } },
    mapping: [
      {
        sourceField: 'clinicStableId',
        targetField: 'clinic',
        collection: 'clinics',
        required: true,
      },
      {
        sourceField: 'treatmentStableId',
        targetField: 'treatment',
        collection: 'treatments',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'doctor-specialties',
    collection: 'doctorspecialties',
    fileName: 'doctorSpecialties',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'doctorStableId',
        targetField: 'doctor',
        collection: 'doctors',
        required: true,
      },
      {
        sourceField: 'medicalSpecialtyStableId',
        targetField: 'medicalSpecialty',
        collection: 'medical-specialties',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'doctor-treatments',
    collection: 'doctortreatments',
    fileName: 'doctorTreatments',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'doctorStableId',
        targetField: 'doctor',
        collection: 'doctors',
        required: true,
      },
      {
        sourceField: 'treatmentStableId',
        targetField: 'treatment',
        collection: 'treatments',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'doctor-activation',
    collection: 'doctors',
    fileName: 'doctors',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { updateOnlyField: 'active', skipIfCurrentMatches: true },
  },
  {
    kind: 'collection',
    name: 'clinic-treatment-activation',
    collection: 'clinictreatments',
    fileName: 'clinicTreatments',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { updateOnlyField: 'active', skipIfCurrentMatches: true },
  },
  {
    kind: 'collection',
    name: 'clinic-publication',
    collection: 'clinics',
    fileName: 'clinics',
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { updateOnlyField: 'status', skipIfCurrentMatches: true },
  },
  {
    kind: 'collection',
    name: 'reviews',
    collection: 'reviews',
    fileName: 'reviews',
    mapping: [
      {
        sourceField: 'clinicStableId',
        targetField: 'clinic',
        collection: 'clinics',
        required: true,
      },
      {
        sourceField: 'doctorStableId',
        targetField: 'doctor',
        collection: 'doctors',
        required: true,
      },
      {
        sourceField: 'treatmentStableId',
        targetField: 'treatment',
        collection: 'treatments',
        required: true,
      },
      {
        sourceField: 'patientStableId',
        targetField: 'patient',
        collection: 'patients',
        required: true,
      },
      {
        sourceField: 'moderatedByStableId',
        targetField: 'moderatedBy',
        collection: 'platformStaff',
      },
      {
        sourceField: 'withdrawnByStableId',
        targetField: 'withdrawnBy.value',
        collection: 'platformStaff',
      },
    ],
    upsertPolicy: { skipIfVersionMatches: true },
  },
  {
    kind: 'collection',
    name: 'review-moderations-initial-history',
    collection: 'reviews',
    fileName: 'reviewModerationsInitial',
    reqUserStableId: 'seed-platform-admin',
    atomicGroup: 'review-moderation-history',
    upsertPolicy: { skipIfVersionMatches: true },
    mapping: [
      {
        sourceField: 'moderatedByStableId',
        targetField: 'moderatedBy',
        collection: 'platformStaff',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'review-response-states',
    collection: 'reviewResponses',
    fileName: 'reviewResponses',
    context: { trustedReviewWorkflowSeed: true },
    reqUserStableId: 'seed-platform-admin',
    upsertPolicy: { reconcileByUniqueFields: ['review'], skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'reviewStableId',
        targetField: 'review',
        collection: 'reviews',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'review-appeals-initial-history',
    collection: 'reviewAppeals',
    fileName: 'reviewAppealsInitial',
    context: { trustedReviewWorkflowSeed: true },
    reqUserStableId: 'seed-platform-admin',
    atomicGroup: 'review-moderation-history',
    upsertPolicy: { reconcileByUniqueFields: ['review'], skipIfVersionMatches: true },
    mapping: [
      {
        sourceField: 'reviewStableId',
        targetField: 'review',
        collection: 'reviews',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'review-moderations-final-state',
    collection: 'reviews',
    fileName: 'reviewModerations',
    reqUserStableId: 'seed-platform-admin',
    atomicGroup: 'review-moderation-history',
    upsertPolicy: { skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'moderatedByStableId',
        targetField: 'moderatedBy',
        collection: 'platformStaff',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'review-appeals-final-state',
    collection: 'reviewAppeals',
    fileName: 'reviewAppeals',
    context: { trustedReviewWorkflowSeed: true },
    reqUserStableId: 'seed-platform-admin',
    atomicGroup: 'review-moderation-history',
    upsertPolicy: { reconcileByUniqueFields: ['review'], skipIfCurrentMatches: true },
    mapping: [
      {
        sourceField: 'reviewStableId',
        targetField: 'review',
        collection: 'reviews',
        required: true,
      },
    ],
  },
  {
    kind: 'collection',
    name: 'favorite-clinics',
    collection: 'favoriteclinics',
    fileName: 'favoriteClinics',
    mapping: [
      {
        sourceField: 'patientStableId',
        targetField: 'patient',
        collection: 'patients',
        required: true,
      },
      {
        sourceField: 'clinicStableId',
        targetField: 'clinic',
        collection: 'clinics',
        required: true,
      },
    ],
  },
]
