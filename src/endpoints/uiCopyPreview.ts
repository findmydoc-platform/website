import type { PayloadRequest } from 'payload'

import { recordPreviewBootstrap } from '@/features/uiCopy/delivery/bootstrap'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import { expiredCopyArtifact, registerCopyArtifact } from '@/features/uiCopy/delivery/retention'
import { storeApprovedCatalog } from '@/globals/UiCopyDelivery/catalog'
import { initializeDelivery } from '@/globals/UiCopyDelivery/config'
import { activeUiCopyCommit, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { executeRevalidationPlan, planRevalidation } from '@/utilities/cacheRevalidation'
import { authorizeUiCopyPreview } from './uiCopyPreviewContract'

export async function initializeUiCopyPreview(req: PayloadRequest): Promise<Response> {
  if (!runtimePilotEnabled()) return new Response(null, { status: 403 })
  const candidate = await authorizeUiCopyPreview(req)
  if (candidate instanceof Response) return candidate

  // The endpoint must own the commit so revalidation never runs inside a caller's transaction.
  if (req.transactionID != null || req.context.disableRevalidate) return new Response(null, { status: 503 })

  try {
    const status = await withUiCopyDeliveryGuard(req, async () => {
      if (await activeUiCopyCommit(req.payload, req)) return 409
      if (await expiredCopyArtifact(req, { commit: candidate.commit })) return 410
      await registerCopyArtifact(req, { commit: candidate.commit })
      if ((await storeApprovedCatalog(candidate.commit, candidate.files)) === 'conflict') return 409
      if (candidate.pull !== undefined) {
        if (!(await recordPreviewBootstrap(req, { ...candidate, pull: candidate.pull }))) return 409
      }
      await initializeDelivery(req, candidate.commit)
      return 200
    })
    if (status !== 200) return new Response(null, { status: status ?? 409 })
  } catch {
    return new Response(null, { status: 503 })
  }

  const delivery = { activeCommit: candidate.commit, rollbackCommits: [] }
  const plan = planRevalidation({
    kind: 'global',
    global: 'uiCopyDelivery',
    operation: 'global-update',
    source: { kind: 'global-hook', id: 'uiCopyDelivery' },
    previousCommit: null,
    activeCommit: candidate.commit,
  })
  const result = executeRevalidationPlan(plan, { logger: req.payload.logger })
  if (result.failures.length) {
    return Response.json({ ...delivery, error: 'revalidation_failed' }, { status: 500 })
  }
  return Response.json(delivery)
}
