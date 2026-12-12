import { APIError, createLocalReq } from 'payload'
import { cache } from 'react'
import { headers } from 'next/headers'

import { expiredCopyArtifact } from '@/features/uiCopy/delivery/retention'
import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { copyDraftBaseArtifact } from './base'
import { authorizedCopyDraft, latestCopySave } from './drafts'
import { currentCopyAuthor } from './session'
import { copyEditorOrigin } from '../editorOrigins'
import { personalCopyPreviewRequest, PERSONAL_COPY_PREVIEW_HEADER } from './contract'

export const resolvePersonalCopyCatalog = cache(async (identity: string) => {
  const preview = personalCopyPreviewRequest('/ui-copy-preview/' + identity)
  if (!runtimePilotEnabled() || !copyEditorOrigin() || !preview || preview.identity !== identity)
    return { status: 'denied' } as const
  const requestHeaders = await headers()
  if (requestHeaders.get(PERSONAL_COPY_PREVIEW_HEADER) !== identity) return { status: 'denied' } as const
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
  const payload = await getPayload({ config })
  try {
    const { user } = await payload.auth({ headers: requestHeaders })
    if (!user) return { status: 'denied' } as const
    const req = await createLocalReq({ req: { headers: requestHeaders }, user }, payload)
    const author = await currentCopyAuthor(req)
    if (typeof author === 'number') return { status: 'denied' } as const
    const draft = await authorizedCopyDraft(req, author, preview.id, preview.lease)
    if (typeof draft === 'number') return { status: draft === 410 ? 'ended' : 'denied' } as const

    const latest = await latestCopySave(req, preview.id)
    const artifact = latest ? { draft: preview.id, commit: latest.commit } : copyDraftBaseArtifact(preview.id, draft)
    if (await expiredCopyArtifact(req, artifact)) return { status: 'ended' } as const
    return latest
      ? ({ status: 'draft', id: preview.id, commit: latest.commit } as const)
      : ({ status: 'base', commit: artifact.commit, draft: artifact.draft } as const)
  } catch (error) {
    return { status: error instanceof APIError && error.status === 403 ? 'denied' : 'unavailable' } as const
  }
})
