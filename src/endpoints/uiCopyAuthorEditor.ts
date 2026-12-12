import { randomUUID } from 'node:crypto'
import { APIError, type Endpoint, type PayloadRequest } from 'payload'
import { z } from 'zod'

import { readApprovedCatalog, readDraftCatalog, storeDraftCatalog } from '@/globals/UiCopyDelivery/catalog'
import { activeUiCopyCommit, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'
import {
  COPY_EDITOR_LEASE_HEADER,
  copyCommitPattern,
  copyLocales,
  draftIdPattern,
  personalCopyPreviewPath,
} from '@/features/uiCopy/author/contract'
import {
  authorizedCopyDraft,
  claimCopyDraftSave,
  endCopyDraft,
  latestCopySave,
  listCopyDrafts,
  publishPreparedCopy,
  readCopyDraft,
  reopenCopyDraft,
  setCopyDraftLanguage,
  startCopyDraft,
} from '@/features/uiCopy/author/drafts'
import {
  activeResetLabel,
  catalogDigests,
  copyEdit,
  prepareCopyDraft,
  prepareMappedCopyDraft,
  readAuthorCopyEntries,
} from '@/features/uiCopy/author/prepare'
import { copyDraftBaseArtifact, readCopyDraftBase } from '@/features/uiCopy/author/base'
import { currentCopyAuthor, type CopyAuthor } from '@/features/uiCopy/author/session'
import { withUiCopyDeliveryGuard } from '@/features/uiCopy/delivery/guard'
import { expiredCopyArtifact, registerCopyArtifact } from '@/features/uiCopy/delivery/retention'
import { readProductionCopy } from '@/features/uiCopy/delivery/published'
import { copyDraftDeliveryStatus } from '@/features/uiCopy/delivery/status'
import { copyEditorBrowserMode } from '@/features/uiCopy/editorOrigins'
import { copyEditorService } from '@/features/uiCopy/editorService'
import { resetSubmitKey } from '@/features/uiCopy/usage/passwordRecovery'
import { copyUsage } from '@/features/uiCopy/usage/registry'
import { readCopyReview, requestReviewHandoff, reviewResponse } from '@/features/uiCopy/review/receipts'
import { compatibleWithPreviewBuild } from './uiCopyPreviewContract'

const activePath = '/ui-copy/editor/active'
const draftsPath = '/ui-copy/editor/drafts'
const savePath = draftsPath + '/:id/save'
const endPath = draftsPath + '/:id/end'
const reviewPath = draftsPath + '/:id/review'
const libraryPath = '/ui-copy/editor/library'
const draftLibraryPath = draftsPath + '/:id/library'
const openPath = draftsPath + '/:id/open'
const languagePath = draftsPath + '/:id/language'
const languageChoice = z.strictObject({ locale: z.enum(copyLocales) })
const baseRequest = z.strictObject({
  source: z.enum(['preview', 'production']),
  commit: z.string().regex(copyCommitPattern),
})
const reviewRequest = z.strictObject({ commit: z.string().regex(copyCommitPattern) })

const protectedCopyKeys = new Set([
  'website.chrome.footer.disclaimer',
  'website.chrome.footer.copyright',
  'website.clinicApplication.privacy',
  'website.clinicProfile.inquiry.accountAuthorization',
  'website.clinicProfile.inquiry.consentExplanation',
  'website.inquiry.form.consent',
  'website.inquiry.form.accountAuthorization',
  'website.clinicProfile.privacy.inquiry',
  'website.clinicProfile.privacy.messagesDescription',
  'website.clinicProfile.privacy.choiceDescription',
])
const authoringUsage = copyUsage.map((placement) => ({
  ...placement,
  editable: placement.editable && !protectedCopyKeys.has(placement.key) && !placement.key.startsWith('cookieConsent.'),
}))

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

function sameOriginAuthoringRequest(req: PayloadRequest, method: 'get' | 'post', origin: string) {
  if (req.origin !== origin) return false
  const browserOrigin = req.headers.get('origin')
  if (method === 'post') return browserOrigin === origin
  return req.headers.get('sec-fetch-site') === 'same-origin' && (browserOrigin === null || browserOrigin === origin)
}

function endpoint(
  path: string,
  method: 'get' | 'post',
  run: (req: PayloadRequest, author: CopyAuthor) => Promise<Response>,
  preflight: boolean | string = true,
): Endpoint[] {
  return [
    {
      path,
      method,
      handler: async (req) => {
        const editor = copyEditorBrowserMode()
        const headers = new Headers({
          'Cache-Control': 'private, no-store',
          Vary: editor?.mode === 'same-origin' ? 'Origin, Sec-Fetch-Site' : 'Origin',
        })
        const allowed =
          editor?.mode === 'same-origin'
            ? sameOriginAuthoringRequest(req, method, editor.origin)
            : req.headers.get('origin') === editor?.origin
        const enabled = runtimePilotEnabled()
        let response: Response
        if (!editor || !allowed || !enabled) {
          response = failure(enabled ? 403 : 404)
        } else {
          if (editor.mode === 'cross-origin') {
            headers.set('Access-Control-Allow-Origin', editor.origin)
            headers.set('Access-Control-Allow-Credentials', 'true')
          }
          try {
            const author = await currentCopyAuthor(req)
            response = typeof author === 'number' ? failure(author) : await run(req, author)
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
              const editor = copyEditorBrowserMode()
              if (
                editor?.mode !== 'cross-origin' ||
                req.headers.get('origin') !== editor.origin ||
                !runtimePilotEnabled()
              ) {
                return new Response(null, { status: 403, headers })
              }
              headers.set('Access-Control-Allow-Origin', editor.origin)
              headers.set('Access-Control-Allow-Credentials', 'true')
              headers.set(
                'Access-Control-Allow-Methods',
                typeof preflight === 'string' ? preflight : method.toUpperCase(),
              )
              headers.set('Access-Control-Allow-Headers', `Content-Type, ${COPY_EDITOR_LEASE_HEADER}`)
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

async function sendForReview(req: PayloadRequest, author: CopyAuthor) {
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

    const editor = copyEditorService(req.headers)
    if (!editor) return failure(503)
    await requestReviewHandoff(req, id, saved.commit, {
      baseCommit: draft.baseCommit,
      baseSource: draft.baseSource,
      label: saved.label,
      labels: saved.labels,
      digests: saved.digests,
    })
    const response = await editor.post('review', { draft: id, commit: saved.commit })
    if (!response.ok) return failure(response.status === 409 ? 409 : 503)
    return Response.json({ review: null }, { status: 202 })
  } finally {
    await release()
  }
}

async function save(req: PayloadRequest, author: CopyAuthor) {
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

    const { expectedCommit, key, label, locale } = edit.data
    if (locale && locale !== current.locale) return failure(409)
    const saved = await latestCopySave(req, id)
    // Keep requests from the pilot editor compatible with drafts that now contain several messages.
    const mappedKey = key ?? (saved?.digests ? resetSubmitKey : undefined)
    const editLocale = mappedKey ? (locale ?? 'de') : locale
    if (mappedKey && (editLocale !== current.locale || !editableCopyKey(mappedKey))) return failure(422)
    if ((saved?.commit ?? current.baseCommit) !== expectedCommit) {
      // A retry can recover a successful response that the browser did not receive.
      const prior = await latestCopySave(req, id, expectedCommit)
      if (!prior || prior.commit !== saved?.commit) return failure(409)
      const sameEdit = mappedKey
        ? prior.key === mappedKey && prior.locale === editLocale && prior.label === label
        : locale
          ? prior.labels?.[locale] === label
          : prior.label === label
      return sameEdit ? Response.json({ commit: prior.commit, label: prior.label, labels: prior.labels }) : failure(409)
    }
    const input = { id, baseCommit: draft.baseCommit, baseSource: draft.baseSource, expectedCommit, label }
    let labels = saved?.labels
    if (!mappedKey && locale) {
      const [de, en] = labels
        ? [labels.de, labels.en]
        : await Promise.all([
            saved?.label ?? readCopyDraftBase(id, draft, 'de').then(activeResetLabel),
            readCopyDraftBase(id, draft, 'en').then(activeResetLabel),
          ])
      labels = { de, en, [locale]: label }
    } else if (!mappedKey && labels) {
      return failure(409)
    }
    const editor = copyEditorService(req.headers)
    if (!editor) return failure(503)
    const prepared =
      mappedKey && editLocale
        ? await prepareMappedCopyDraft(editor, { ...input, key: mappedKey, locale: editLocale })
        : await prepareCopyDraft(editor, { ...input, locale, labels })
    if (typeof prepared === 'number') return failure(prepared)
    const result = { commit: prepared.commit, label, ...(!mappedKey && labels && { labels }) }
    const receipt = mappedKey
      ? { ...result, key: mappedKey, locale: editLocale, digests: catalogDigests(prepared.files) }
      : result
    if (prepared.commit === expectedCommit) return Response.json(result)

    return (
      (await withUiCopyDeliveryGuard(req, async () => {
        const recheckedAuthor = await currentCopyAuthor(req)
        if (typeof recheckedAuthor === 'number') return failure(recheckedAuthor)
        const recheckedDraft = await authorizedCopyDraft(req, recheckedAuthor, id)
        if (typeof recheckedDraft === 'number') return failure(recheckedDraft)
        await registerCopyArtifact(req, { draft: id, commit: prepared.commit })
        if ((await storeDraftCatalog(id, prepared.commit, prepared.files)) === 'conflict') return failure(409)

        const open = await authorizedCopyDraft(req, recheckedAuthor, id)
        if (typeof open === 'number') return failure(open)
        return (await publishPreparedCopy(req, id, expectedCommit, receipt)) ? Response.json(result) : failure(409)
      })) ?? failure(503)
    )
  } finally {
    await release()
  }
}

function editableCopyKey(key: string) {
  return authoringUsage.some((placement) => placement.key === key && placement.editable)
}

async function library(req: PayloadRequest, commit: string) {
  const editor = copyEditorService(req.headers)
  if (!editor) throw new Error('Product UI Copy editor service unavailable')
  return { commit, entries: await readAuthorCopyEntries(editor, commit), usage: authoringUsage }
}

async function editorLibrary(req: PayloadRequest) {
  const [production, previewCommit] = await Promise.all([readProductionCopy(), activeUiCopyCommit(req.payload, req)])
  const productionState = production.state === 'changed' ? 'unavailable' : production.state
  const previewDraftAllowed =
    production.state === 'disabled' ||
    production.state === 'uninitialized' ||
    (production.state === 'unavailable' && !production.configured)
  const source = production.state === 'active' ? 'production' : 'preview'
  const commit = production.state === 'active' ? production.commit : previewCommit
  const visible = commit ? await library(req, commit) : {}
  return Response.json({
    ...visible,
    source: commit ? source : null,
    productionState,
    previewCommit,
    draftBase: commit && (source === 'production' || previewDraftAllowed) ? { source, commit } : null,
  })
}

async function createDraft(req: PayloadRequest, author: CopyAuthor) {
  const body = await req.json?.().catch(() => undefined)
  const choice = baseRequest.safeParse(body)
  // Older editor clients had no base field and only supported the isolated Preview pilot.
  const legacy = (!req.headers.has('content-type') && body === undefined) || z.strictObject({}).safeParse(body).success
  if (!choice.success && !legacy) return failure(400)
  const selected = choice.success ? choice.data : undefined
  const production = await readProductionCopy(
    selected?.source === 'production' ? { catalogCommit: selected.commit } : {},
  )
  if (production.state === 'changed') return failure(409)
  if (production.state === 'unavailable' && production.configured) return failure(503)
  const source = production.state === 'active' ? 'production' : 'preview'
  if ((selected && selected.source !== source) || (legacy && source === 'production')) return failure(409)
  const files = production.state === 'active' ? production.catalog?.files : undefined
  if (source === 'production' && (!files || !compatibleWithPreviewBuild(files))) return failure(503)

  return (
    (await withUiCopyDeliveryGuard(req, async () => {
      const copy =
        production.state === 'active' && files
          ? { commit: production.commit, label: activeResetLabel(JSON.parse(files.de)) }
          : await active(req)
      if (!copy) return failure(503)
      if (selected && copy.commit !== selected.commit) return failure(409)
      const id = randomUUID()
      const base = { baseCommit: copy.commit, baseSource: source } as const
      await registerCopyArtifact(req, copyDraftBaseArtifact(id, base))
      if (files && (await storeDraftCatalog(id, copy.commit, files)) === 'conflict') return failure(409)
      const { lease } = await startCopyDraft(req, author, base, id)
      return Response.json(
        {
          id,
          lease,
          ...base,
          commit: null,
          locale: 'de',
          label: copy.label,
          previewPath: personalCopyPreviewPath(id, lease),
        },
        { status: 201 },
      )
    })) ?? failure(503)
  )
}

async function openDraft(req: PayloadRequest, author: CopyAuthor) {
  const id = requestDraftId(req)
  if (!id) return failure(404)
  const draft = await readCopyDraft(req, id)
  if (!draft || draft.subject !== author.subject) return failure(404)
  const release = await claimCopyDraftSave(req, id)
  if (!release) return failure(409)
  try {
    return (
      (await withUiCopyDeliveryGuard(req, async () => {
        const current = await readCopyDraft(req, id)
        if (!current || current.subject !== author.subject) return failure(404)
        const saved = await latestCopySave(req, id)
        const baseArtifact = copyDraftBaseArtifact(id, current)
        if (await expiredCopyArtifact(req, baseArtifact)) return failure(410)
        if (saved && (await expiredCopyArtifact(req, { draft: id, commit: saved.commit }))) return failure(410)
        const [base] = await Promise.all(
          copyLocales.flatMap((locale) => [
            readCopyDraftBase(id, current, locale),
            ...(saved ? [readDraftCatalog(id, saved.commit, locale)] : []),
          ]),
        )
        const baseLabel = activeResetLabel(base)
        await registerCopyArtifact(req, baseArtifact)
        if (saved) await registerCopyArtifact(req, { draft: id, commit: saved.commit })
        const lease = await reopenCopyDraft(req, current, author)
        return Response.json({
          id,
          lease,
          baseCommit: current.baseCommit,
          baseSource: current.baseSource,
          commit: saved?.commit ?? null,
          locale: current.locale,
          label: saved?.label ?? baseLabel,
          previewPath: personalCopyPreviewPath(id, lease),
        })
      })) ?? failure(503)
    )
  } finally {
    await release()
  }
}

async function changeDraft(req: PayloadRequest, author: CopyAuthor, change: 'end' | 'language') {
  const id = requestDraftId(req)
  if (!id) return failure(404)
  const authorized = await authorizedCopyDraft(req, author, id)
  if (typeof authorized === 'number') return failure(authorized)
  const release = await claimCopyDraftSave(req, id)
  if (!release) return failure(409)
  try {
    const draft = await authorizedCopyDraft(req, author, id)
    if (typeof draft === 'number') return failure(draft)
    if (change === 'end') await endCopyDraft(req, draft)
    else {
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return failure(400)
      const input = languageChoice.safeParse(await req.json?.().catch(() => undefined))
      if (!input.success) return failure(422)
      await setCopyDraftLanguage(req, draft, input.data.locale)
    }
    return new Response(null, { status: 204 })
  } finally {
    await release()
  }
}

export const uiCopyAuthorEditorEndpoints: Endpoint[] = [
  ...endpoint(activePath, 'get', async (req) => {
    const copy = await active(req)
    return copy ? Response.json(copy) : failure(503)
  }),
  ...endpoint(libraryPath, 'get', editorLibrary),
  ...endpoint(draftLibraryPath, 'get', async (req, author) => {
    const id = requestDraftId(req)
    if (!id) return failure(404)
    const draft = await authorizedCopyDraft(req, author, id)
    if (typeof draft === 'number') return failure(draft)
    const saved = await latestCopySave(req, id)
    return Response.json(await library(req, saved?.commit ?? draft.baseCommit))
  }),
  ...endpoint(
    draftsPath,
    'get',
    async (req, author) => Response.json({ drafts: await listCopyDrafts(req, author) }),
    false,
  ),
  ...endpoint(draftsPath, 'post', createDraft, 'GET, POST'),
  ...endpoint(openPath, 'post', openDraft),
  ...endpoint(languagePath, 'post', (req, author) => changeDraft(req, author, 'language')),
  ...endpoint(savePath, 'post', save),
  ...endpoint(draftsPath + '/:id/delivery-status', 'get', copyDraftDeliveryStatus),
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
  ...endpoint(endPath, 'post', (req, author) => changeDraft(req, author, 'end')),
]
