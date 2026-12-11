import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { draftIdPattern } from '@/features/uiCopy/author/contract'
import { findCopyRecord } from '@/features/uiCopy/author/drafts'
import { removeCopyCatalogFiles } from '@/globals/UiCopyDelivery/catalog'
import { commitSha } from './authorization'
import { listCopyRecords, setCopyRecord } from './records'

const interval = 30 * 24 * 60 * 60 * 1000
const prefix = 'ui-copy-artifact:'
const artifactSchema = z.object({
  commit: commitSha,
  draft: z.string().regex(draftIdPattern).optional(),
  review: z.object({ draft: z.string().regex(draftIdPattern), pull: z.int().positive() }).optional(),
})
const registeredArtifact = artifactSchema.extend({
  unprotectedSince: z.number().nullable(),
  state: z.enum(['ready', 'retiring', 'removed']),
})
export const reviewEvidence = z.object({
  pull: z.int().positive(),
  head: commitSha,
  state: z.enum(['open', 'closed', 'merged']),
})
type ReviewEvidence = z.infer<typeof reviewEvidence>
type Artifact = z.infer<typeof artifactSchema>
type Registered = z.infer<typeof registeredArtifact>

const artifactKey = ({ draft, commit }: Artifact) => prefix + (draft ? draft + ':' : '') + commit

export async function registerCopyArtifact(req: PayloadRequest, input: Artifact) {
  const artifact = artifactSchema.parse(input)
  const key = artifactKey(artifact)
  const row = await findCopyRecord(req, key)
  const previous = row ? registeredArtifact.parse(row.data) : null
  if (
    artifact.review &&
    previous?.review &&
    (previous.review.pull !== artifact.review.pull || previous.review.draft !== artifact.review.draft)
  )
    throw new Error('A Copy artifact cannot change its team review provenance')
  if (previous?.state === 'ready' && previous.unprotectedSince === null && (!artifact.review || previous.review)) return
  await setCopyRecord(req, key, {
    ...artifact,
    review: artifact.review ?? previous?.review,
    unprotectedSince: null,
    state: 'ready',
  })
}

export async function expiredCopyArtifact(req: PayloadRequest, input: Artifact) {
  const row = await findCopyRecord(req, artifactKey(input))
  return row ? registeredArtifact.parse(row.data).state !== 'ready' : false
}

function newlyDiscoveredArtifact(input: Artifact): Registered {
  return { ...input, unprotectedSince: null, state: 'ready' }
}

export async function copyArtifacts(req: PayloadRequest) {
  const [inventory, reviews, drafts] = await Promise.all([
    listCopyRecords(req, prefix),
    listCopyRecords(req, 'ui-copy-team-review:'),
    listCopyRecords(req, 'ui-copy-author-draft:'),
  ])
  const artifacts = new Map(
    inventory.map(({ key, data }) => {
      const artifact = registeredArtifact.parse(data)
      if (artifactKey(artifact) !== key) throw new Error('Copy artifact registry key mismatch')
      return [key, artifact]
    }),
  )
  // The first retention run also accounts for prepared artifacts that predate the registry.
  for (const { key, data } of reviews) {
    const [, draft, suffix] = key.split(':')
    const { pull, commit } = z.object({ pull: z.int().positive(), commit: commitSha }).parse(data)
    if (suffix !== commit || !draft || !draftIdPattern.test(draft)) throw new Error('Invalid fixed team review receipt')
    const recorded = artifacts.get(artifactKey({ commit }))
    if (recorded?.review && (recorded.review.draft !== draft || recorded.review.pull !== pull)) {
      throw new Error('Conflicting team review references for the same commit')
    }
    const artifact = { ...newlyDiscoveredArtifact({ commit }), ...recorded, review: { draft, pull } }
    artifacts.set(artifactKey(artifact), artifact)
  }
  for (const { key, data } of drafts) {
    const [, draft, operation, expected] = key.split(':')
    if (operation !== 'save') continue
    const { commit } = z.object({ commit: commitSha }).parse(data)
    if (!draft || !draftIdPattern.test(draft) || !commitSha.safeParse(expected).success)
      throw new Error('Invalid saved Copy draft')
    const artifact = newlyDiscoveredArtifact({ draft, commit })
    const record = artifactKey(artifact)
    if (!artifacts.has(record)) artifacts.set(record, artifact)
  }
  return [...artifacts.values()]
}

export function evidencePulls(artifacts: Registered[]) {
  return [...new Set(artifacts.flatMap(({ review }) => (review ? [review.pull] : [])))].sort((a, b) => a - b)
}

type OpenDraft = { draft: string; baseCommit: string; preparedCommit: string | null }

export async function collectCopyArtifacts(
  req: PayloadRequest,
  evidence: ReviewEvidence[],
  openDrafts: OpenDraft[],
  now = Date.now(),
) {
  const delivery = await req.payload.findGlobal({ slug: 'uiCopyDelivery', req, overrideAccess: true, depth: 0 })
  const live = new Set(z.array(commitSha).parse([delivery.activeCommit, ...(delivery.rollbackCommits ?? [])]))
  const artifacts = await copyArtifacts(req)
  const reviewByPull = new Map(evidence.map((entry) => [entry.pull, entry]))
  const pulls = evidencePulls(artifacts)
  if (
    reviewByPull.size !== evidence.length ||
    pulls.length !== evidence.length ||
    pulls.some((pull) => !reviewByPull.has(pull))
  )
    return null

  const protectedKeys = new Set([
    ...[...live].map((commit) => artifactKey({ commit })),
    ...openDrafts.map(({ baseCommit }) => artifactKey({ commit: baseCommit })),
    ...openDrafts.flatMap(({ draft, preparedCommit }) =>
      preparedCommit ? [artifactKey({ draft, commit: preparedCommit })] : [],
    ),
  ])
  const activated = new Set(
    (await listCopyRecords(req, 'ui-copy-delivery:activated:')).map(({ key }) =>
      commitSha.parse(key.slice('ui-copy-delivery:activated:'.length)),
    ),
  )

  for (const artifact of artifacts) {
    if (!artifact.review) continue
    const observation = reviewByPull.get(artifact.review.pull)
    // An unmerged PR can reopen outside Payload. Its latest accessible proof cannot establish continuous absence.
    // A merged head remains a possible activation candidate until Website records activation.
    if (
      !observation ||
      observation.state !== 'merged' ||
      (observation.head === artifact.commit && !activated.has(artifact.commit))
    ) {
      protectedKeys.add(artifactKey(artifact))
    }
  }

  let marked = 0
  let removed = 0
  for (const artifact of artifacts) {
    const key = artifactKey(artifact)
    if (protectedKeys.has(key)) {
      if (artifact.state !== 'ready') throw new Error('A protected Copy artifact had already entered retirement')
      if (artifact.unprotectedSince !== null) await setCopyRecord(req, key, { ...artifact, unprotectedSince: null })
      continue
    }
    if (artifact.state === 'removed') continue
    if (artifact.unprotectedSince === null) {
      await setCopyRecord(req, key, { ...artifact, unprotectedSince: now })
      marked++
      continue
    }
    if (now - artifact.unprotectedSince < interval) continue
    await setCopyRecord(req, key, { ...artifact, state: 'retiring' })
    await removeCopyCatalogFiles(artifact.commit, artifact.draft)
    await setCopyRecord(req, key, { ...artifact, state: 'removed' })
    removed++
  }
  return { marked, removed }
}
