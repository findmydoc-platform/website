import { planMediaVerification, runApprovedMediaVerification } from '../../../scripts/media-migration/verification'
import { describe, expect, it, vi } from 'vitest'
import { readMediaInventory, type InventoryConnection } from '../../../scripts/media-migration/inventory'

const emptyImage = {
  records: 0,
  originals: 0,
  variants: 0,
  invalidLocations: 0,
  missingObjects: 0,
  legacyPaths: 0,
  differentLegacyPaths: 0,
  duplicateRoutes: 0,
  unclaimedConfiguredObjects: 0,
  references: 0,
  unmatchedReferences: 0,
}

const emptyAttachments = {
  records: 0,
  activeDrafts: 0,
  expiredDrafts: 0,
  verified: 0,
  bound: 0,
  missingReadyObjects: 0,
  unmatchedBindings: 0,
  pendingDraftCleanup: 0,
  pendingDiscardCleanup: 0,
  activeLegalHolds: 0,
  deletionProofs: 0,
  unclaimedObjects: 0,
}

function syntheticDatabase(fail = false) {
  const statements: string[] = []
  const db: InventoryConnection = async (statement) => {
    statements.push(statement)
    if (statement.includes('storage.buckets')) return [{ bucketPublic: false }]
    if (statement.includes('pg_catalog.pg_constraint')) return []
    if (statement.includes('public.inquiry_attachments')) {
      if (fail) throw new Error('confidential-attachment-key and signed URL')
      return [{ ...emptyAttachments, bound: 2, fileName: 'confidential-attachment-name' }]
    }
    if (statement.includes('public."platform_content_media"')) {
      return [{ ...emptyImage, originals: 2, variants: 3, missingObjects: 1, fileName: 'unreleased-image-name' }]
    }
    if (statement.includes('AS "invalidClinicEntryReferences"')) {
      return [{ entries: 0, invalidEntryMediaReferences: 0, clinicEntryReferences: 0, invalidClinicEntryReferences: 0 }]
    }
    if (statement.includes('storage.objects')) return [emptyImage]
    return []
  }
  return { db, statements }
}

describe('read-only media inventory', () => {
  it('uses a bounded consistent snapshot and emits aggregate evidence only', async () => {
    const { db, statements } = syntheticDatabase()
    const result = await readMediaInventory(db, 'fixture-bucket')

    expect(statements[0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    expect(statements).toContain('SET LOCAL row_security = off')
    expect(statements).toContain('SET LOCAL statement_timeout = 15000')
    expect(statements.at(-1)).toBe('ROLLBACK')
    expect(result.images.platformContentMedia).toEqual({ ...emptyImage, originals: 2, variants: 3, missingObjects: 1 })
    expect(result.inquiryAttachments).toEqual({ ...emptyAttachments, bound: 2 })
  })

  it('closes the snapshot and redacts database errors on failure', async () => {
    const { db, statements } = syntheticDatabase(true)

    await expect(readMediaInventory(db, 'fixture-bucket')).rejects.toThrow(/^media-inventory-unavailable$/)
    expect(statements.at(-1)).toBe('ROLLBACK')
  })
})

describe('replayable media dry run', () => {
  it('proposes only evidenced in-place checks for compatible slices', async () => {
    const { db } = syntheticDatabase()
    const inventory = await readMediaInventory(db, 'fixture-bucket')
    const previewEvidence = { platformContentMedia: 'a'.repeat(64), clinicMedia: 'b'.repeat(64) }
    const first = planMediaVerification(inventory, previewEvidence)
    const second = planMediaVerification(inventory, previewEvidence)

    expect(first).toEqual(second)
    expect(first.scope.checks).toEqual([{ slice: 'clinicMedia', previewEvidenceDigest: 'b'.repeat(64) }])
    expect(first.scope.cleanup).toEqual([])
    expect(first.excluded).toContainEqual({ slice: 'platformContentMedia', reason: 'image-inventory-exception' })
    expect(first.excluded).toContainEqual({ slice: 'inquiryAttachments', reason: 'preview-evidence-required' })
    expect(first.inquiryAttachmentProtection).toBe('protected-copy-retained')
    expect(first.scopeDigest).toMatch(/^[a-f0-9]{64}$/)
  })
})

it('holds orphan-only gallery storage and incomplete clinic story relationships outside the approved scope', async () => {
  const { db } = syntheticDatabase()
  const inventory = await readMediaInventory(db, 'fixture-bucket')
  const evidence = { platformContentMedia: 'a'.repeat(64), clinicGalleryMedia: 'b'.repeat(64) }
  expect(planMediaVerification(inventory, evidence).scope.checks).toContainEqual({
    slice: 'clinicGalleryMedia',
    previewEvidenceDigest: 'b'.repeat(64),
  })
  inventory.images.clinicGalleryMedia.unclaimedConfiguredObjects = 1
  expect(planMediaVerification(inventory, evidence).excluded).toContainEqual({
    slice: 'clinicGalleryMedia',
    reason: 'image-inventory-exception',
  })
  inventory.images.clinicGalleryMedia.unclaimedConfiguredObjects = 0
  inventory.clinicGallery.invalidClinicEntryReferences = 1
  expect(planMediaVerification(inventory, evidence).excluded).toContainEqual({
    slice: 'clinicGalleryMedia',
    reason: 'image-inventory-exception',
  })
})

const release = {
  environment: 'production',
  version: 'v1.2.3',
  planDigest: 'a'.repeat(64),
  contentDigest: 'b'.repeat(64),
  websiteSha: 'c'.repeat(40),
  dashboardSha: 'd'.repeat(40),
} as const
const deployed = { websiteSha: release.websiteSha, dashboardSha: release.dashboardSha }

async function verificationFixture() {
  const { db } = syntheticDatabase()
  const baseline = await readMediaInventory(db, 'fixture-bucket')
  const { scope, scopeDigest } = planMediaVerification(baseline, {
    platformContentMedia: 'a'.repeat(64),
    clinicMedia: 'b'.repeat(64),
    inquiryAttachments: 'c'.repeat(64),
  })
  let checkpoint: unknown
  let liveInventory = baseline
  const io = {
    withLease: <T>(run: (assertHeld: () => Promise<void>) => Promise<T>) => run(async () => {}),
    readInventory: vi.fn(async () => liveInventory),
    readCheckpoint: async () => checkpoint,
    saveCheckpoint: vi.fn(async (value: unknown) => {
      checkpoint = JSON.parse(JSON.stringify(value))
    }),
  }
  return {
    input: { scope, release, approval: { ...release, mediaScopeDigest: scopeDigest }, deployed },
    io,
    addUpload: (missingObjects = 0) => {
      liveInventory = {
        ...baseline,
        images: { ...baseline.images, clinicMedia: { ...emptyImage, records: 1, originals: 1, missingObjects } },
      }
    },
  }
}

describe('verification of the approved joint release', () => {
  it('resumes bounded checks after interruption and rechecks uploads accepted since the first batch', async () => {
    const { input, io, addUpload } = await verificationFixture()
    io.saveCheckpoint.mockImplementationOnce(async () => {
      throw new Error('simulated-host-interruption')
    })
    await expect(runApprovedMediaVerification(input, io)).rejects.toThrow('simulated-host-interruption')
    await expect(runApprovedMediaVerification({ ...input, maxChecks: 1 }, io)).resolves.toMatchObject({
      status: 'pending',
      verified: ['clinicMedia'],
      remaining: ['inquiryAttachments'],
    })
    addUpload(1)
    await expect(runApprovedMediaVerification(input, io)).resolves.toMatchObject({
      status: 'blocked',
      blocked: ['clinicMedia'],
      verified: ['inquiryAttachments'],
    })
    addUpload()
    await expect(runApprovedMediaVerification(input, io)).resolves.toMatchObject({
      status: 'verified',
      verified: ['clinicMedia', 'inquiryAttachments'],
      inventory: { images: { clinicMedia: { originals: 1 } } },
    })
    expect(io.saveCheckpoint).toHaveBeenCalledTimes(3)
  })

  it.each([
    { release: { environment: 'preview' } },
    { release: { version: 'v1.2.4' } },
    { release: { websiteSha: 'e'.repeat(40) } },
    { release: { planDigest: 'f'.repeat(64) } },
    { release: { contentDigest: 'f'.repeat(64) } },
    { approval: { mediaScopeDigest: 'f'.repeat(64) } },
    { deployed: { dashboardSha: 'e'.repeat(40) } },
    { scope: { cleanup: ['delete-object'] } },
  ])('rejects a mismatched release binding before reading or checkpointing', async (changes) => {
    const { input, io } = await verificationFixture()
    await expect(
      runApprovedMediaVerification(
        {
          ...input,
          release: { ...input.release, ...changes.release },
          approval: { ...input.approval, ...changes.approval },
          deployed: { ...input.deployed, ...changes.deployed },
          scope: { ...input.scope, ...changes.scope },
        },
        io,
      ),
    ).rejects.toThrow('media-verification-release-mismatch')
    expect(io.readInventory).not.toHaveBeenCalled()
    expect(io.saveCheckpoint).not.toHaveBeenCalled()
  })

  it('does not checkpoint a check when the runner loses its lease', async () => {
    const { input, io } = await verificationFixture()
    const assertHeld = vi.fn(async () => {}).mockRejectedValueOnce(new Error('media-verification-lease-lost'))
    await expect(runApprovedMediaVerification(input, { ...io, withLease: (task) => task(assertHeld) })).rejects.toThrow(
      'media-verification-lease-lost',
    )
    expect(io.saveCheckpoint).not.toHaveBeenCalled()
  })
})

it('requires a private bucket for prospective protected uploads even when the inventory is empty', async () => {
  const { db } = syntheticDatabase()
  const inventory = { ...(await readMediaInventory(db, 'fixture-bucket')), bucketPublic: true }
  const evidence = {
    platformContentMedia: 'a'.repeat(64),
    userProfileMedia: 'b'.repeat(64),
    clinicGalleryMedia: 'c'.repeat(64),
    inquiryAttachments: 'd'.repeat(64),
  }
  const result = planMediaVerification(inventory, evidence)
  for (const slice of ['userProfileMedia', 'clinicGalleryMedia', 'inquiryAttachments']) {
    expect(result.excluded).toContainEqual({ slice, reason: 'private-storage-proof-required' })
  }
})
