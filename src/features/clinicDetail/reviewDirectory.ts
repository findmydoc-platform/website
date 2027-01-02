import { z } from 'zod'

import type { ClinicReviewPage, LoadClinicReviews } from './contracts'

const reviewBase = z.object({
  id: z.string(),
  reviewDate: z.string(),
  authorName: z.string().optional(),
  ratingValue: z.number(),
})

const reviewReference = z.object({ id: z.string(), publicName: z.string().optional() })

const review = z.discriminatedUnion('kind', [
  reviewBase.extend({
    kind: z.literal('text'),
    comment: z.string(),
    notice: z
      .discriminatedUnion('kind', [
        z.object({ kind: z.literal('context'), text: z.string() }),
        z.object({ kind: z.literal('redaction') }),
      ])
      .optional(),
    doctor: reviewReference.optional(),
    treatment: reviewReference.optional(),
    response: z.object({ body: z.string(), clinicName: z.string(), approvedAt: z.string() }).optional(),
  }),
  reviewBase.extend({ kind: z.literal('placeholder') }),
])

const reviewPage = z.object({
  items: z.array(review),
  page: z.int(),
  totalCount: z.int(),
}) satisfies z.ZodType<ClinicReviewPage>

export const loadClinicReviews =
  (profilePath: string): LoadClinicReviews =>
  async (request, signal) => {
    const response = await fetch(`${profilePath}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      cache: 'no-store',
      signal,
    })
    if (!response.ok) throw new Error('Review directory unavailable.')
    const data: unknown = await response.json()
    const result = reviewPage.safeParse(data)
    if (!result.success) throw new Error('Invalid review page.')
    return result.data
  }
