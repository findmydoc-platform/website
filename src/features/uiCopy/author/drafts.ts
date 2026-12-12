import { randomUUID } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { COPY_EDITOR_LEASE_HEADER, copyCommitPattern, copyLocales, draftIdPattern } from './contract'
import { copyDraftBaseArtifact, type CopyDraftBase } from './base'
import type { CopyAuthor } from './session'

const lifetime = 8 * 60 * 60 * 1000
const lockLifetime = 120_000
const commitSchema = z.string().regex(copyCommitPattern)
const draftSchema = z.object({
  subject: z.string(),
  session: z.uuid(),
  baseCommit: commitSchema,
  baseSource: z.enum(['preview', 'production']).optional(),
  expires: z.number(),
  lease: z.uuid().optional(),
  locale: z.enum(copyLocales).default('de'),
  ended: z.boolean().default(false),
  changedAt: z.number().optional(),
})

export const pilotLabelPair = z.object({ de: z.string(), en: z.string() })
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/)
const saveSchema = z.object({
  commit: commitSchema,
  label: z.string(),
  labels: pilotLabelPair.optional(),
  key: z.string().optional(),
  locale: z.enum(copyLocales).optional(),
  digests: z.object({ de: digestSchema, en: digestSchema }).optional(),
})
type Save = z.infer<typeof saveSchema>

const draftPrefix = 'ui-copy-author-draft:'
const draftKey = (id: string) => draftPrefix + id

export async function findCopyRecord(req: PayloadRequest, key: string, match: 'equals' | 'like' = 'equals') {
  const result = await req.payload.find({
    collection: 'payload-kv',
    req,
    overrideAccess: true,
    pagination: false,
    limit: 1,
    depth: 0,
    where: { key: { [match]: key } },
    sort: '-id',
  })
  return result.docs[0]
}

function append(req: PayloadRequest, key: string, data: Record<string, unknown>) {
  return req.payload.create({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, data: { key, data } })
}

export async function appendCopyRecordOnce(req: PayloadRequest, key: string, data: Record<string, unknown>) {
  try {
    return await append(req, key, data)
  } catch (error) {
    if (await findCopyRecord(req, key)) return null
    throw error
  }
}

function openLease(author: CopyAuthor) {
  const now = Date.now()
  return { ...author, lease: randomUUID(), expires: now + lifetime, ended: false, changedAt: now }
}

export async function startCopyDraft(req: PayloadRequest, author: CopyAuthor, base: CopyDraftBase, id = randomUUID()) {
  const opened = openLease(author)
  await append(req, draftKey(id), { ...opened, ...base, locale: 'de' })
  return { id, lease: opened.lease }
}

export async function readCopyDraft(req: PayloadRequest, id: string) {
  const key = draftKey(id)
  const record = await findCopyRecord(req, key)
  if (!record) return null
  const draft = draftSchema.parse(record.data)
  const ended = draft.ended || (!draft.lease && Boolean(await findCopyRecord(req, key + ':ended')))
  return { ...draft, ended, recordId: record.id }
}

export async function authorizedCopyDraft(
  req: PayloadRequest,
  author: CopyAuthor,
  id: string,
  lease = req.headers.get(COPY_EDITOR_LEASE_HEADER),
) {
  const draft = await readCopyDraft(req, id)
  if (!draft) return 404
  if (draft.subject !== author.subject || draft.session !== author.session || (draft.lease ?? null) !== lease)
    return 403
  if (draft.expires <= Date.now() || draft.ended) return 410
  return draft
}

function updateCopyDraft(
  req: PayloadRequest,
  { recordId, ...draft }: NonNullable<Awaited<ReturnType<typeof readCopyDraft>>>,
) {
  return req.payload.update({
    collection: 'payload-kv',
    req,
    overrideAccess: true,
    depth: 0,
    id: recordId,
    data: { data: draft },
  })
}

export async function reopenCopyDraft(
  req: PayloadRequest,
  draft: NonNullable<Awaited<ReturnType<typeof readCopyDraft>>>,
  author: CopyAuthor,
) {
  const opened = openLease(author)
  await updateCopyDraft(req, { ...draft, ...opened })
  return opened.lease
}

export function setCopyDraftLanguage(
  req: PayloadRequest,
  draft: NonNullable<Awaited<ReturnType<typeof readCopyDraft>>>,
  locale: (typeof copyLocales)[number],
) {
  return updateCopyDraft(req, { ...draft, locale, changedAt: Date.now() })
}

export function endCopyDraft(req: PayloadRequest, draft: NonNullable<Awaited<ReturnType<typeof readCopyDraft>>>) {
  return updateCopyDraft(req, { ...draft, ended: true, changedAt: Date.now() })
}

async function allCopyDrafts(req: PayloadRequest) {
  const drafts = []
  for (let page = 1; ; page += 1) {
    const result = await req.payload.find({
      collection: 'payload-kv',
      req,
      overrideAccess: true,
      depth: 0,
      limit: 100,
      page,
      where: { key: { like: draftPrefix } },
      sort: 'id',
    })
    for (const { key, data } of result.docs) {
      const id = key.slice(draftPrefix.length)
      if (!key.startsWith(draftPrefix) || !draftIdPattern.test(id)) continue
      const draft = draftSchema.safeParse(data)
      if (draft.success) drafts.push({ id, ...draft.data })
    }
    if (!result.hasNextPage) return drafts
  }
}

export async function listCopyDrafts(req: PayloadRequest, author: CopyAuthor) {
  const owned = (await allCopyDrafts(req)).filter(({ subject }) => subject === author.subject)
  return Promise.all(
    owned
      .sort((a, b) => (b.changedAt ?? b.expires - lifetime) - (a.changedAt ?? a.expires - lifetime))
      .map(async ({ id, baseCommit, baseSource, locale, changedAt, expires }) => {
        const saved = await latestCopySave(req, id)
        return {
          id,
          baseCommit,
          baseSource,
          commit: saved?.commit ?? null,
          label: saved?.label ?? null,
          locale,
          changedAt: changedAt ?? expires - lifetime,
        }
      }),
  )
}

export async function listOpenCopyDraftReferences(req: PayloadRequest) {
  const references = []
  for (const draft of await allCopyDrafts(req)) {
    if (draft.ended || (!draft.lease && (await findCopyRecord(req, draftKey(draft.id) + ':ended')))) continue
    references.push({
      draft: draft.id,
      baseCommit: draft.baseCommit,
      baseArtifact: copyDraftBaseArtifact(draft.id, draft),
      preparedCommit: (await latestCopySave(req, draft.id))?.commit ?? null,
    })
  }
  return references
}

export async function latestCopySave(req: PayloadRequest, id: string, expectedCommit?: string) {
  const prefix = draftKey(id) + ':save:'
  const record = expectedCommit
    ? await findCopyRecord(req, prefix + expectedCommit)
    : await findCopyRecord(req, prefix, 'like')
  return record?.key.startsWith(prefix) ? saveSchema.parse(record.data) : null
}

export async function publishPreparedCopy(req: PayloadRequest, id: string, expectedCommit: string, save: Save) {
  return Boolean(await appendCopyRecordOnce(req, draftKey(id) + ':save:' + expectedCommit, save))
}

export async function claimCopyDraftSave(req: PayloadRequest, id: string) {
  const name = draftKey(id) + ':lock'
  const lock = await findCopyRecord(req, name)
  if (lock) {
    const expires = z.object({ expires: z.number() }).parse(lock.data).expires
    if (expires > Date.now()) return null
    // A replacement has a different native document ID and cannot be removed by a delayed request.
    await req.payload
      .delete({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, id: lock.id })
      .catch(async (error: unknown) => {
        if ((await findCopyRecord(req, name))?.id === lock.id) throw error
      })
  }
  const created = await appendCopyRecordOnce(req, name, { expires: Date.now() + lockLifetime })
  if (!created) return null
  return async () => {
    await req.payload.delete({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, id: created.id })
  }
}
