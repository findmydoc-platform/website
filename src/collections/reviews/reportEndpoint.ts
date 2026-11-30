import type { PayloadHandler, PayloadRequest, Where } from 'payload'
import { z } from 'zod'

import { isPatient } from '@/access/isPatient'
import { runReviewCommandTransaction } from './commandTransaction'
import { buildPublicReviewWhere, projectVisiblePublicReviewText } from './publicProjection'

const reportInput = z.object({ reason: z.string().trim().min(1).max(2000) }).strict()
const privateHeaders = { 'Cache-Control': 'private, no-store' }
const REPORT_WINDOW_SECONDS = 15 * 60
const REPORT_WINDOW_LIMIT = 10

function rejected(code: string, status: number) {
  return Response.json({ error: { code } }, { status, headers: privateHeaders })
}

function accepted(status: 200 | 201) {
  return Response.json({ data: { status: 'received' } }, { status, headers: privateHeaders })
}

async function reportExists(req: PayloadRequest, where: Where): Promise<boolean> {
  const { docs } = await req.payload.find({
    collection: 'reviewReports',
    where,
    req,
    depth: 0,
    limit: 1,
    pagination: false,
    select: { status: true },
    trash: true,
    overrideAccess: true,
  })
  return docs.length > 0
}

export const reviewReportPostHandler: PayloadHandler = async (req) => {
  if (!req.user) return rejected('UNAUTHORIZED', 401)
  if (!isPatient({ req })) return rejected('FORBIDDEN', 403)

  const rawId: unknown = req.routeParams?.id
  if (typeof rawId !== 'string' || !/^[1-9]\d{0,9}$/.test(rawId)) return rejected('NOT_FOUND', 404)
  const reviewId = Number(rawId)
  if (reviewId > 2_147_483_647) return rejected('NOT_FOUND', 404)

  if (req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return rejected('INVALID_INPUT', 400)
  }
  const parsed = reportInput.safeParse(await req.json?.().catch(() => undefined))
  if (!parsed.success) return rejected('INVALID_INPUT', 400)

  const reporter = req.user.id
  const where: Where = { review: { equals: reviewId }, reporter: { equals: reporter } }
  let attemptedCreate = false

  try {
    return await runReviewCommandTransaction(req, async () => {
      attemptedCreate = false
      const {
        docs: [review],
      } = await req.payload.find({
        collection: 'reviews',
        where: buildPublicReviewWhere({ id: { equals: reviewId } }),
        depth: 0,
        limit: 1,
        pagination: false,
        overrideAccess: true,
        req,
      })
      if (!review || projectVisiblePublicReviewText(review)?.kind !== 'text') return rejected('NOT_FOUND', 404)

      const clinic = await req.payload.findByID({
        collection: 'clinics',
        id: typeof review.clinic === 'object' ? review.clinic.id : review.clinic,
        depth: 0,
        disableErrors: true,
        overrideAccess: false,
        req,
      })
      if (clinic?.status !== 'approved') return rejected('NOT_FOUND', 404)
      if (await reportExists(req, where)) return accepted(200)

      const { totalDocs: recentReports } = await req.payload.count({
        collection: 'reviewReports',
        where: {
          reporter: { equals: reporter },
          createdAt: { greater_than_equal: new Date(Date.now() - REPORT_WINDOW_SECONDS * 1000).toISOString() },
        },
        trash: true,
        overrideAccess: true,
        req,
      })
      if (recentReports >= REPORT_WINDOW_LIMIT) {
        return Response.json(
          { error: { code: 'RATE_LIMITED' } },
          { status: 429, headers: { ...privateHeaders, 'Retry-After': String(REPORT_WINDOW_SECONDS) } },
        )
      }

      attemptedCreate = true
      await req.payload.create({
        collection: 'reviewReports',
        data: { review: reviewId, reporter, reason: parsed.data.reason, status: 'pending' },
        depth: 0,
        overrideAccess: true,
        req,
      })
      return accepted(201)
    })
  } catch {
    // The unique index arbitrates concurrent submissions. Read only the receipt identity after rollback.
    if (attemptedCreate && (await reportExists(req, where).catch(() => false))) return accepted(200)
    req.payload.logger.error({ event: 'review_report.submission_failed' }, 'Review report submission failed')
    return rejected('UNAVAILABLE', 503)
  }
}
