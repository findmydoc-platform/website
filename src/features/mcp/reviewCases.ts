import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import { getServerSideURL } from '@/utilities/getURL'
import { taskPagination } from './taskInputs'
import { defineTaskAction, defineTaskTool, type TaskGrantSection } from './taskTools'

export const reviewCasesGrantSection = {
  name: 'reviewCases',
  label: 'Review cases',
  description: 'Read case summaries and open them in the protected moderation area.',
  grants: {
    read: {
      label: 'List review cases',
      description: 'Read case numbers, statuses, clinics, and structured categories.',
    },
  },
} satisfies TaskGrantSection

const listInput = z.strictObject({
  kind: z.enum(['patientReport', 'clinicAppeal', 'clinicResponse']),
  ...taskPagination,
})

type ListInput = z.output<typeof listInput>

async function readCasePage(req: PayloadRequest, input: ListInput) {
  const options = {
    depth: 0,
    overrideAccess: false,
    req,
    page: input.page ?? 1,
    limit: input.limit ?? 20,
    sort: '-id',
  } as const

  switch (input.kind) {
    case 'patientReport': {
      const collection = 'reviewReports'
      const { docs, ...pagination } = await req.payload.find({
        ...options,
        collection,
        select: { review: true, status: true },
      })
      const reviewIds = [...new Set(docs.map(({ review }) => relationId(review)).filter((id) => id !== null))]
      const reviews = reviewIds.length
        ? await req.payload.find({
            collection: 'reviews',
            depth: 0,
            overrideAccess: false,
            req,
            limit: reviewIds.length,
            pagination: false,
            where: { id: { in: reviewIds } },
            select: { clinic: true },
          })
        : { docs: [] }
      const clinicByReview = new Map(reviews.docs.map(({ id, clinic }) => [id, relationId(clinic)]))
      return {
        ...pagination,
        collection,
        cases: docs.map(({ id, review, status }) => {
          const reviewId = relationId(review)
          return {
            caseNumber: id,
            status,
            clinicId: reviewId === null ? null : (clinicByReview.get(reviewId) ?? null),
          }
        }),
      }
    }
    case 'clinicAppeal': {
      const collection = 'reviewAppeals'
      const { docs, ...pagination } = await req.payload.find({
        ...options,
        collection,
        select: { clinic: true, reason: true, status: true },
      })
      return {
        ...pagination,
        collection,
        cases: docs.map(({ id, clinic, reason, status }) => ({
          caseNumber: id,
          status,
          clinicId: relationId(clinic),
          ...(reason ? { category: reason } : {}),
        })),
      }
    }
    case 'clinicResponse': {
      const collection = 'reviewResponses'
      const { docs, ...pagination } = await req.payload.find({
        ...options,
        collection,
        where: { moderationStatus: { equals: 'pending' } },
        select: { clinic: true, moderationStatus: true },
      })
      return {
        ...pagination,
        collection,
        cases: docs.map(({ id, clinic, moderationStatus }) => ({
          caseNumber: id,
          status: moderationStatus,
          clinicId: relationId(clinic),
        })),
      }
    }
  }
}

async function listReviewCases(req: PayloadRequest, input: ListInput) {
  const { cases, collection, page, totalDocs, totalPages, hasNextPage } = await readCasePage(req, input)
  const clinicIds = [...new Set(cases.map(({ clinicId }) => clinicId).filter((id) => id !== null))]
  const clinics = clinicIds.length
    ? await req.payload.find({
        collection: 'clinics',
        depth: 0,
        overrideAccess: false,
        req,
        limit: clinicIds.length,
        pagination: false,
        where: { id: { in: clinicIds } },
        select: { name: true },
      })
    : { docs: [] }
  const clinicsById = new Map(clinics.docs.map(({ id, name }) => [id, { id, name }]))
  const origin = new URL(getServerSideURL()).origin
  const adminRoute = req.payload.config.routes.admin

  return {
    page,
    totalDocs,
    totalPages,
    hasNextPage,
    cases: cases.map(({ clinicId, ...metadata }) => ({
      ...metadata,
      kind: input.kind,
      clinic: clinicId === null ? null : (clinicsById.get(clinicId) ?? null),
      adminUrl: new URL(`${adminRoute}/collections/${collection}/${metadata.caseNumber}`, origin).href,
    })),
  }
}

export const reviewCasesTool = defineTaskTool(
  'listReviewCases',
  'List patient reports, clinic appeals, or clinic responses pending moderation with protected Admin links.',
  defineTaskAction(['reviewCases.read'], listInput, listReviewCases),
)
