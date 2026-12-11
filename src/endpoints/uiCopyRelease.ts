import { isDeepStrictEqual } from 'node:util'
import type { Endpoint, PayloadRequest } from 'payload'
import { z } from 'zod'

import { draftIdPattern } from '@/features/uiCopy/author/contract'
import { findCopyRecord } from '@/features/uiCopy/author/drafts'
import {
  authorizeCopyOperation,
  commitSha,
  digestHex,
  operationId,
  privateResponse,
} from '@/features/uiCopy/delivery/authorization'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import { recordActivatedCopy, setCopyRecord } from '@/features/uiCopy/delivery/records'
import { expiredCopyArtifact, registerCopyArtifact } from '@/features/uiCopy/delivery/retention'
import { contentDigest, readCopyReview } from '@/features/uiCopy/review/receipts'
import { readApprovedCatalogFiles } from '@/globals/UiCopyDelivery/catalog'
import { replaceDelivery } from '@/globals/UiCopyDelivery/config'
import { compatibleWithPreviewBuild } from './uiCopyPreviewContract'
import { executeRevalidationPlan, planRevalidation } from '@/utilities/cacheRevalidation'

const deliveryInput = z.strictObject({
  action: z.enum(['activate', 'rollback']),
  operationId,
  expectedActive: commitSha,
  expectedVersion: digestHex,
  draft: z.string().regex(draftIdPattern),
  pull: z.int().positive(),
  commit: commitSha,
  digests: z.strictObject({ de: digestHex, en: digestHex }),
})
const stateInput = z.strictObject({ operationId })
const references = z
  .object({
    activeCommit: commitSha,
    rollbackCommits: z.array(commitSha).max(3),
  })
  .refine(
    ({ activeCommit, rollbackCommits }) =>
      !rollbackCommits.includes(activeCommit) && new Set(rollbackCommits).size === rollbackCommits.length,
  )
const journalSchema = z.object({
  state: z.enum(['pending', 'completed']),
  request: deliveryInput,
  next: references,
})
type References = z.infer<typeof references>
type DeliveryInput = z.infer<typeof deliveryInput>
const journalKey = 'ui-copy-delivery:transition'
const operationReceiptKey = (id: string) => 'ui-copy-delivery:completed:' + id
const abortInput = z.strictObject({
  abandonedOperationId: operationId,
  expectedActive: commitSha,
})

async function currentDelivery(req: PayloadRequest) {
  const global = await req.payload.findGlobal({ slug: 'uiCopyDelivery', req, overrideAccess: true, depth: 0 })
  const current = references.parse({
    activeCommit: global.activeCommit,
    rollbackCommits: global.rollbackCommits ?? [],
  })
  const version = contentDigest(JSON.stringify({ ...current, updatedAt: global.updatedAt }))
  return { current, version }
}

async function readJournal(req: PayloadRequest) {
  const row = await findCopyRecord(req, journalKey)
  return row ? journalSchema.parse(row.data) : null
}

async function completedOperation(req: PayloadRequest, id: string) {
  const receipt = await findCopyRecord(req, operationReceiptKey(id))
  return receipt ? journalSchema.parse(receipt.data) : null
}

async function state(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'release', stateInput, () => 'state')
  if (authorized instanceof Response) return authorized
  if (authorized.input.operationId !== authorized.runId) return privateResponse(403)

  try {
    const { current, version } = await currentDelivery(req)
    const journal = await readJournal(req)
    if (journal?.state === 'pending' && journal.request.operationId !== authorized.runId) return privateResponse(409)
    const ownOperation = journal?.request.operationId === authorized.runId
    const completed =
      Boolean(await completedOperation(req, authorized.runId)) && !(ownOperation && journal.state === 'pending')
    return privateResponse(200, {
      ...current,
      version,
      pending:
        ownOperation && journal.state === 'pending' ? { expectedVersion: journal.request.expectedVersion } : null,
      completed,
    })
  } catch {
    return privateResponse(503)
  }
}

async function verifyCandidate(req: PayloadRequest, input: DeliveryInput) {
  if (await expiredCopyArtifact(req, { commit: input.commit })) return 410
  const review = await readCopyReview(req, input.draft, input.commit)
  if (
    review?.commit !== input.commit ||
    review.pull !== input.pull ||
    !isDeepStrictEqual(review.digests, input.digests)
  )
    return 409
  const files = await readApprovedCatalogFiles(input.commit)
  if (contentDigest(files.de) !== review.digests.de || contentDigest(files.en) !== review.digests.en) return 409
  return compatibleWithPreviewBuild(files) ? 200 : 422
}

function nextReferences(current: References, candidate: string): References {
  return {
    activeCommit: candidate,
    rollbackCommits: [current.activeCommit, ...current.rollbackCommits]
      .filter((commit) => commit !== candidate)
      .slice(0, 3),
  }
}

async function deliver(req: PayloadRequest, input: DeliveryInput) {
  const { current, version } = await currentDelivery(req)
  const completed = await completedOperation(req, input.operationId)
  const journal = await readJournal(req)
  if (completed) {
    if (!isDeepStrictEqual(completed.request, input) || !isDeepStrictEqual(current, completed.next)) {
      return privateResponse(409)
    }
    if (journal?.state === 'pending' && journal.request.operationId === input.operationId) {
      await setCopyRecord(req, journalKey, completed)
    }
    return privateResponse(200, current)
  }
  const retry = journal?.request.operationId === input.operationId
  if (retry && !isDeepStrictEqual(journal.request, input)) return privateResponse(409)
  if (!retry && journal?.state === 'pending') return privateResponse(409)

  const verify = await verifyCandidate(req, input)
  if (verify !== 200) return privateResponse(verify)
  const before = current.activeCommit === input.expectedActive && version === input.expectedVersion
  const saved = retry && isDeepStrictEqual(current, journal.next)
  if (!before && !saved) return privateResponse(409)
  if (
    before &&
    (input.commit === current.activeCommit ||
      (input.action === 'rollback' && !current.rollbackCommits.includes(input.commit)))
  )
    return privateResponse(409)

  const next = saved ? journal.next : nextReferences(current, input.commit)
  for (const commit of [current.activeCommit, ...current.rollbackCommits]) {
    await registerCopyArtifact(req, { commit })
  }
  await registerCopyArtifact(req, { commit: input.commit, review: { draft: input.draft, pull: input.pull } })
  if (before) {
    await setCopyRecord(req, journalKey, { state: 'pending', request: input, next })
    try {
      await replaceDelivery(req, input.expectedActive, next)
    } catch (error) {
      // If the update never committed, another authorized operation may proceed.
      const observed = await currentDelivery(req).catch(() => null)
      if (observed?.version === version) {
        const row = await findCopyRecord(req, journalKey)
        if (row) await req.payload.delete({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, id: row.id })
      }
      throw error
    }
  }

  const result = executeRevalidationPlan(
    planRevalidation({
      kind: 'global',
      global: 'uiCopyDelivery',
      operation: 'global-update',
      source: { kind: 'global-hook', id: 'uiCopyDelivery' },
      previousCommit: input.expectedActive,
      activeCommit: input.commit,
    }),
    { logger: req.payload.logger },
  )
  if (result.failures.length) return privateResponse(500, { ...next, error: 'revalidation_failed' })

  await recordActivatedCopy(req, input.commit, { pull: input.pull, draft: input.draft })
  const completedTransition = { state: 'completed', request: input, next }
  await setCopyRecord(req, operationReceiptKey(input.operationId), completedTransition)
  await setCopyRecord(req, journalKey, completedTransition)
  return privateResponse(200, next)
}

async function release(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'release', deliveryInput, (input) => input.action)
  if (authorized instanceof Response) return authorized
  if (authorized.input.operationId !== authorized.runId) return privateResponse(403)
  if (req.context.disableRevalidate) return privateResponse(503)

  try {
    return (await withUiCopyDeliveryGuard(req, () => deliver(req, authorized.input))) ?? privateResponse(409)
  } catch {
    return privateResponse(503)
  }
}

async function abort(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'release', abortInput, () => 'abort')
  if (authorized instanceof Response) return authorized
  const { abandonedOperationId, expectedActive } = authorized.input
  try {
    return (
      (await withUiCopyDeliveryGuard(req, async () => {
        const journal = await readJournal(req)
        const { current, version } = await currentDelivery(req)
        if (
          journal?.state !== 'pending' ||
          journal.request.operationId !== abandonedOperationId ||
          current.activeCommit !== expectedActive ||
          version !== journal.request.expectedVersion
        )
          return privateResponse(409)
        const row = await findCopyRecord(req, journalKey)
        if (!row) return privateResponse(409)
        await req.payload.delete({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, id: row.id })
        return privateResponse(200, current)
      })) ?? privateResponse(409)
    )
  } catch {
    return privateResponse(503)
  }
}

export const uiCopyReleaseEndpoints: Endpoint[] = [
  { path: '/ui-copy/release-state', method: 'post', handler: state },
  { path: '/ui-copy/release', method: 'post', handler: release },
  { path: '/ui-copy/release-abort', method: 'post', handler: abort },
]
