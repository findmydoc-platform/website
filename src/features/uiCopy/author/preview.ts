import { APIError, createLocalReq } from 'payload'
import { cache } from 'react'
import { headers } from 'next/headers'

import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import { authorizedCopyDraft, latestCopySave } from './drafts'
import { currentCopyAuthor } from './session'
import { copyEditorOrigin, draftIdPattern, PERSONAL_COPY_PREVIEW_HEADER } from './contract'

export const resolvePersonalCopyCatalog = cache(async (id: string) => {
  if (!runtimePilotEnabled() || !copyEditorOrigin() || !draftIdPattern.test(id)) return { status: 'denied' } as const
  const requestHeaders = await headers()
  if (requestHeaders.get(PERSONAL_COPY_PREVIEW_HEADER) !== id) return { status: 'denied' } as const
  const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
  const payload = await getPayload({ config })
  try {
    const { user } = await payload.auth({ headers: requestHeaders })
    if (!user) return { status: 'denied' } as const
    const req = await createLocalReq({ req: { headers: requestHeaders }, user }, payload)
    const author = await currentCopyAuthor(req)
    if (typeof author === 'number') return { status: 'denied' } as const
    const draft = await authorizedCopyDraft(req, author, id)
    if (typeof draft === 'number') return { status: draft === 410 ? 'ended' : 'denied' } as const

    const latest = await latestCopySave(req, id)
    return latest
      ? ({ status: 'draft', commit: latest.commit } as const)
      : ({ status: 'base', commit: draft.baseCommit } as const)
  } catch (error) {
    return { status: error instanceof APIError && error.status === 403 ? 'denied' : 'unavailable' } as const
  }
})
