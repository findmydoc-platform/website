import type { PayloadRequest } from 'payload'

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
    const previousCommit = await activeUiCopyCommit(req.payload, req)
    if (previousCommit !== null) return new Response(null, { status: 409 })
    if ((await storeApprovedCatalog(candidate.commit, candidate.files)) === 'conflict') {
      return new Response(null, { status: 409 })
    }
    try {
      await initializeDelivery(req, candidate.commit)
    } catch (error) {
      // A concurrent first insert can win after our initial read. Never retry the update.
      if (await activeUiCopyCommit(req.payload, req)) return new Response(null, { status: 409 })
      throw error
    }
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
