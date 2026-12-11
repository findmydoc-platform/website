import { createHash } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { copyCommitPattern, copyLocales } from '@/features/uiCopy/author/contract'
import { findCopyRecord, appendCopyRecordOnce, pilotLabelPair } from '@/features/uiCopy/author/drafts'
import { catalogDigests, originalLabelsForCopyEdit } from '@/features/uiCopy/author/prepare'
import { resetSubmitKey } from '@/features/uiCopy/usage/passwordRecovery'
import { readCopyDraftBase } from '@/features/uiCopy/author/base'
import { teamCopyReviewPath } from './contract'

const commit = z.string().regex(copyCommitPattern)
const digests = z.object({ de: z.string(), en: z.string() })
const handoffSchema = z.object({
  baseCommit: commit,
  baseSource: z.enum(['preview', 'production']).optional(),
  label: z.string(),
  labels: pilotLabelPair.optional(),
  digests: digests.optional(),
})
const reviewChange = z.object({
  key: z.string().optional(),
  label: z.string(),
  locale: z.enum(copyLocales),
  before: z.string(),
  after: z.string(),
})
const reviewSchema = z.object({
  commit,
  pull: z.int().positive(),
  before: z.string().optional(),
  after: z.string().optional(),
  changes: z.array(reviewChange).optional(),
  digests,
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
      review.changes ??
      (review.before !== undefined && review.after !== undefined && review.before !== review.after
        ? [{ label: 'Password reset button', before: review.before, after: review.after }]
        : []),
  }
}

export async function reviewCopyChanges(
  draft: string,
  handoff: z.infer<typeof handoffSchema>,
  files: { de: string; en: string },
) {
  if (handoff.digests) {
    const actual = catalogDigests(files)
    if (handoff.digests.de !== actual.de || handoff.digests.en !== actual.en) return null
    const changes = []
    for (const locale of copyLocales) {
      const base = await readCopyDraftBase(draft, handoff, locale)
      const reviewed: unknown = JSON.parse(files[locale])
      changes.push(...messageChanges(base, reviewed, locale))
    }
    return { changes }
  }

  const original = await originalLabelsForCopyEdit(draft, handoff, handoff.label, files, handoff.labels)
  if (!original) return null
  if (!handoff.labels) return { before: original.de, after: handoff.label }
  const labels = handoff.labels
  const changes = copyLocales
    .filter((locale) => original[locale] !== labels[locale])
    .map((locale) => ({
      label: 'Password reset button',
      locale,
      before: original[locale],
      after: labels[locale],
    }))
  return { before: original.de, after: labels.de, changes }
}

function messageChanges(
  before: unknown,
  after: unknown,
  locale: (typeof copyLocales)[number],
  key = '',
): z.infer<typeof reviewChange>[] {
  if (before === after) return []
  if (typeof before === 'string' && typeof after === 'string') {
    return [{ key, label: key === resetSubmitKey ? 'Password reset button' : key, locale, before, after }]
  }
  if (before && typeof before === 'object' && after && typeof after === 'object') {
    const candidate = after as Record<string, unknown>
    return Object.entries(before).flatMap(([name, value]) =>
      messageChanges(value, candidate[name], locale, key ? `${key}.${name}` : name),
    )
  }
  return []
}

export function contentDigest(text: string) {
  return createHash('sha256').update(text).digest('hex')
}
