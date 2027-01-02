import type { PublicPairRead } from '@/features/clinicPairs/eligibility'
import type { Payload, Where } from 'payload'
import type { UiCopyLocale } from '@/i18n/requestLocale'

import type {
  Accreditation,
  City,
  Clinic,
  Clinictreatment,
  Doctor,
  Doctorspecialty,
  Review,
  ReviewResponse,
} from '@/payload-types'
import { clinicReviewPageSize } from '@/features/clinicDetail/contracts'
import { buildPublicReviewWhere } from '@/collections/reviews/publicProjection'
import type { DoctorTreatmentAssignment } from './types'

const QUERY_PAGE_SIZE = 500
const QUERY_CHUNK_SIZE = 200

type PagedDocs<T> = {
  docs: T[]
  hasNextPage: boolean
}

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length === 0) return []

  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size))
  }

  return chunks
}

function extractRelationId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value

  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  if (value && typeof value === 'object' && 'id' in value) {
    const relation = value as { id?: unknown }
    return extractRelationId(relation.id)
  }

  return null
}

async function collectAllPages<T>(fetchPage: (page: number) => Promise<PagedDocs<T>>): Promise<T[]> {
  const docs: T[] = []
  let page = 1

  while (true) {
    const result = await fetchPage(page)
    docs.push(...result.docs)

    if (!result.hasNextPage) break
    page += 1
  }

  return docs
}

export async function findClinicBySlug(
  payload: Payload,
  slug: string,
  draft: boolean,
  locale: UiCopyLocale,
): Promise<Clinic | null> {
  const result = await payload.find({
    collection: 'clinics',
    depth: 2,
    limit: 1,
    pagination: false,
    overrideAccess: draft,
    locale,
    fallbackLocale: false,
    where: {
      slug: {
        equals: slug,
      },
    },
    select: {
      galleryEntries: false,
    },
  })

  const clinic = result.docs[0] as Clinic | undefined
  if (!clinic) return null

  if (!draft && clinic.status !== 'approved') {
    return null
  }

  return clinic
}

export async function findClinicTreatmentsByClinicId(
  payload: Payload,
  clinicId: number,
  locale: UiCopyLocale,
  publicPairRead: PublicPairRead,
): Promise<Clinictreatment[]> {
  return collectAllPages<Clinictreatment>(async (page) => {
    const result = await payload.find({
      collection: 'clinictreatments',
      context: { publicPairRead },
      locale,
      fallbackLocale: false,
      depth: 2,
      page,
      limit: QUERY_PAGE_SIZE,
      pagination: true,
      overrideAccess: false,
      where: {
        and: [
          {
            clinic: {
              equals: clinicId,
            },
          },
          {
            active: {
              equals: true,
            },
          },
        ],
      },
      select: {
        id: true,
        active: true,
        offerDetails: true,
        price: true,
        clinic: true,
        treatment: true,
        updatedAt: true,
      },
    })

    return {
      docs: result.docs as Clinictreatment[],
      hasNextPage: result.hasNextPage,
    }
  })
}

export async function findDoctorsByClinicId(
  payload: Payload,
  clinicId: number,
  locale: UiCopyLocale,
  publicPairRead: PublicPairRead,
): Promise<Doctor[]> {
  return collectAllPages<Doctor>(async (page) => {
    const result = await payload.find({
      collection: 'doctors',
      context: { publicPairRead },
      locale,
      fallbackLocale: false,
      depth: 0,
      page,
      limit: QUERY_PAGE_SIZE,
      pagination: true,
      overrideAccess: false,
      where: {
        and: [
          {
            clinic: {
              equals: clinicId,
            },
          },
          {
            active: {
              equals: true,
            },
          },
        ],
      },
      select: {
        id: true,
        active: true,
        fullName: true,
        title: true,
        firstName: true,
        lastName: true,
        gender: true,
        averageRating: true,
        biography: true,
        localizedBiography: true,
        profileImage: true,
        clinic: true,
        qualifications: true,
        qualificationTranslations: true,
        experienceYears: true,
        languages: true,
        updatedAt: true,
      },
    })

    return {
      docs: result.docs as Doctor[],
      hasNextPage: result.hasNextPage,
    }
  })
}

export async function findDoctorSpecialtiesByDoctorIds(
  payload: Payload,
  doctorIds: number[],
  locale: UiCopyLocale,
  publicPairRead: PublicPairRead,
): Promise<Doctorspecialty[]> {
  if (doctorIds.length === 0) return []

  const allDocs: Doctorspecialty[] = []
  const doctorIdChunks = chunkArray(doctorIds, QUERY_CHUNK_SIZE)

  for (const doctorIdChunk of doctorIdChunks) {
    const chunkDocs = await collectAllPages<Doctorspecialty>(async (page) => {
      const result = await payload.find({
        collection: 'doctorspecialties',
        context: { publicPairRead },
        locale,
        fallbackLocale: false,
        depth: 2,
        page,
        limit: QUERY_PAGE_SIZE,
        pagination: true,
        overrideAccess: false,
        where: {
          doctor: {
            in: doctorIdChunk,
          },
        },
        select: {
          id: true,
          doctor: true,
          medicalSpecialty: true,
          specializationLevel: true,
          updatedAt: true,
        },
      })

      return {
        docs: result.docs as Doctorspecialty[],
        hasNextPage: result.hasNextPage,
      }
    })

    allDocs.push(...chunkDocs)
  }

  return allDocs
}

export async function findDoctorTreatmentAssignments(
  payload: Payload,
  doctorIds: number[],
  publicPairRead: PublicPairRead,
): Promise<DoctorTreatmentAssignment[]> {
  const assignments: DoctorTreatmentAssignment[] = []

  for (const chunk of chunkArray(doctorIds, QUERY_CHUNK_SIZE)) {
    const docs = await collectAllPages<DoctorTreatmentAssignment>((page) =>
      payload.find({
        collection: 'doctortreatments',
        context: { publicPairRead },
        depth: 0,
        page,
        limit: QUERY_PAGE_SIZE,
        sort: 'id',
        overrideAccess: false,
        where: { doctor: { in: chunk } },
        select: { doctor: true, treatment: true, updatedAt: true },
      }),
    )
    assignments.push(...docs)
  }

  return assignments
}

export async function findApprovedClinicReviewsByClinicId(
  payload: Payload,
  clinicId: number,
  { page = 1, filters = [], sort = 'newest' }: { page?: number; filters?: Where[]; sort?: string } = {},
) {
  const order = ['-reviewDate', '-id']
  if (sort === 'highest' || sort === 'lowest') order.unshift(sort === 'highest' ? '-starRating' : 'starRating')
  const result = await payload.find({
    collection: 'reviews',
    depth: 0,
    limit: clinicReviewPageSize,
    page,
    pagination: true,
    overrideAccess: true,
    sort: order,
    where: buildPublicReviewWhere({ clinic: { equals: clinicId } }, ...filters),
    select: {
      id: true,
      status: true,
      reviewDate: true,
      updatedAt: true,
      starRating: true,
      comment: true,
      publicMeasure: true,
      publicComment: true,
      publicNotice: true,
      withdrawalState: true,
      publicAuthorName: true,
      clinic: true,
      doctor: true,
      treatment: true,
    },
  })

  return { docs: result.docs as Review[], totalDocs: result.totalDocs }
}

export async function findPublicReviewResponsesByReviewIds(
  payload: Payload,
  reviewIds: number[],
): Promise<ReviewResponse[]> {
  if (reviewIds.length === 0) return []

  const allDocs: ReviewResponse[] = []
  const reviewIdChunks = chunkArray(reviewIds, QUERY_CHUNK_SIZE)

  for (const reviewIdChunk of reviewIdChunks) {
    const chunkDocs = await collectAllPages<ReviewResponse>(async (page) => {
      const result = await payload.find({
        collection: 'reviewResponses',
        depth: 0,
        page,
        limit: QUERY_PAGE_SIZE,
        pagination: true,
        overrideAccess: false,
        where: {
          and: [
            {
              review: {
                in: reviewIdChunk,
              },
            },
            {
              'publishedResponse.body': {
                exists: true,
              },
            },
            {
              'publishedResponse.isBlocked': {
                not_equals: true,
              },
            },
          ],
        },
        select: {
          id: true,
          review: true,
          publishedResponse: true,
        },
      })

      return {
        docs: result.docs as ReviewResponse[],
        hasNextPage: result.hasNextPage,
      }
    })

    allDocs.push(...chunkDocs)
  }

  return allDocs
}

export async function readClinicReviewSummary(payload: Payload, clinicId: number) {
  const doctorReviewCounts = new Map<number, number>()
  const reviewPairs = new Map<number, Set<number>>()
  let page = 1

  while (true) {
    const result = await payload.find({
      collection: 'reviews',
      depth: 0,
      page,
      limit: QUERY_PAGE_SIZE,
      sort: 'id',
      pagination: true,
      overrideAccess: true,
      where: buildPublicReviewWhere({ clinic: { equals: clinicId } }),
      select: { doctor: true, treatment: true, publicMeasure: true },
    })

    for (const review of result.docs) {
      const doctorId = extractRelationId(review.doctor)
      if (doctorId === null) continue
      doctorReviewCounts.set(doctorId, (doctorReviewCounts.get(doctorId) ?? 0) + 1)
      if (review.publicMeasure !== 'none' && review.publicMeasure !== 'context') continue
      const treatmentId = extractRelationId(review.treatment)
      if (treatmentId === null) continue
      const doctors = reviewPairs.get(treatmentId) ?? new Set<number>()
      doctors.add(doctorId)
      reviewPairs.set(treatmentId, doctors)
    }

    if (!result.hasNextPage) return { doctorReviewCounts, reviewPairs }
    page++
  }
}

export async function findAccreditationsByIds(payload: Payload, accreditationIds: number[]): Promise<Accreditation[]> {
  if (accreditationIds.length === 0) return []

  const allDocs: Accreditation[] = []
  const accreditationChunks = chunkArray(accreditationIds, QUERY_CHUNK_SIZE)

  for (const accreditationChunk of accreditationChunks) {
    const chunkDocs = await collectAllPages<Accreditation>(async (page) => {
      const result = await payload.find({
        collection: 'accreditation',
        depth: 0,
        page,
        limit: QUERY_PAGE_SIZE,
        pagination: true,
        overrideAccess: false,
        where: {
          id: {
            in: accreditationChunk,
          },
        },
        select: {
          id: true,
          name: true,
          updatedAt: true,
        },
      })

      return {
        docs: result.docs as Accreditation[],
        hasNextPage: result.hasNextPage,
      }
    })

    allDocs.push(...chunkDocs)
  }

  return allDocs
}

export async function findCitiesByIds(payload: Payload, cityIds: number[], locale: UiCopyLocale): Promise<City[]> {
  if (cityIds.length === 0) return []

  const allDocs: City[] = []
  const cityChunks = chunkArray(cityIds, QUERY_CHUNK_SIZE)

  for (const cityChunk of cityChunks) {
    const chunkDocs = await collectAllPages<City>(async (page) => {
      const result = await payload.find({
        collection: 'cities',
        depth: 0,
        page,
        limit: QUERY_PAGE_SIZE,
        pagination: true,
        overrideAccess: false,
        locale,
        fallbackLocale: false,
        where: {
          id: {
            in: cityChunk,
          },
        },
        select: {
          id: true,
          name: true,
          displayName: true,
          updatedAt: true,
        },
      })

      return {
        docs: result.docs as City[],
        hasNextPage: result.hasNextPage,
      }
    })

    allDocs.push(...chunkDocs)
  }

  return allDocs
}
