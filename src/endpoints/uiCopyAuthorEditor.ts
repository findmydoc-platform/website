import { APIError, type Endpoint, type PayloadRequest } from 'payload'
import { z } from 'zod'

import { readApprovedCatalog, storeDraftCatalog } from '@/globals/UiCopyDelivery/catalog'
import { activeUiCopyCommit, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import {
  copyCommitPattern,
  copyEditorOrigin,
  draftIdPattern,
  personalCopyPreviewPath,
} from '@/features/uiCopy/author/contract'
import {
  authorizedCopyDraft,
  claimCopyDraftSave,
  endCopyDraft,
  latestCopySave,
  publishPreparedCopy,
  startCopyDraft,
} from '@/features/uiCopy/author/drafts'
import { activeResetLabel, copyEdit, prepareCopyDraft } from '@/features/uiCopy/author/prepare'
import { currentCopyAuthor, type CopyAuthor } from '@/features/uiCopy/author/session'
import { readCopyReview, requestReviewHandoff, reviewResponse } from '@/features/uiCopy/review/receipts'

const activePath = '/ui-copy/editor/active'
const draftsPath = '/ui-copy/editor/drafts'
const savePath = draftsPath + '/:id/save'
const endPath = draftsPath + '/:id/end'
const reviewPath = draftsPath + '/:id/review'
const reviewRequest = z.strictObject({ commit: z.string().regex(copyCommitPattern) })

const errors: Record<number, string> = {
  400: 'invalid_edit',
  401: 'sign_in_required',
  403: 'forbidden',
  404: 'draft_not_found',
  409: 'draft_changed',
  410: 'preview_ended',
  422: 'invalid_edit',
  503: 'editor_unavailable',
}

function failure(status: number) {
  return Response.json({ error: errors[status] ?? 'editor_unavailable' }, { status })
}

function endpoint(
  path: string,
  method: 'get' | 'post',
  run: (req: PayloadRequest, author: CopyAuthor, origin: string) => Promise<Response>,
  preflight: boolean | string = true,
): Endpoint[] {
  return [
    {
      path,
      method,
      handler: async (req) => {
        const headers = new Headers({ 'Cache-Control': 'private, no-store', Vary: 'Origin' })
        const origin = copyEditorOrigin()
        const allowed = origin && req.headers.get('origin') === origin && runtimePilotEnabled()
        let response: Response
        if (!allowed) {
          response = failure(runtimePilotEnabled() ? 403 : 404)
        } else {
          headers.set('Access-Control-Allow-Origin', origin)
          headers.set('Access-Control-Allow-Credentials', 'true')
          try {
            const author = await currentCopyAuthor(req)
            response = typeof author === 'number' ? failure(author) : await run(req, author, origin)
          } catch (error) {
            response = failure(error instanceof APIError && error.status === 403 ? 403 : 503)
          }
        }
        response.headers.forEach((value, key) => headers.set(key, value))
        return new Response(response.body, { status: response.status, headers })
      },
    },
    ...(preflight
      ? [
          {
            path,
            method: 'options' as const,
            handler: (req: PayloadRequest) => {
              const headers = new Headers({
                'Cache-Control': 'private, no-store',
                Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
              })
              const origin = copyEditorOrigin()
              if (!origin || req.headers.get('origin') !== origin || !runtimePilotEnabled()) {
                return new Response(null, { status: 403, headers })
              }
              headers.set('Access-Control-Allow-Origin', origin)
              headers.set('Access-Control-Allow-Credentials', 'true')
              headers.set(
                'Access-Control-Allow-Methods',
                typeof preflight === 'string' ? preflight : method.toUpperCase(),
              )
              headers.set('Access-Control-Allow-Headers', 'Content-Type')
              return new Response(null, { status: 204, headers })
            },
          },
        ]
      : []),
  ]
}

async function active(req: PayloadRequest) {
  const commit = await activeUiCopyCommit(req.payload, req)
  if (!commit) return null
  return { commit, label: activeResetLabel(await readApprovedCatalog(commit, 'de')) }
}

function requestDraftId(req: PayloadRequest) {
  const id = req.routeParams?.id
  return typeof id === 'string' && draftIdPattern.test(id) ? id : null
}

async function sendForReview(req: PayloadRequest, author: CopyAuthor, origin: string) {
  const id = requestDraftId(req)
  if (!id) return failure(404)
  const draft = await authorizedCopyDraft(req, author, id)
  if (typeof draft === 'number') return failure(draft)
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return failure(400)
  const input = reviewRequest.safeParse(await req.json?.().catch(() => undefined))
  if (!input.success) return failure(422)
  const release = await claimCopyDraftSave(req, id)
  if (!release) return failure(409)
  try {
    const currentDraft = await authorizedCopyDraft(req, author, id)
    if (typeof currentDraft === 'number') return failure(currentDraft)
    const saved = await latestCopySave(req, id)
    if (!saved || saved.commit !== input.data.commit) return failure(409)
    const existing = await readCopyReview(req, id, saved.commit)
    if (existing) return Response.json({ review: reviewResponse(id, existing) })

    const token = process.env.UI_COPY_EDITOR_SERVICE_TOKEN
    if (!token || token.length < 32) return failure(503)
    await requestReviewHandoff(req, id, saved.commit, { baseCommit: draft.baseCommit, label: saved.label })
    const response = await fetch(new URL('/internal/review', origin), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ draft: id, commit: saved.commit }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) return failure(response.status === 409 ? 409 : 503)
    return Response.json({ review: null }, { status: 202 })
  } finally {
    await release()
  }
}

async function save(req: PayloadRequest, author: CopyAuthor, origin: string) {
  const id = requestDraftId(req)
  if (!id) return failure(404)
  const draft = await authorizedCopyDraft(req, author, id)
  if (typeof draft === 'number') return failure(draft)
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return failure(400)
  const edit = copyEdit.safeParse(await req.json?.().catch(() => undefined))
  if (!edit.success) return failure(422)
  const release = await claimCopyDraftSave(req, id)
  if (!release) return failure(409)
  try {
    const current = await authorizedCopyDraft(req, author, id)
    if (typeof current === 'number') return failure(current)

    const { expectedCommit, label } = edit.data
    const saved = await latestCopySave(req, id)
    if ((saved?.commit ?? current.baseCommit) !== expectedCommit) {
      // A retry can recover a successful response that the browser did not receive.
      const prior = await latestCopySave(req, id, expectedCommit)
      return prior?.commit === saved?.commit && prior?.label === label ? Response.json(prior) : failure(409)
    }
    const prepared = await prepareCopyDraft(origin, { ...edit.data, id, baseCommit: draft.baseCommit })
    if (typeof prepared === 'number') return failure(prepared)
    if (prepared.commit === expectedCommit) return Response.json({ commit: prepared.commit, label })

    const recheckedAuthor = await currentCopyAuthor(req)
    if (typeof recheckedAuthor === 'number') return failure(recheckedAuthor)
    const recheckedDraft = await authorizedCopyDraft(req, recheckedAuthor, id)
    if (typeof recheckedDraft === 'number') return failure(recheckedDraft)
    if ((await storeDraftCatalog(id, prepared.commit, prepared.files)) === 'conflict') return failure(409)

    const open = await authorizedCopyDraft(req, recheckedAuthor, id)
    if (typeof open === 'number') return failure(open)
    const result = { commit: prepared.commit, label }
    return (await publishPreparedCopy(req, id, expectedCommit, result)) ? Response.json(result) : failure(409)
  } finally {
    await release()
  }
}

export const uiCopyAuthorEditorEndpoints: Endpoint[] = [
  ...endpoint(activePath, 'get', async (req) => {
    const copy = await active(req)
    return copy ? Response.json(copy) : failure(503)
  }),
  ...endpoint(draftsPath, 'post', async (req, author) => {
    const copy = await active(req)
    if (!copy) return failure(503)
    const id = await startCopyDraft(req, author, copy.commit)
    return Response.json(
      {
        id,
        baseCommit: copy.commit,
        label: copy.label,
        previewPath: personalCopyPreviewPath(id),
      },
      { status: 201 },
    )
  }),
  ...endpoint(savePath, 'post', save),
  ...endpoint(reviewPath, 'post', sendForReview, 'GET, POST'),
  ...endpoint(
    reviewPath,
    'get',
    async (req, author) => {
      const id = requestDraftId(req)
      if (!id) return failure(404)
      const draft = await authorizedCopyDraft(req, author, id)
      if (typeof draft === 'number') return failure(draft)
      const review = await readCopyReview(req, id)
      return Response.json({ review: review ? reviewResponse(id, review) : null })
    },
    false,
  ),
  ...endpoint(endPath, 'post', async (req, author) => {
    const id = requestDraftId(req)
    if (!id) return failure(404)
    const draft = await authorizedCopyDraft(req, author, id)
    if (typeof draft === 'number') return failure(draft)
    await endCopyDraft(req, id)
    return new Response(null, { status: 204 })
  }),
]
