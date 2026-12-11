import { createHash } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { copyCommitPattern } from '@/features/uiCopy/author/contract'
import { findCopyRecord, appendCopyRecordOnce } from '@/features/uiCopy/author/drafts'
import { teamCopyReviewPath } from './contract'

const commit = z.string().regex(copyCommitPattern)
const handoffSchema = z.object({ baseCommit: commit, label: z.string() })
const reviewSchema = z.object({
  commit,
  pull: z.int().positive(),
  before: z.string(),
  after: z.string(),
  digests: z.object({ de: z.string(), en: z.string() }),
})
type Review = z.infer<typeof reviewSchema>

const handoffKey = (draft: string, revision: string) => 'ui-copy-review-handoff:' + draft + ':' + revision
const reviewPrefix = (draft: string) => 'ui-copy-team-review:' + draft + ':'

export function requestReviewHandoff(
  req: PayloadRequest,
  draft: string,
  revision: string,
  handoff: z.infer<typeof handoffSchema>,
) {
  return appendCopyRecordOnce(req, handoffKey(draft, revision), handoff)
}

export async function readReviewHandoff(req: PayloadRequest, draft: string, revision: string) {
  const record = await findCopyRecord(req, handoffKey(draft, revision))
  return record ? handoffSchema.parse(record.data) : null
}

export async function readCopyReview(req: PayloadRequest, draft: string, revision?: string) {
  const prefix = reviewPrefix(draft)
  const record = revision ? await findCopyRecord(req, prefix + revision) : await findCopyRecord(req, prefix, 'like')
  return record?.key.startsWith(prefix) ? reviewSchema.parse(record.data) : null
}

export function recordCopyReview(req: PayloadRequest, draft: string, review: Review) {
  return appendCopyRecordOnce(req, reviewPrefix(draft) + review.commit, review)
}

export function reviewResponse(draft: string, review: Review) {
  return {
    commit: review.commit,
    url: teamCopyReviewPath(draft, review.commit),
    changes:
      review.before === review.after
        ? []
        : [{ label: 'Password reset button', before: review.before, after: review.after }],
  }
}

export function contentDigest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}
