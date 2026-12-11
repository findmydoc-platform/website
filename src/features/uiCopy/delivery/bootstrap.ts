import { isDeepStrictEqual } from 'node:util'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { appendCopyRecordOnce, findCopyRecord } from '@/features/uiCopy/author/drafts'
import { contentDigest } from '@/features/uiCopy/review/receipts'
import { commitSha, digestHex } from './authorization'

export const previewBootstrapProof = z.strictObject({
  pull: z.int().positive(),
  commit: commitSha,
  digests: z.strictObject({ de: digestHex, en: digestHex }),
})
const storedPreviewBootstrap = previewBootstrapProof.extend({ pull: previewBootstrapProof.shape.pull.nullable() })
type Proof = z.infer<typeof storedPreviewBootstrap>
const bootstrapKey = 'ui-copy-delivery:preview-bootstrap'
const initialCandidateKey = (commit: string) => bootstrapKey + ':candidate:' + commit

// The original Preview initializer predated durable receipts. This exact proof is documented with its verified run.
const historicalBootstrap: Proof = {
  pull: 20,
  commit: '6e08cba67609c2ebbd6db108f372369ac12904c2',
  digests: {
    de: '889ffb4b887a8b572253c439e7007a8ad711af9b3838c0d2d85d5b43b32d91e1',
    en: 'b6684569e7ef1c5da723a6ee708b89f48528d4a6376761bd69ec81c4faf8fcae',
  },
}

export async function readPreviewBootstrap(req: PayloadRequest) {
  const row = await findCopyRecord(req, bootstrapKey)
  return row ? storedPreviewBootstrap.parse(row.data) : historicalBootstrap
}

export async function recordPreviewBootstrap(
  req: PayloadRequest,
  { pull, commit, files }: { pull?: number; commit: string; files: Record<'de' | 'en', string> },
) {
  const proof: Proof = {
    pull: pull ?? null,
    commit,
    digests: { de: contentDigest(files.de), en: contentDigest(files.en) },
  }
  const key = initialCandidateKey(commit)
  if (await appendCopyRecordOnce(req, key, proof)) return true
  const existing = await findCopyRecord(req, key)
  if (!existing) return false
  const stored = storedPreviewBootstrap.parse(existing.data)
  return isDeepStrictEqual({ ...stored, pull: stored.pull ?? proof.pull }, proof)
}

export async function preservePreviewBootstrap(req: PayloadRequest, activeCommit: string) {
  const candidate = await findCopyRecord(req, initialCandidateKey(activeCommit))
  if (!candidate) return
  const proof = storedPreviewBootstrap.parse(candidate.data)
  if (proof.commit !== activeCommit) throw new Error('Invalid Preview bootstrap proof')
  if (await appendCopyRecordOnce(req, bootstrapKey, proof)) return
  if (!isDeepStrictEqual(await readPreviewBootstrap(req), proof)) throw new Error('Preview bootstrap proof changed')
}
