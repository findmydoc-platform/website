import type { PayloadRequest } from 'payload'
import { isReviewPubliclyVisible } from '@/collections/reviews/publicProjection'
import type { Review } from '@/payload-types'

const displayFields = {
  status: true,
  publicMeasure: true,
  withdrawalState: true,
  deletedAt: true,
  starRating: true,
  publicAuthorName: true,
} as const

type ReviewSource = Pick<Review, 'clinic'> & Partial<Pick<Review, keyof typeof displayFields>>

export async function readClinicReviewNotificationProjections(
  req: PayloadRequest,
  reviewIds: string[],
  includeDisplay: boolean,
) {
  const ids = [...new Set(reviewIds)]
  const result = await req.payload.find({
    collection: 'reviews',
    overrideAccess: true,
    req,
    depth: 0,
    limit: ids.length,
    pagination: false,
    trash: true,
    select: { clinic: true, ...(includeDisplay ? displayFields : {}) },
    where: { id: { in: ids } },
  })
  const reviews = new Map<string, ReviewSource>(result.docs.map((review) => [String(review.id), review]))
  return (reviewId: string, clinicId: string) => {
    const source = reviews.get(reviewId)
    if (!source) return { visible: true } as const
    const sourceClinic = typeof source.clinic === 'object' ? source.clinic.id : source.clinic
    if (String(sourceClinic) !== clinicId) return { visible: false } as const
    if (!includeDisplay || !isReviewPubliclyVisible(source)) return { visible: true } as const
    return {
      visible: true,
      ...(Number.isInteger(source.starRating) ? { rating: source.starRating } : {}),
      ...(source.publicAuthorName?.trim() ? { displayName: source.publicAuthorName.trim() } : {}),
    } as const
  }
}
