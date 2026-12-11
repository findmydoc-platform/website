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
import {
  preservePreviewBootstrap,
  previewBootstrapProof,
  readPreviewBootstrap,
} from '@/features/uiCopy/delivery/bootstrap'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import { recordActivatedCopy, setCopyRecord } from '@/features/uiCopy/delivery/records'
import { expiredCopyArtifact, registerCopyArtifact } from '@/features/uiCopy/delivery/retention'
import { contentDigest, readCopyReview, recordCopyReview } from '@/features/uiCopy/review/receipts'
import { readApprovedCatalogFiles, storeApprovedCatalog } from '@/globals/UiCopyDelivery/catalog'
import { establishProductionBaseline, replaceDelivery } from '@/globals/UiCopyDelivery/config'
import { compatibleWithPreviewBuild } from './uiCopyPreviewContract'
import { executeRevalidationPlan, planRevalidation } from '@/utilities/cacheRevalidation'

const reviewIdentity = z.strictObject({
  draft: z.string().regex(draftIdPattern),
  pull: z.int().positive(),
  commit: commitSha,
})
const reviewInput = reviewIdentity.extend({
  digests: z.strictObject({ de: digestHex, en: digestHex }),
})
const stageInput = reviewInput.extend({
  files: z.strictObject({ de: z.string(), en: z.string() }),
})
const transitionInput = z.strictObject({
  operationId,
  expectedActive: commitSha.nullable(),
  expectedVersion: digestHex,
})
const deliveryInput = z.union([
  z.strictObject({ action: z.enum(['activate', 'rollback']), ...transitionInput.shape, ...reviewInput.shape }),
  z.strictObject({ action: z.literal('rollback'), ...transitionInput.shape, ...previewBootstrapProof.shape }),
])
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
  expectedActive: commitSha.nullable(),
})

async function currentDelivery(req: PayloadRequest) {
  const global = await req.payload.findGlobal({ slug: 'uiCopyDelivery', req, overrideAccess: true, depth: 0 })
  const current: { activeCommit: string | null; rollbackCommits: string[] } =
    global.id == null
      ? { activeCommit: null, rollbackCommits: [] }
      : references.parse({ activeCommit: global.activeCommit, rollbackCommits: global.rollbackCommits ?? [] })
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
    if (!current.activeCommit && authorized.target === 'preview') return privateResponse(503)
    const journal = await readJournal(req)
    if (journal?.state === 'pending' && journal.request.operationId !== authorized.runId) return privateResponse(409)
    const ownOperation = journal?.request.operationId === authorized.runId
    const completed =
      Boolean(await completedOperation(req, authorized.runId)) && !(ownOperation && journal.state === 'pending')
    const bootstrap = authorized.target === 'preview' ? await readPreviewBootstrap(req) : null
    const bootstrapRetained =
      bootstrap &&
      (current.rollbackCommits.includes(bootstrap.commit) ||
        (ownOperation && journal.state === 'pending' && journal.request.commit === bootstrap.commit))
    return privateResponse(200, {
      ...current,
      ...(bootstrapRetained && { bootstrap }),
      version,
      pending:
        ownOperation && journal.state === 'pending' ? { expectedVersion: journal.request.expectedVersion } : null,
      completed,
    })
  } catch {
    return privateResponse(503)
  }
}

async function reviewStatus(req: PayloadRequest, input: z.infer<typeof reviewInput>) {
  if (await expiredCopyArtifact(req, { commit: input.commit })) return 410
  const review = await readCopyReview(req, input.draft, input.commit)
  if (
    review?.commit !== input.commit ||
    review.pull !== input.pull ||
    !isDeepStrictEqual(review.digests, input.digests)
  )
    return 409
  return exactApprovedFiles(input.commit, review.digests)
}

async function exactApprovedFiles(commit: string, digests: { de: string; en: string }) {
  const files = await readApprovedCatalogFiles(commit)
  return contentDigest(files.de) === digests.de && contentDigest(files.en) === digests.en ? { files } : 409
}

async function bootstrapStatus(req: PayloadRequest, input: z.infer<typeof previewBootstrapProof>) {
  const { commit, digests, pull } = input
  const proof = await readPreviewBootstrap(req)
  if (
    proof.commit !== commit ||
    (proof.pull !== null && proof.pull !== pull) ||
    !isDeepStrictEqual(proof.digests, digests)
  ) {
    return 409
  }
  if (await expiredCopyArtifact(req, { commit })) return 410
  return exactApprovedFiles(commit, proof.digests)
}

async function promotionProof(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(
    req,
    'release',
    reviewInput,
    () => 'promotion-proof',
    'promotion-proof',
  )
  if (authorized instanceof Response) return authorized
  try {
    const status = await reviewStatus(req, authorized.input)
    if (typeof status === 'number') return privateResponse(status)
    const { commit, digests } = authorized.input
    return privateResponse(200, { commit, digests })
  } catch {
    return privateResponse(503)
  }
}

async function releaseReceipt(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'release', reviewIdentity, () => 'receipt', 'production-stage')
  if (authorized instanceof Response) return authorized
  const { draft, commit, pull } = authorized.input
  try {
    if (await expiredCopyArtifact(req, { commit })) return privateResponse(410)
    const review = await readCopyReview(req, draft, commit)
    if (!review || review.pull !== pull) return privateResponse(409)
    return privateResponse(200, { commit, digests: review.digests })
  } catch {
    return privateResponse(503)
  }
}

async function stage(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'release', stageInput, () => 'stage', 'production-stage')
  if (authorized instanceof Response) return authorized
  const { draft, commit, pull, digests, files } = authorized.input
  if (contentDigest(files.de) !== digests.de || contentDigest(files.en) !== digests.en) return privateResponse(409)
  if (!compatibleWithPreviewBuild(files)) return privateResponse(422)
  try {
    return (
      (await withUiCopyDeliveryGuard(req, async () => {
        if (await expiredCopyArtifact(req, { commit })) return privateResponse(410)
        const review = await readCopyReview(req, draft, commit)
        if (review && (review.pull !== pull || !isDeepStrictEqual(review.digests, digests))) return privateResponse(409)
        // An interrupted upload must remain discoverable without protecting it as a completed review.
        await registerCopyArtifact(req, { commit })
        if ((await storeApprovedCatalog(commit, files)) === 'conflict') return privateResponse(409)
        await recordCopyReview(req, draft, { commit, pull, digests })
        await registerCopyArtifact(req, { commit, review: { draft, pull } })
        return privateResponse(200, { commit })
      })) ?? privateResponse(409)
    )
  } catch {
    return privateResponse(503)
  }
}

function nextReferences(
  current: Awaited<ReturnType<typeof currentDelivery>>['current'],
  candidate: string,
): References {
  const previous = current.activeCommit ? [current.activeCommit, ...current.rollbackCommits] : current.rollbackCommits
  return {
    activeCommit: candidate,
    rollbackCommits: previous.filter((commit) => commit !== candidate).slice(0, 3),
  }
}

async function deliver(req: PayloadRequest, input: DeliveryInput, target: 'preview' | 'production') {
  if (!('draft' in input) && target !== 'preview') return privateResponse(403)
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

  if (input.expectedActive === null && (target !== 'production' || input.action !== 'activate'))
    return privateResponse(409)
  const before = current.activeCommit === input.expectedActive && version === input.expectedVersion
  const saved = retry && isDeepStrictEqual(current, journal.next)
  if (!before && !saved) return privateResponse(409)
  if (
    before &&
    (input.commit === current.activeCommit ||
      (input.action === 'rollback' && !current.rollbackCommits.includes(input.commit)))
  )
    return privateResponse(409)

  const proof = 'draft' in input ? await reviewStatus(req, input) : await bootstrapStatus(req, input)
  if (typeof proof === 'number') return privateResponse(proof)
  if (!compatibleWithPreviewBuild(proof.files)) return privateResponse(422)

  const next = saved ? journal.next : nextReferences(current, input.commit)
  if (current.activeCommit) await registerCopyArtifact(req, { commit: current.activeCommit })
  for (const commit of current.rollbackCommits) await registerCopyArtifact(req, { commit })
  const review = 'draft' in input ? { draft: input.draft, pull: input.pull } : undefined
  await registerCopyArtifact(req, { commit: input.commit, review })
  if (before) {
    if (target === 'preview' && current.activeCommit && current.rollbackCommits.length === 0) {
      await preservePreviewBootstrap(req, current.activeCommit)
    }
    await setCopyRecord(req, journalKey, { state: 'pending', request: input, next })
    try {
      if (input.expectedActive === null) await establishProductionBaseline(req, next.activeCommit)
      else await replaceDelivery(req, input.expectedActive, next)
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

  await recordActivatedCopy(req, input.commit, { pull: input.pull, draft: review?.draft })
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
    return (
      (await withUiCopyDeliveryGuard(req, () => deliver(req, authorized.input, authorized.target))) ??
      privateResponse(409)
    )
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
  { path: '/ui-copy/promotion-proof', method: 'post', handler: promotionProof },
  { path: '/ui-copy/release-stage', method: 'post', handler: stage },
  { path: '/ui-copy/release-receipt', method: 'post', handler: releaseReceipt },
  { path: '/ui-copy/release-state', method: 'post', handler: state },
  { path: '/ui-copy/release', method: 'post', handler: release },
  { path: '/ui-copy/release-abort', method: 'post', handler: abort },
]
