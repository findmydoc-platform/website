import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { draftIdPattern } from '@/features/uiCopy/author/contract'
import { authorizedCopyDraft, latestCopySave } from '@/features/uiCopy/author/drafts'
import type { CopyAuthor } from '@/features/uiCopy/author/session'
import { copyEditorService } from '@/features/uiCopy/editorService'
import { readCopyReview } from '@/features/uiCopy/review/receipts'
import { activeUiCopyCommit } from '@/globals/UiCopyDelivery/preview'
import { readProductionCopy } from './published'
import { privateResponse } from './authorization'

const readiness = z.object({ awaitingActivation: z.boolean() })

export async function copyDraftDeliveryStatus(req: PayloadRequest, author: CopyAuthor) {
  const id = req.routeParams?.id
  if (typeof id !== 'string' || !draftIdPattern.test(id)) return privateResponse(404)
  const draft = await authorizedCopyDraft(req, author, id)
  if (typeof draft === 'number') return privateResponse(draft)
  const [previewCommit, save] = await Promise.all([activeUiCopyCommit(req.payload, req), latestCopySave(req, id)])
  const commit = save?.commit ?? null
  const published = await readProductionCopy(commit ? { historicalCommit: commit } : {})
  const productionState = published.state === 'changed' ? 'unavailable' : published.state
  const productionCommit = published.state === 'active' ? published.commit : null
  const result = (status: 'draft' | 'in-review' | 'awaiting-activation' | 'active' | 'previously-active') =>
    privateResponse(200, { previewCommit, productionCommit, productionState, commit, status })
  if (!commit) return result('draft')
  if (commit === productionCommit) return result('active')
  if (published.state === 'active' && published.previouslyActive) return result('previously-active')
  const review = await readCopyReview(req, id, commit)
  if (!review) return result('draft')

  const editor = copyEditorService(req.headers)
  if (!editor) return privateResponse(503)
  const response = await editor.post('delivery-status', { draft: id, pull: review.pull, commit })
  if (!response.ok) return privateResponse(503)
  return result(readiness.parse(await response.json()).awaitingActivation ? 'awaiting-activation' : 'in-review')
}
