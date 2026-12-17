import type { PayloadRequest, Where } from 'payload'
import { z } from 'zod'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import {
  buildPublicReviewWhere,
  canShowPublicReviewReferences,
  projectVisiblePublicReviewContent,
  projectVisiblePublicReviewResponse,
} from '@/collections/reviews/publicProjection'
import { taskId, taskPagination } from './taskInputs'
import { defineTaskAction, defineTaskTool, type TaskGrantSection } from './taskTools'

export const reviewSearchGrantSection = {
  name: 'reviewSearch',
  label: 'Review search',
  description: 'Read reviews and see what is published on the website.',
  grants: {
    read: { label: 'Search reviews', description: 'Read review status and their public website content.' },
  },
} satisfies TaskGrantSection

const searchInput = z.strictObject({
  reviewId: taskId.optional(),
  clinicId: taskId.optional(),
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
  ...taskPagination,
})

type SearchInput = z.output<typeof searchInput>

function searchWhere({ reviewId, clinicId, status }: SearchInput): Where {
  return {
    ...(reviewId === undefined ? {} : { id: { equals: reviewId } }),
    ...(clinicId === undefined ? {} : { clinic: { equals: clinicId } }),
    ...(status === undefined ? {} : { status: { equals: status } }),
  }
}

async function projectPublicReviews(req: PayloadRequest, reviews: readonly { id: number; clinic?: number | null }[]) {
  const projection = new Map<
    number,
    NonNullable<ReturnType<typeof projectVisiblePublicReviewContent>> & {
      doctor?: { id: string }
      treatment?: { id: string }
      response?: ReturnType<typeof projectVisiblePublicReviewResponse>
    }
  >()
  const clinicIds = [...new Set(reviews.flatMap(({ clinic }) => (clinic == null ? [] : [clinic])))]
  if (!clinicIds.length) return projection

  const read = { depth: 0, overrideAccess: false, req, pagination: false } as const
  const clinics = await req.payload.find({
    ...read,
    collection: 'clinics',
    limit: clinicIds.length,
    where: { id: { in: clinicIds }, status: { equals: 'approved' } },
    select: { slug: true },
  })
  const publishedClinicIds = clinics.docs
    .filter(({ slug }) => typeof slug === 'string' && slug.trim())
    .map(({ id }) => id)
  if (!publishedClinicIds.length) return projection

  const candidates = await req.payload.find({
    ...read,
    collection: 'reviews',
    limit: reviews.length,
    where: buildPublicReviewWhere({ id: { in: reviews.map(({ id }) => id) } }, { clinic: { in: publishedClinicIds } }),
    select: {
      clinic: true,
      reviewDate: true,
      doctor: true,
      treatment: true,
      comment: true,
      publicComment: true,
      publicMeasure: true,
      publicNotice: true,
    },
  })
  const visible = candidates.docs.flatMap((review) => {
    const publicContent = projectVisiblePublicReviewContent(review)
    return publicContent
      ? [
          {
            review,
            publicContent,
            clinicId: relationId(review.clinic),
            doctorId: relationId(review.doctor),
            treatmentId: relationId(review.treatment),
          },
        ]
      : []
  })
  const referable = visible.filter(({ publicContent }) => canShowPublicReviewReferences(publicContent))
  const doctorIds = [...new Set(referable.flatMap(({ doctorId }) => (doctorId == null ? [] : [doctorId])))]
  const treatmentPairs = referable.flatMap(({ clinicId, treatmentId }) =>
    treatmentId == null || clinicId == null
      ? []
      : [{ treatment: { equals: treatmentId }, clinic: { equals: clinicId } }],
  )
  const responseReviewIds = visible
    .filter(({ publicContent }) => publicContent.kind === 'text')
    .map(({ review }) => review.id)
  const [doctors, offerings, responses] = await Promise.all([
    doctorIds.length
      ? req.payload
          .find({
            ...read,
            collection: 'doctors',
            limit: doctorIds.length,
            where: { id: { in: doctorIds }, active: { equals: true }, clinic: { in: publishedClinicIds } },
            select: { clinic: true },
          })
          .then(({ docs }) => docs)
      : [],
    treatmentPairs.length
      ? req.payload
          .find({
            ...read,
            collection: 'clinictreatments',
            limit: treatmentPairs.length,
            where: { active: { equals: true }, or: treatmentPairs },
            select: { clinic: true, treatment: true },
          })
          .then(({ docs }) => docs)
      : [],
    responseReviewIds.length
      ? req.payload
          .find({
            ...read,
            collection: 'reviewResponses',
            limit: responseReviewIds.length,
            where: { review: { in: responseReviewIds } },
            select: { review: true, publishedResponse: { body: true, approvedAt: true, isBlocked: true } },
          })
          .then(({ docs }) => docs)
      : [],
  ])

  const clinicByDoctor = new Map(doctors.map(({ id, clinic }) => [id, relationId(clinic)]))
  const publicOfferingPairs = new Set(
    offerings.map(({ clinic, treatment }) => `${relationId(clinic)}:${relationId(treatment)}`),
  )
  const responsesByReview = new Map(
    responses.map(({ review, publishedResponse }) => [relationId(review), publishedResponse]),
  )
  for (const { review, publicContent, clinicId, doctorId, treatmentId } of visible) {
    const permitsReferences = canShowPublicReviewReferences(publicContent)
    const doctor =
      permitsReferences && doctorId !== null && clinicId !== null && clinicByDoctor.get(doctorId) === clinicId
        ? { id: String(doctorId) }
        : undefined
    const treatment =
      permitsReferences && treatmentId !== null && publicOfferingPairs.has(`${clinicId}:${treatmentId}`)
        ? { id: String(treatmentId) }
        : undefined
    const response =
      publicContent.kind === 'text'
        ? projectVisiblePublicReviewResponse(review, responsesByReview.get(review.id))
        : undefined
    projection.set(review.id, {
      ...publicContent,
      ...(doctor ? { doctor } : {}),
      ...(treatment ? { treatment } : {}),
      ...(response ? { response } : {}),
    })
  }
  return projection
}

async function searchReviews(req: PayloadRequest, input: SearchInput) {
  const { docs, page, totalDocs, totalPages, hasNextPage } = await req.payload.find({
    collection: 'reviews',
    depth: 0,
    overrideAccess: false,
    req,
    page: input.page ?? 1,
    limit: input.limit ?? 20,
    sort: ['-reviewDate', 'id'],
    where: searchWhere(input),
    select: { clinic: true, status: true, reviewDate: true, starRating: true },
  })
  const publicReviews = await projectPublicReviews(
    req,
    docs.map(({ id, clinic }) => ({ id, clinic: relationId(clinic) })),
  )
  return {
    page,
    totalDocs,
    totalPages,
    hasNextPage,
    reviews: docs.map(({ id, clinic, status, reviewDate, starRating }) => {
      const publicReview = publicReviews.get(id)
      return {
        reviewId: id,
        clinicId: relationId(clinic),
        status,
        reviewDate,
        starRating,
        isPubliclyVisible: publicReview !== undefined,
        ...(publicReview ? { publicReview } : {}),
      }
    }),
  }
}

export const reviewSearchTool = defineTaskTool(
  'searchReviews',
  'Search reviews by review ID, clinic ID, or approval status to see their public website visibility.',
  defineTaskAction(['reviewSearch.read'], searchInput, searchReviews),
)
