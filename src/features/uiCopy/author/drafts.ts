import { randomUUID } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { copyCommitPattern } from './contract'
import type { CopyAuthor } from './session'

const lifetime = 8 * 60 * 60 * 1000
const lockLifetime = 120_000
const commitSchema = z.string().regex(copyCommitPattern)
const draftSchema = z.object({
  subject: z.string(),
  session: z.uuid(),
  baseCommit: commitSchema,
  expires: z.number(),
})

const saveSchema = z.object({ commit: commitSchema, label: z.string() })
type Save = z.infer<typeof saveSchema>

const draftKey = (id: string) => 'ui-copy-author-draft:' + id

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

export async function startCopyDraft(req: PayloadRequest, author: CopyAuthor, baseCommit: string) {
  const id = randomUUID()
  await append(req, draftKey(id), { ...author, baseCommit, expires: Date.now() + lifetime })
  return id
}

export async function authorizedCopyDraft(req: PayloadRequest, author: CopyAuthor, id: string) {
  const key = draftKey(id)
  const record = await findCopyRecord(req, key)
  if (!record) return 404
  const draft = draftSchema.parse(record.data)
  if (draft.subject !== author.subject || draft.session !== author.session) return 403
  if (draft.expires <= Date.now() || (await findCopyRecord(req, key + ':ended'))) return 410
  return draft
}

export async function endCopyDraft(req: PayloadRequest, id: string) {
  await appendCopyRecordOnce(req, draftKey(id) + ':ended', {})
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
