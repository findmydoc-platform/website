import { createHash } from 'node:crypto'
import { z } from 'zod'
import { imageSlices, type ImageSlice, type MediaInventory } from './inventory'

const slices = [...imageSlices, 'inquiryAttachments'] as const
const sliceSchema = z.enum(slices)
const digestSchema = z.string().regex(/^[0-9a-f]{64}$/)
type Slice = ImageSlice | 'inquiryAttachments'

const verificationScopeSchema = z.strictObject({
  schemaVersion: z.literal(1),
  checks: z
    .array(z.strictObject({ slice: sliceSchema, previewEvidenceDigest: digestSchema }))
    .max(slices.length)
    .refine((checks) =>
      checks.every(({ slice }, position) => {
        const previous = checks[position - 1]
        return !previous || slices.indexOf(slice) > slices.indexOf(previous.slice)
      }),
    ),
  cleanup: z.tuple([]),
})

export type MediaVerificationScope = z.infer<typeof verificationScopeSchema>

function scopeDigest(scope: MediaVerificationScope): string {
  return createHash('sha256').update(JSON.stringify(scope)).digest('hex')
}

function requiresPrivateStorage(inventory: MediaInventory, slice: Slice): boolean {
  return (
    inventory.bucketPublic !== false &&
    (slice === 'inquiryAttachments' || slice === 'userProfileMedia' || slice === 'clinicGalleryMedia')
  )
}

function hasInventoryException(inventory: MediaInventory, slice: Slice): boolean {
  if (requiresPrivateStorage(inventory, slice)) return true
  if (slice === 'inquiryAttachments') {
    const attachments = inventory.inquiryAttachments
    return attachments.missingReadyObjects > 0 || attachments.unmatchedBindings > 0 || attachments.unclaimedObjects > 0
  }
  const image = inventory.images[slice]
  return (
    image.invalidLocations > 0 ||
    image.missingObjects > 0 ||
    image.differentLegacyPaths > 0 ||
    image.duplicateRoutes > 0 ||
    image.unmatchedReferences > 0 ||
    image.unclaimedConfiguredObjects > 0 ||
    (slice === 'clinicGalleryMedia' &&
      (inventory.clinicGallery.invalidEntryMediaReferences > 0 ||
        inventory.clinicGallery.invalidClinicEntryReferences > 0))
  )
}

export function planMediaVerification(inventory: MediaInventory, previewEvidence: Partial<Record<Slice, string>>) {
  const scope: MediaVerificationScope = { schemaVersion: 1, checks: [], cleanup: [] }
  const excluded: { slice: Slice; reason: string }[] = []
  const editorialEvidence = digestSchema.safeParse(previewEvidence.platformContentMedia)

  for (const slice of slices) {
    const evidence = digestSchema.safeParse(previewEvidence[slice])
    if (!editorialEvidence.success || !evidence.success) {
      excluded.push({ slice, reason: 'preview-evidence-required' })
      continue
    }
    if (requiresPrivateStorage(inventory, slice)) {
      excluded.push({ slice, reason: 'private-storage-proof-required' })
      continue
    }
    if (hasInventoryException(inventory, slice)) {
      excluded.push({
        slice,
        reason: slice === 'inquiryAttachments' ? 'attachment-inventory-exception' : 'image-inventory-exception',
      })
      continue
    }
    scope.checks.push({ slice, previewEvidenceDigest: evidence.data })
  }

  return {
    scope,
    scopeDigest: scopeDigest(scope),
    excluded,
    inquiryAttachmentProtection: 'protected-copy-retained',
  } as const
}

const revisionSchema = z.string().regex(/^[0-9a-f]{40}$/)
const releaseIdentitySchema = z.strictObject({
  environment: z.literal('production'),
  version: z.string().regex(/^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/),
  planDigest: digestSchema,
  contentDigest: digestSchema,
  websiteSha: revisionSchema,
  dashboardSha: revisionSchema,
})
const verificationInputSchema = z.strictObject({
  scope: verificationScopeSchema,
  release: releaseIdentitySchema,
  approval: releaseIdentitySchema.extend({ mediaScopeDigest: digestSchema }),
  deployed: z.strictObject({ websiteSha: revisionSchema, dashboardSha: revisionSchema }),
  maxChecks: z.number().int().min(1).max(3).default(3),
})
const checkpointSchema = z.strictObject({
  approvalDigest: digestSchema,
  verified: z.array(sliceSchema).max(slices.length),
})

type Checkpoint = z.infer<typeof checkpointSchema>
type VerificationStore = {
  // The protected release process owns one lease per target environment across all plans.
  withLease: <Result>(work: (assertHeld: () => Promise<void>) => Promise<Result>) => Promise<Result>
  readInventory: () => Promise<MediaInventory>
  readCheckpoint: (approvalDigest: string) => Promise<unknown>
  saveCheckpoint: (checkpoint: Checkpoint) => Promise<void>
}

/**
 * Run metadata checks after the protected release caller has verified the canonical approvals
 * and successful deployments. This runner has no data migration or cleanup operation.
 */
export async function runApprovedMediaVerification(input: unknown, store: VerificationStore) {
  const parsed = verificationInputSchema.safeParse(input)
  if (!parsed.success) throw new Error('media-verification-release-mismatch')
  const { scope, release, approval, deployed, maxChecks } = parsed.data
  if (
    Object.entries(release).some(([field, value]) => approval[field as keyof typeof release] !== value) ||
    approval.mediaScopeDigest !== scopeDigest(scope) ||
    deployed.websiteSha !== release.websiteSha ||
    deployed.dashboardSha !== release.dashboardSha
  ) {
    throw new Error('media-verification-release-mismatch')
  }
  const approvalDigest = createHash('sha256').update(JSON.stringify(approval)).digest('hex')
  const approvedSlices = scope.checks.map(({ slice }) => slice)

  return store.withLease(async (assertHeld) => {
    await assertHeld()
    const stored = await store.readCheckpoint(approvalDigest)
    const checkpoint = checkpointSchema.safeParse(stored ?? { approvalDigest, verified: [] })
    if (
      !checkpoint.success ||
      checkpoint.data.approvalDigest !== approvalDigest ||
      new Set(checkpoint.data.verified).size !== checkpoint.data.verified.length ||
      checkpoint.data.verified.some((slice) => !approvedSlices.includes(slice))
    ) {
      throw new Error('media-verification-checkpoint-mismatch')
    }

    const inventory = await store.readInventory()
    const blocked = approvedSlices.filter((slice) => hasInventoryException(inventory, slice))
    const confirmed = new Set(checkpoint.data.verified)
    const batch = approvedSlices
      .filter((slice) => !confirmed.has(slice) && !blocked.includes(slice))
      .slice(0, maxChecks)
    for (const slice of batch) {
      await assertHeld()
      confirmed.add(slice)
      await store.saveCheckpoint({ approvalDigest, verified: approvedSlices.filter((item) => confirmed.has(item)) })
    }
    await assertHeld()
    const remaining = approvedSlices.filter((slice) => !confirmed.has(slice) && !blocked.includes(slice))
    const verified = approvedSlices.filter((slice) => confirmed.has(slice) && !blocked.includes(slice))
    return {
      status: blocked.length > 0 ? 'blocked' : remaining.length > 0 ? 'pending' : 'verified',
      verified,
      blocked,
      remaining,
      inventory,
    } as const
  })
}
