import type { PayloadRequest } from 'payload'
import { findCopyRecord } from '@/features/uiCopy/author/drafts'

export async function setCopyRecord(req: PayloadRequest, key: string, data: Record<string, unknown>) {
  const prior = await findCopyRecord(req, key)
  return prior
    ? req.payload.update({
        collection: 'payload-kv',
        req,
        overrideAccess: true,
        depth: 0,
        id: prior.id,
        data: { data },
      })
    : req.payload.create({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, data: { key, data } })
}

export async function listCopyRecords(req: PayloadRequest, prefix: string) {
  const docs = []
  for (let page = 1; ; page++) {
    const result = await req.payload.find({
      collection: 'payload-kv',
      req,
      overrideAccess: true,
      depth: 0,
      where: { key: { like: prefix } },
      limit: 100,
      page,
      sort: 'id',
    })
    docs.push(...result.docs.filter(({ key }) => key.startsWith(prefix)))
    if (!result.hasNextPage) return docs
  }
}

const activatedKey = (commit: string) => 'ui-copy-delivery:activated:' + commit

export async function wasCopyActive(req: PayloadRequest, commit: string) {
  return Boolean(await findCopyRecord(req, activatedKey(commit)))
}

export function recordActivatedCopy(req: PayloadRequest, commit: string, origin: { pull: number; draft?: string }) {
  return setCopyRecord(req, activatedKey(commit), origin)
}
