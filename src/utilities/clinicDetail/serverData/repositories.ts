import type { Payload } from 'payload'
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
    // Keep the disabled before-and-after relationship out of public and preview product reads.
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
): Promise<Clinictreatment[]> {
  return collectAllPages<Clinictreatment>(async (page) => {
    const result = await payload.find({
      collection: 'clinictreatments',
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
): Promise<Doctor[]> {
  return collectAllPages<Doctor>(async (page) => {
    const result = await payload.find({
      collection: 'doctors',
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
): Promise<Doctorspecialty[]> {
  if (doctorIds.length === 0) return []

  const allDocs: Doctorspecialty[] = []
  const doctorIdChunks = chunkArray(doctorIds, QUERY_CHUNK_SIZE)

  for (const doctorIdChunk of doctorIdChunks) {
    const chunkDocs = await collectAllPages<Doctorspecialty>(async (page) => {
      const result = await payload.find({
        collection: 'doctorspecialties',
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
): Promise<DoctorTreatmentAssignment[]> {
  const assignments: DoctorTreatmentAssignment[] = []

  for (const chunk of chunkArray(doctorIds, QUERY_CHUNK_SIZE)) {
    const docs = await collectAllPages<DoctorTreatmentAssignment>((page) =>
      payload.find({
        collection: 'doctortreatments',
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

export async function countApprovedClinicReviews(payload: Payload, clinicId: number): Promise<number> {
  const result = await payload.find({
    collection: 'reviews',
    depth: 0,
    limit: 1,
    page: 1,
    pagination: true,
    // Trusted server query: field access intentionally hides withdrawal audit state from public REST,
    // while this repository applies the complete public predicate before returning a scalar count.
    overrideAccess: true,
    where: buildPublicReviewWhere({ clinic: { equals: clinicId } }),
  })

  return result.totalDocs
}

export async function findApprovedClinicReviewsByClinicId(
  payload: Payload,
  clinicId: number,
  limit = 16,
): Promise<Review[]> {
  const result = await payload.find({
    collection: 'reviews',
    depth: 0,
    limit,
    page: 1,
    pagination: true,
    // Trusted server query: the public predicate and downstream mapper are the output boundary.
    overrideAccess: true,
    sort: '-reviewDate',
    where: buildPublicReviewWhere({ clinic: { equals: clinicId } }),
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

  return result.docs as Review[]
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

export async function countApprovedDoctorReviews(payload: Payload, doctorIds: number[]): Promise<Map<number, number>> {
  const countsByDoctorId = new Map<number, number>()
  if (doctorIds.length === 0) return countsByDoctorId

  const doctorIdChunks = chunkArray(doctorIds, QUERY_CHUNK_SIZE)

  for (const doctorIdChunk of doctorIdChunks) {
    const chunkReviews = await collectAllPages<Review>(async (page) => {
      const result = await payload.find({
        collection: 'reviews',
        depth: 0,
        page,
        limit: QUERY_PAGE_SIZE,
        pagination: true,
        // Trusted server query: only doctor ids from rows matching the complete public predicate leave this function.
        overrideAccess: true,
        where: buildPublicReviewWhere({ doctor: { in: doctorIdChunk } }),
        select: {
          doctor: true,
        },
      })

      return {
        docs: result.docs as Review[],
        hasNextPage: result.hasNextPage,
      }
    })

    for (const review of chunkReviews) {
      const doctorId = extractRelationId(review.doctor)
      if (!doctorId) continue

      const currentCount = countsByDoctorId.get(doctorId) ?? 0
      countsByDoctorId.set(doctorId, currentCount + 1)
    }
  }

  return countsByDoctorId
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
