import type { Endpoint, PayloadRequest } from 'payload'
import { z } from 'zod'
import { listOpenCopyDraftReferences } from '@/features/uiCopy/author/drafts'
import { authorizeCopyOperation, privateResponse } from '@/features/uiCopy/delivery/authorization'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import {
  collectCopyArtifacts,
  copyArtifacts,
  evidencePulls,
  reviewEvidence,
} from '@/features/uiCopy/delivery/retention'

const inspectInput = z.strictObject({})
const sweepInput = z.strictObject({ reviews: z.array(reviewEvidence) })

async function inspect(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'retention', inspectInput, () => 'retention-inspect')
  if (authorized instanceof Response) return authorized
  try {
    return privateResponse(200, { pulls: evidencePulls(await copyArtifacts(req)) })
  } catch {
    return privateResponse(503)
  }
}

async function sweep(req: PayloadRequest) {
  const authorized = await authorizeCopyOperation(req, 'retention', sweepInput, () => 'retention-sweep')
  if (authorized instanceof Response) return authorized
  try {
    const result = await withUiCopyDeliveryGuard(req, async () =>
      collectCopyArtifacts(req, authorized.input.reviews, await listOpenCopyDraftReferences(req)),
    )
    return result ? privateResponse(200, result) : privateResponse(409)
  } catch {
    return privateResponse(503)
  }
}

export const uiCopyRetentionEndpoints: Endpoint[] = [
  { path: '/ui-copy/retention/inspect', method: 'post', handler: inspect },
  { path: '/ui-copy/retention/sweep', method: 'post', handler: sweep },
]
