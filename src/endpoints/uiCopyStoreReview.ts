import { isDeepStrictEqual } from 'node:util'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { claimCopyDraftSave, latestCopySave } from '@/features/uiCopy/author/drafts'
import { copyCommitPattern, draftIdPattern } from '@/features/uiCopy/author/contract'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import { expiredCopyArtifact, registerCopyArtifact } from '@/features/uiCopy/delivery/retention'
import {
  contentDigest,
  reviewCopyChanges,
  readCopyReview,
  readReviewHandoff,
  recordCopyReview,
  reviewResponse,
} from '@/features/uiCopy/review/receipts'
import { storeApprovedCatalog } from '@/globals/UiCopyDelivery/catalog'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'

const issuer = 'https://token.actions.githubusercontent.com'
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))
const repository = 'findmydoc-platform/ui-copy'
const main = 'refs/heads/main'
const candidate = z.strictObject({
  draft: z.string().regex(draftIdPattern),
  pull: z.int().positive(),
  commit: z.string().regex(copyCommitPattern),
  files: z.strictObject({ de: z.string().max(400_000), en: z.string().max(400_000) }),
})

async function trustedSubmission(req: PayloadRequest) {
  const token = req.headers.get('authorization')?.match(/^GitHubOIDC (\S+)$/)?.[1]
  const pin = process.env.UI_COPY_REVIEW_WORKFLOW_SHA
  const actor = process.env.UI_COPY_REVIEW_ACTOR_ID
  if (!token || !pin || !copyCommitPattern.test(pin) || !actor || !/^[1-9]\d*$/.test(actor)) return 403
  const verified = await jwtVerify(token, keys, {
    algorithms: ['RS256'],
    issuer,
    subject: 'repo:findmydoc-platform@182466520/ui-copy@1463808616:ref:' + main,
    requiredClaims: ['exp', 'iat', 'aud'],
    maxTokenAge: '5m',
  }).catch(() => null)
  const claims = verified?.payload
  if (
    !claims ||
    claims.repository !== repository ||
    claims.repository_id !== '1463808616' ||
    claims.repository_owner_id !== '182466520' ||
    claims.ref !== main ||
    claims.environment !== undefined ||
    claims.event_name !== 'workflow_dispatch' ||
    claims.actor_id !== actor ||
    claims.workflow_ref !== repository + '/.github/workflows/prepare-website-review.yml@' + main ||
    claims.job_workflow_ref !== repository + '/.github/workflows/store-website-review.yml@' + pin ||
    claims.job_workflow_sha !== pin
  )
    return 403

  const result = candidate.safeParse(await req.json?.().catch(() => undefined))
  if (!result.success) return 400
  const {
    draft,
    pull,
    commit,
    files: { de, en },
  } = result.data
  const audience =
    'findmydoc:ui-copy:store-review:' + contentDigest(JSON.stringify({ draft, pull, commit, files: { de, en } }))
  return claims.aud === audience ? result.data : 403
}

const noStore = { 'Cache-Control': 'private, no-store' }
const failure = (status: number) => new Response(null, { status, headers: noStore })

export async function storeUiCopyReview(req: PayloadRequest) {
  if (!runtimePilotEnabled()) return failure(403)
  const submission = await trustedSubmission(req)
  if (typeof submission === 'number') return failure(submission)
  const { draft, pull, commit, files } = submission
  try {
    const handoff = await readReviewHandoff(req, draft, commit)
    if (!handoff) return failure(409)
    const release = await claimCopyDraftSave(req, draft)
    if (!release) return failure(503)
    try {
      const current = await latestCopySave(req, draft)
      if (
        current?.commit !== commit ||
        current.label !== handoff.label ||
        !isDeepStrictEqual(current.labels, handoff.labels) ||
        !isDeepStrictEqual(current.digests, handoff.digests)
      ) {
        return failure(409)
      }
      const changes = await reviewCopyChanges(draft, handoff, files)
      if (!changes) return failure(422)
      const review = {
        commit,
        pull,
        ...changes,
        digests: { de: contentDigest(files.de), en: contentDigest(files.en) },
      }
      return (
        (await withUiCopyDeliveryGuard(req, async () => {
          if (await expiredCopyArtifact(req, { commit })) return failure(410)
          const existing = await readCopyReview(req, draft, commit)
          if (existing && !isDeepStrictEqual(existing, review)) return failure(409)
          await registerCopyArtifact(req, { commit, review: { draft, pull } })
          if ((await storeApprovedCatalog(commit, files)) === 'conflict') return failure(409)
          if (!existing && !(await recordCopyReview(req, draft, review))) return failure(409)
          return Response.json(reviewResponse(draft, review), { headers: noStore })
        })) ?? failure(503)
      )
    } finally {
      await release()
    }
  } catch {
    return failure(503)
  }
}
