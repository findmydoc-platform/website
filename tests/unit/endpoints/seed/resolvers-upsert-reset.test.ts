import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Payload } from 'payload'
import { createStableIdResolvers } from '@/endpoints/seed/utils/resolvers'
import { upsertByStableId } from '@/endpoints/seed/utils/upsert'
import { resetCollections } from '@/endpoints/seed/utils/reset'
import * as seedLoader from '@/endpoints/seed/utils/load-json'
import { loadSeedFile } from '@/endpoints/seed/utils/load-json'

const deleteObjects = vi.hoisted(() => vi.fn())
const createStorage = vi.hoisted(() => vi.fn(() => ({ deleteObjects })))
vi.mock('@/features/inquiryCommunication/storage', () => ({ createS3InquiryAttachmentStorage: createStorage }))
const revokeResetClinicAssignment = vi.hoisted(() => vi.fn())
vi.mock('@/features/clinicGroups/staffAssignments', () => ({ revokeResetClinicAssignment }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  createLocalReq: vi.fn(async ({ user, context }, payload) => ({ user, context, payload })),
}))

describe('stableId resolvers', () => {
  const find = vi.fn()
  const findByID = vi.fn()
  const payload = {
    find,
    findByID,
  } as unknown as Payload

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('caches resolveIdByStableId results', async () => {
    find.mockResolvedValue({ docs: [{ id: 'doc-1', stableId: 's-1' }], totalDocs: 1 })
    const resolvers = createStableIdResolvers(payload)

    const first = await resolvers.resolveIdByStableId('clinics', 's-1')
    const second = await resolvers.resolveIdByStableId('clinics', 's-1')

    expect(first).toBe('doc-1')
    expect(second).toBe('doc-1')
    expect(find).toHaveBeenCalledTimes(1)
  })

  it('returns missing stableIds in resolveManyIdsByStableIds', async () => {
    find.mockResolvedValue({ docs: [], totalDocs: 0 })
    const resolvers = createStableIdResolvers(payload)

    const outcome = await resolvers.resolveManyIdsByStableIds('tags', ['a', 'b'])
    expect(outcome.ids).toHaveLength(0)
    expect(outcome.missing).toEqual(['a', 'b'])
  })

  it('caches resolveStableIdById results', async () => {
    findByID.mockResolvedValue({ id: 'doc-2', stableId: 's-2' })
    const resolvers = createStableIdResolvers(payload)

    const first = await resolvers.resolveStableIdById('cities', 'doc-2')
    const second = await resolvers.resolveStableIdById('cities', 'doc-2')

    expect(first).toBe('s-2')
    expect(second).toBe('s-2')
    expect(findByID).toHaveBeenCalledTimes(1)
  })
})

describe('upsertByStableId', () => {
  const find = vi.fn()
  const findVersions = vi.fn()
  const create = vi.fn()
  const update = vi.fn()
  const payload = {
    find,
    findVersions,
    create,
    update,
  } as unknown as Payload

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('creates when no existing doc', async () => {
    find.mockResolvedValue({ totalDocs: 0, docs: [] })
    create.mockResolvedValue({ id: 'new-id' })

    const result = await upsertByStableId(payload, 'clinics', { stableId: 's-1', name: 'Clinic' })
    expect(result.created).toBe(true)
    expect(result.updated).toBe(false)
    expect(create).toHaveBeenCalled()
  })

  it('updates when doc exists', async () => {
    find.mockResolvedValue({ totalDocs: 1, docs: [{ id: 'existing-id' }] })
    update.mockResolvedValue({ id: 'existing-id', name: 'Updated' })

    const result = await upsertByStableId(payload, 'clinics', { stableId: 's-1', name: 'Clinic' })
    expect(result.created).toBe(false)
    expect(result.updated).toBe(true)
    expect(update).toHaveBeenCalledWith({
      collection: 'clinics',
      id: 'existing-id',
      data: { stableId: 's-1', name: 'Clinic' },
      overrideAccess: true,
      context: {
        disableRevalidate: true,
        seedMediaExpectedNoSuchKeyRecovery: false,
      },
      req: {
        context: {
          disableRevalidate: true,
          seedMediaExpectedNoSuchKeyRecovery: false,
        },
      },
    })
  })

  it('skips an intermediate seed snapshot that already exists in version history', async () => {
    find.mockResolvedValue({ totalDocs: 1, docs: [{ id: 'existing-id' }] })
    findVersions.mockResolvedValue({
      docs: [
        {
          version: {
            stableId: 'seed-review-06',
            publicMeasure: 'placeholder',
            publicComment: null,
          },
        },
      ],
    })

    const result = await upsertByStableId(
      payload,
      'reviews',
      {
        stableId: 'seed-review-06',
        publicMeasure: 'placeholder',
        publicComment: null,
      },
      { policy: { skipIfVersionMatches: true } },
    )

    expect(result).toEqual({ created: false, updated: false })
    expect(findVersions).toHaveBeenCalledWith({
      collection: 'reviews',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      where: { parent: { equals: 'existing-id' } },
    })
    expect(update).not.toHaveBeenCalled()
  })

  it('updates a terminal seed snapshot when only an older version matches', async () => {
    find.mockResolvedValue({
      totalDocs: 1,
      docs: [
        {
          id: 'existing-id',
          stableId: 'seed-review-06',
          publicMeasure: 'placeholder',
          publicComment: null,
        },
      ],
    })
    findVersions.mockResolvedValue({
      docs: [
        {
          version: {
            stableId: 'seed-review-06',
            publicMeasure: 'redaction',
            publicComment: 'Care was otherwise excellent.',
          },
        },
      ],
    })
    update.mockResolvedValue({ id: 'existing-id' })

    const result = await upsertByStableId(
      payload,
      'reviews',
      {
        stableId: 'seed-review-06',
        publicMeasure: 'redaction',
        publicComment: 'Care was otherwise excellent.',
      },
      { policy: { skipIfCurrentMatches: true } },
    )

    expect(result).toEqual({ created: false, updated: true })
    expect(findVersions).not.toHaveBeenCalled()
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'reviews',
        id: 'existing-id',
        data: {
          stableId: 'seed-review-06',
          publicMeasure: 'redaction',
          publicComment: 'Care was otherwise excellent.',
        },
      }),
    )
  })

  it('skips a terminal seed snapshot when the current document matches', async () => {
    find.mockResolvedValue({
      totalDocs: 1,
      docs: [
        {
          id: 'existing-id',
          stableId: 'seed-review-06',
          publicMeasure: 'redaction',
          publicComment: 'Care was otherwise excellent.',
        },
      ],
    })

    const result = await upsertByStableId(
      payload,
      'reviews',
      {
        stableId: 'seed-review-06',
        publicMeasure: 'redaction',
        publicComment: 'Care was otherwise excellent.',
      },
      { policy: { skipIfCurrentMatches: true } },
    )

    expect(result).toEqual({ created: false, updated: false })
    expect(findVersions).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
  })

  it('reconciles a review response by its unique review while preserving the existing stable ID', async () => {
    find.mockResolvedValueOnce({ totalDocs: 0, docs: [] }).mockResolvedValueOnce({
      totalDocs: 1,
      docs: [
        {
          id: 'existing-response-id',
          stableId: 'generated-response-id',
          review: 'review-id',
          moderationStatus: 'pending',
        },
      ],
    })
    update.mockResolvedValue({ id: 'existing-response-id' })

    const result = await upsertByStableId(
      payload,
      'reviewResponses',
      {
        stableId: 'seed-review-response-id',
        review: 'review-id',
        moderationStatus: 'approved',
      },
      {
        policy: {
          reconcileByUniqueFields: ['review'],
          skipIfCurrentMatches: true,
        },
      },
    )

    expect(result).toEqual({ created: false, updated: true })
    expect(find).toHaveBeenNthCalledWith(2, {
      collection: 'reviewResponses',
      depth: 0,
      where: { review: { equals: 'review-id' } },
      limit: 2,
      trash: true,
      overrideAccess: true,
    })
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'reviewResponses',
        id: 'existing-response-id',
        data: {
          stableId: 'generated-response-id',
          review: 'review-id',
          moderationStatus: 'approved',
        },
      }),
    )
  })

  it('skips a reconciled review response when its current workflow snapshot matches', async () => {
    find.mockResolvedValueOnce({ totalDocs: 0, docs: [] }).mockResolvedValueOnce({
      totalDocs: 1,
      docs: [
        {
          id: 'existing-response-id',
          stableId: 'generated-response-id',
          review: 'review-id',
          moderationStatus: 'approved',
        },
      ],
    })

    const result = await upsertByStableId(
      payload,
      'reviewResponses',
      {
        stableId: 'seed-review-response-id',
        review: 'review-id',
        moderationStatus: 'approved',
      },
      {
        policy: {
          reconcileByUniqueFields: ['review'],
          skipIfCurrentMatches: true,
        },
      },
    )

    expect(result).toEqual({ created: false, updated: false })
    expect(update).not.toHaveBeenCalled()
  })
})

describe('resetCollections', () => {
  const find = vi.fn()
  const update = vi.fn()
  const deleteDocuments = vi.fn()
  const collectionConfigs = [
    {
      slug: 'platformStaff',
      fields: [{ name: 'profileImage', type: 'upload', relationTo: 'userProfileMedia' }],
    },
    {
      slug: 'clinicStaff',
      fields: [
        { name: 'profileImage', type: 'upload', relationTo: 'userProfileMedia' },
        { name: 'clinic', type: 'relationship', relationTo: 'clinics' },
      ],
    },
    {
      slug: 'patients',
      fields: [
        { name: 'profileImage', type: 'upload', relationTo: 'userProfileMedia' },
        { name: 'country', type: 'relationship', relationTo: 'countries' },
      ],
    },
  ]

  const payload = {
    config: {
      collections: collectionConfigs,
    },
    delete: deleteDocuments,
    find,
    logger: {
      info: vi.fn(),
    },
    update,
  } as unknown as Payload

  afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
    revokeResetClinicAssignment.mockReset()
    find.mockResolvedValue({ docs: [] })
    update.mockResolvedValue({ id: 'updated' })
    deleteDocuments.mockResolvedValue({ docs: [], errors: [] })
    vi.unstubAllEnvs()
  })

  it('throws for baseline reset in production', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    vi.stubEnv('NODE_ENV', 'production')

    await expect(resetCollections(payload, 'baseline')).rejects.toThrow(/seed reset is disabled in this runtime/i)
    expect(deleteDocuments).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(find).not.toHaveBeenCalled()
    expect(createStorage).not.toHaveBeenCalled()
  })

  it('throws for demo reset in production', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    vi.stubEnv('NODE_ENV', 'production')

    await expect(resetCollections(payload, 'demo')).rejects.toThrow(/demo reset is disabled in production/i)
    expect(deleteDocuments).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(find).not.toHaveBeenCalled()
    expect(createStorage).not.toHaveBeenCalled()
  })

  it('returns the post slugs that must be invalidated after reset', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', '')
    vi.stubEnv('NODE_ENV', 'test')
    find.mockImplementation(async ({ collection }: { collection: string }) => ({
      docs:
        collection === 'posts'
          ? [{ slug: ' old-post ' }, { slug: 'another-post' }, { slug: 'old-post' }, { slug: null }]
          : [],
    }))

    const result = await resetCollections(payload, 'demo')

    expect(result).toEqual({ affectedPostSlugs: ['another-post', 'old-post'] })
    expect(find).toHaveBeenCalledWith({
      collection: 'posts',
      depth: 0,
      overrideAccess: true,
      pagination: false,
      select: { slug: true },
      trash: true,
    })
  })

  it.each(['demo', 'baseline'] as const)(
    'protects stored data when a pending inquiry blocks %s reset',
    async (kind) => {
      vi.stubEnv('VERCEL_ENV', '')
      vi.stubEnv('DEPLOYMENT_ENVIRONMENT', '')
      vi.stubEnv('NODE_ENV', 'test')
      const now = new Date('2026-12-24T11:00:00.000Z')
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(now)
      const onPrepared = vi.fn()
      find.mockImplementation(async ({ collection }) => {
        if (collection === 'inquiryPreparations') return { docs: [{ id: 8 }] }
        if (collection === 'inquiryAttachments') return { docs: [{ id: 5, readyObjectKey: 'ready/file' }] }
        return { docs: [] }
      })

      await expect(resetCollections(payload, kind, { onPrepared })).rejects.toThrow(/pending inquiry/i)
      expect(find).toHaveBeenCalledWith(
        expect.objectContaining({
          collection: 'inquiryPreparations',
          where: {
            and: [
              { submittedInquiry: { exists: false } },
              { expiresAt: { greater_than: now.toISOString() } },
              {
                or:
                  kind === 'demo'
                    ? [{ doctor: { exists: true } }]
                    : [{ doctor: { exists: true } }, { treatment: { exists: true } }],
              },
            ],
          },
        }),
      )
      expect(onPrepared).not.toHaveBeenCalled()
      expect(deleteObjects).not.toHaveBeenCalled()
      expect(deleteDocuments).not.toHaveBeenCalled()
      expect(update).not.toHaveBeenCalled()
    },
  )

  it('rejects an inherited transaction before destructive reset work', async () => {
    await expect(resetCollections(payload, 'demo', { req: { transactionID: 'outer-owner' } })).rejects.toThrow(
      'independent native deletion owners',
    )
    expect(deleteDocuments).not.toHaveBeenCalled()
  })

  it.each([
    'clinicMedia',
    'doctorMedia',
    'doctors',
    'doctorspecialties',
    'doctortreatments',
    'clinicProfileDrafts',
    'clinictreatments',
    'treatments',
  ] as const)('deletes %s sequentially with separate native owners', async (mediaCollection) => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', '')
    vi.stubEnv('NODE_ENV', 'test')
    find.mockImplementation(async ({ collection, where }) => ({
      docs: collection === mediaCollection && !where?.active ? [{ id: 17 }, { id: 18 }] : [],
    }))
    let active = 0
    let maximumActive = 0
    deleteDocuments.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === mediaCollection) {
        active += 1
        maximumActive = Math.max(maximumActive, active)
        await Promise.resolve()
        active -= 1
      }
      return { docs: [], errors: [] }
    })
    await resetCollections(payload, mediaCollection === 'treatments' ? 'baseline' : 'demo')
    const deletions = deleteDocuments.mock.calls
      .map(([args]) => args)
      .filter(({ collection }) => collection === mediaCollection)
    expect(deletions.map(({ id }) => id)).toEqual([17, 18])
    expect(maximumActive).toBe(1)
    expect(deletions[0].req).not.toBe(deletions[1].req)
    for (const deletion of deletions) {
      expect(deletion).toMatchObject({ trash: true, req: { transactionID: undefined } })
      expect(deletion).not.toHaveProperty('disableTransaction')
    }
  })

  it('stops before destructive work when an active doctor has no clinic', async () => {
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    const onPrepared = vi.fn()
    find.mockImplementation(async ({ collection, where }) => {
      if (collection === 'platformStaff' && where.stableId) return { docs: [{ id: 20, role: 'admin' }] }
      if (collection === 'doctors' && where.active) return { docs: [{ id: 2, clinic: null }] }
      return { docs: [] }
    })

    await expect(resetCollections(payload, 'demo', { onPrepared })).rejects.toThrow('missing clinic for active doctor')
    expect(onPrepared).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(deleteDocuments).not.toHaveBeenCalled()
  })

  it('withdraws published profiles and deactivates remaining offers before unlinking demo pairs', async () => {
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    const events: string[] = []
    find.mockImplementation(async ({ collection, where }) => {
      if (collection === 'platformStaff' && where.stableId) return { docs: [{ id: 20, role: 'admin' }] }
      if (collection === 'clinics' && where.status) return { docs: [{ id: 1 }] }
      if (collection === 'clinictreatments' && where.active) return { docs: [{ id: 2 }] }
      return { docs: collection === 'doctortreatments' ? [{ id: 3 }] : [] }
    })
    update.mockImplementation(async ({ collection, data, user }) => {
      expect(user).toMatchObject({ collection: 'platformStaff', id: 20 })
      events.push(`${collection}:${String(data.status ?? data.active)}`)
    })
    deleteDocuments.mockImplementation(async ({ collection }) => {
      if (collection === 'doctortreatments') events.push('unlink')
      return { docs: [], errors: [] }
    })
    await resetCollections(payload, 'demo')
    expect(events).toEqual(['clinics:pending', 'clinictreatments:false', 'unlink'])
  })

  it('deletes demo collections in order for demo reset', async () => {
    find.mockImplementation(async ({ collection, where }) => ({
      docs:
        !where?.active &&
        [
          'clinicMedia',
          'doctorMedia',
          'doctors',
          'doctorspecialties',
          'doctortreatments',
          'clinicProfileDrafts',
          'clinictreatments',
        ].includes(collection)
          ? [{ id: 17 }]
          : [],
    }))
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', '')
    vi.stubEnv('NODE_ENV', 'test')

    const expectedOrder = [
      'reviewAppeals',
      'reviewResponses',
      'reviews',
      'inquiryLegalHolds',
      'inquiryDeletionProofs',
      'inquiryModerationEvents',
      'inquiryModerationCases',
      'inquiryAuditEvents',
      'inquiryReadPositions',
      'inquiryInternalNotes',
      'inquiryMessages',
      'inquiryAttachments',
      'inquiryConversations',
      'patientClinicInquiries',
      'favoriteclinics',
      'doctortreatments',
      'doctorspecialties',
      'clinictreatments',
      'clinicProfileDrafts',
      'clinicApplications',
      'clinicGalleryEntries',
      'clinicGalleryMedia',
      'doctorMedia',
      'doctors',
      'clinics',
      'clinicMedia',
      'posts',
      'userProfileMedia',
      'platformContentMedia',
    ]

    await resetCollections(payload, 'demo')

    const actualOrder = deleteDocuments.mock.calls.map((call: unknown[]) => {
      const args = call[0] as { collection: string }
      return args.collection
    })

    expect(actualOrder).toEqual(expectedOrder)
    for (const [args] of deleteDocuments.mock.calls) {
      if (
        [
          'clinicMedia',
          'doctorMedia',
          'doctors',
          'doctorspecialties',
          'doctortreatments',
          'clinicProfileDrafts',
          'clinictreatments',
        ].includes(args.collection)
      ) {
        expect(args).toMatchObject({ id: 17, trash: true, req: { transactionID: undefined } })
        expect(args).not.toHaveProperty('disableTransaction')
        continue
      }
      expect(args).toEqual(
        expect.objectContaining({
          context: expect.objectContaining({ seedReset: true, skipHooks: true }),
          disableTransaction: true,
        }),
      )
    }

    const platformContentMediaDelete = deleteDocuments.mock.calls.find((call: unknown[]) => {
      return (call[0] as { collection: string }).collection === 'platformContentMedia'
    })?.[0] as { trash: boolean; where: { stableId: { in: string[] } } } | undefined

    expect(platformContentMediaDelete?.trash).toBe(true)
    expect(platformContentMediaDelete?.where.stableId.in.length).toBeGreaterThan(0)
    expect(platformContentMediaDelete?.where.stableId.in).toEqual(expect.arrayContaining([expect.any(String)]))
  })

  it('publishes the reset cache scope before the first destructive mutation', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NODE_ENV', 'test')
    const events: string[] = []
    deleteDocuments.mockImplementation(async () => {
      events.push('delete')
      return { docs: [], errors: [] }
    })

    await resetCollections(payload, 'demo', {
      onPrepared: ({ affectedPostSlugs }) => {
        expect(affectedPostSlugs).toEqual([])
        events.push('prepared')
      },
    })

    expect(events[0]).toBe('prepared')
    expect(events[1]).toBe('delete')
  })

  it('preserves every principal and clears only resettable relations without Supabase synchronization', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NODE_ENV', 'test')

    find.mockImplementation(async ({ collection, where }: { collection: string; where?: Record<string, unknown> }) => {
      if (collection === 'clinics' || collection === 'posts' || collection === 'inquiryAttachments') return { docs: [] }
      if (collection === 'inquiryPreparations') return { docs: [] }
      if (collection === 'platformStaff') return { docs: [{ id: 'platform-1' }] }
      if (collection === 'clinicStaff') return { docs: [{ id: 7, clinic: 11 }] }
      if (collection === 'patients') return { docs: [{ id: 'patient-1' }] }
      if (
        [
          'clinicMedia',
          'doctorMedia',
          'doctors',
          'doctorspecialties',
          'doctortreatments',
          'clinicProfileDrafts',
          'clinictreatments',
        ].includes(collection)
      )
        return { docs: [] }
      throw new Error(`Unexpected find: ${collection}:${JSON.stringify(where)}`)
    })

    await resetCollections(payload, 'demo')

    expect(revokeResetClinicAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ payload, context: expect.objectContaining({ skipClinicStaffAuthSync: true }) }),
      7,
      11,
    )
    expect(update).toHaveBeenCalledTimes(3)
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'platformStaff',
        id: 'platform-1',
        data: { profileImage: null },
        context: expect.objectContaining({ skipClinicStaffAuthSync: true }),
      }),
    )
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'clinicStaff',
        id: 7,
        data: { profileImage: null },
        context: expect.objectContaining({ skipClinicStaffAuthSync: true }),
      }),
    )
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'patients',
        id: 'patient-1',
        data: { profileImage: null },
      }),
    )

    const deletedCollections = deleteDocuments.mock.calls.map((call: unknown[]) => {
      return (call[0] as { collection: string }).collection
    })
    expect(deletedCollections).not.toContain('search')
    expect(deletedCollections).not.toContain('platformStaff')
    expect(deletedCollections).not.toContain('clinicStaff')
    expect(deletedCollections).not.toContain('patients')
  })

  it('clears baseline-only patient country relations before deleting countries', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NODE_ENV', 'test')

    find.mockImplementation(async ({ collection, where }: { collection: string; where?: Record<string, unknown> }) => {
      if (collection === 'clinics' || collection === 'posts' || collection === 'inquiryAttachments') return { docs: [] }
      if (collection === 'patients' && where && 'country' in where) return { docs: [{ id: 'patient-1' }] }
      return { docs: [] }
    })

    await resetCollections(payload, 'baseline')

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'patients',
        id: 'patient-1',
        data: { country: null },
      }),
    )
  })

  it('fails preflight before any mutation when a protected relation becomes required', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NODE_ENV', 'test')

    const unsafePayload = {
      ...payload,
      config: {
        collections: collectionConfigs.map((collection) =>
          collection.slug === 'clinicStaff'
            ? {
                ...collection,
                fields: collection.fields.map((field) =>
                  field.name === 'clinic' ? { ...field, required: true } : field,
                ),
              }
            : collection,
        ),
      },
    } as unknown as Payload

    await expect(resetCollections(unsafePayload, 'demo')).rejects.toThrow(
      /clinicStaff\.clinic cannot be cleared safely/,
    )
    expect(update).not.toHaveBeenCalled()
    expect(deleteDocuments).not.toHaveBeenCalled()
  })

  it('rejects an invalid staff clinic reference before files, account changes, or deletion', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    find.mockImplementation(async ({ collection, where }) => ({
      docs: collection === 'clinicStaff' && where && 'clinic' in where ? [{ id: 7, clinic: null }] : [],
    }))
    await expect(resetCollections(payload, 'demo')).rejects.toThrow(
      'Seed reset preflight failed: invalid staff clinic reference',
    )
    expect(deleteObjects).not.toHaveBeenCalled()
    expect(revokeResetClinicAssignment).not.toHaveBeenCalled()
    expect(update).not.toHaveBeenCalled()
    expect(deleteDocuments).not.toHaveBeenCalled()
  })

  it('surfaces Payload lifecycle delete errors instead of continuing', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NODE_ENV', 'test')
    deleteDocuments.mockResolvedValueOnce({ docs: [], errors: [{ id: 'appeal-1', message: 'blocked' }] })

    await expect(resetCollections(payload, 'demo')).rejects.toThrow(
      /Seed reset failed while deleting reviewAppeals: document IDs appeal-1/,
    )
    expect(deleteDocuments).toHaveBeenCalledTimes(1)
  })

  it('cleans attachment files after preparation and before account updates or collection deletion', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    const events: string[] = []
    find.mockImplementation(async ({ collection, where }: { collection: string; where?: Record<string, unknown> }) => ({
      docs:
        collection === 'inquiryAttachments'
          ? [{ id: 42, draftObjectKey: 'draft/42', readyObjectKey: 'ready/42' }]
          : collection === 'clinicStaff' && where && 'clinic' in where
            ? [{ id: 7, clinic: 11 }]
            : [],
    }))
    deleteObjects.mockImplementation(async () => {
      events.push('files')
    })
    revokeResetClinicAssignment.mockImplementation(async () => {
      events.push('account')
    })
    deleteDocuments.mockImplementation(async () => {
      events.push('documents')
      return { docs: [], errors: [] }
    })
    await resetCollections(payload, 'demo', {
      onPrepared: () => {
        events.push('prepared')
      },
    })
    expect(events.slice(0, 4)).toEqual(['prepared', 'files', 'account', 'documents'])
    expect(revokeResetClinicAssignment).toHaveBeenCalledWith(expect.any(Object), 7, 11)
    expect(deleteObjects).toHaveBeenCalledWith(['draft/42', 'ready/42'])
  })

  it('keeps attachment metadata and account relations after storage failure and retries the same files', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    find.mockImplementation(async ({ collection, where }: { collection: string; where?: Record<string, unknown> }) => ({
      docs:
        collection === 'inquiryAttachments'
          ? [{ id: 42, draftObjectKey: 'private/42' }]
          : collection === 'clinicStaff' && where && 'clinic' in where
            ? [{ id: 7, clinic: 11 }]
            : [],
    }))
    deleteObjects.mockRejectedValueOnce(new Error('private key or signed URL'))
    await expect(resetCollections(payload, 'demo')).rejects.toThrow(
      'Seed reset failed during file cleanup of inquiryAttachments:42',
    )
    expect(update).not.toHaveBeenCalled()
    expect(revokeResetClinicAssignment).not.toHaveBeenCalled()
    expect(deleteDocuments).not.toHaveBeenCalled()
    deleteObjects.mockResolvedValue(undefined)
    await resetCollections(payload, 'demo')
    expect(deleteObjects).toHaveBeenCalledTimes(2)
    expect(revokeResetClinicAssignment).toHaveBeenCalledOnce()
    expect(revokeResetClinicAssignment).toHaveBeenCalledWith(expect.any(Object), 7, 11)
    expect(deleteDocuments).toHaveBeenCalledWith(expect.objectContaining({ collection: 'inquiryAttachments' }))
  })

  it.each(['demo', 'baseline'] as const)(
    'rejects an unreadable other media list before mutations for %s',
    async (kind) => {
      vi.stubEnv('VERCEL_ENV', '')
      vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
      const original = seedLoader.loadSeedFile
      const spy = vi.spyOn(seedLoader, 'loadSeedFile').mockImplementation(async (source, name) => {
        if (source !== kind && name === 'platformContentMedia') throw new Error('Invalid seed media file')
        return original(source, name)
      })
      const onPrepared = vi.fn()
      try {
        await expect(resetCollections(payload, kind, { onPrepared })).rejects.toThrow('Invalid seed media file')
        expect(onPrepared).not.toHaveBeenCalled()
        expect(deleteObjects).not.toHaveBeenCalled()
        expect(update).not.toHaveBeenCalled()
        expect(deleteDocuments).not.toHaveBeenCalled()
      } finally {
        spy.mockRestore()
      }
    },
  )

  it.each(['demo', 'baseline'] as const)(
    'preserves baseline media and skips an empty difference for %s',
    async (kind) => {
      vi.stubEnv('VERCEL_ENV', '')
      vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
      const original = seedLoader.loadSeedFile
      const spy = vi.spyOn(seedLoader, 'loadSeedFile').mockImplementation(async (source, name) => {
        if (name === 'platformContentMedia') return [{ stableId: 'shared' }]
        return original(source, name)
      })
      try {
        await resetCollections(payload, kind)
        expect(deleteDocuments.mock.calls.map(([args]) => args.collection)).not.toContain('platformContentMedia')
      } finally {
        spy.mockRestore()
      }
    },
  )

  it.each(['demo', 'baseline'] as const)('deletes only demo-only media for %s', async (kind) => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    const original = seedLoader.loadSeedFile
    const spy = vi.spyOn(seedLoader, 'loadSeedFile').mockImplementation(async (source, name) => {
      if (name === 'platformContentMedia')
        return (source === 'baseline' ? ['baseline', 'shared'] : ['demo', 'shared']).map((stableId) => ({ stableId }))
      return original(source, name)
    })
    try {
      await resetCollections(payload, kind)
      expect(deleteDocuments).toHaveBeenCalledWith(
        expect.objectContaining({ collection: 'platformContentMedia', where: { stableId: { in: ['demo'] } } }),
      )
    } finally {
      spy.mockRestore()
    }
  })

  it('deletes demo then baseline collections for baseline reset', async () => {
    find.mockImplementation(async ({ collection, where }) => ({
      docs:
        !where?.active &&
        [
          'clinicMedia',
          'doctorMedia',
          'doctors',
          'doctorspecialties',
          'doctortreatments',
          'clinicProfileDrafts',
          'clinictreatments',
          'treatments',
        ].includes(collection)
          ? [{ id: 17 }]
          : [],
    }))
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', '')
    vi.stubEnv('NODE_ENV', 'test')

    const expectedOrder = [
      'reviewAppeals',
      'reviewResponses',
      'reviews',
      'inquiryLegalHolds',
      'inquiryDeletionProofs',
      'inquiryModerationEvents',
      'inquiryModerationCases',
      'inquiryAuditEvents',
      'inquiryReadPositions',
      'inquiryInternalNotes',
      'inquiryMessages',
      'inquiryAttachments',
      'inquiryConversations',
      'patientClinicInquiries',
      'favoriteclinics',
      'doctortreatments',
      'doctorspecialties',
      'clinictreatments',
      'clinicProfileDrafts',
      'clinicApplications',
      'clinicGalleryEntries',
      'clinicGalleryMedia',
      'doctorMedia',
      'doctors',
      'clinics',
      'clinicMedia',
      'posts',
      'userProfileMedia',
      'treatments',
      'categories',
      'tags',
      'accreditation',
      'medical-specialties',
      'cities',
      'countries',
      'platformContentMedia',
    ]

    await resetCollections(payload, 'baseline')

    const actualOrder = deleteDocuments.mock.calls.map((call: unknown[]) => {
      const args = call[0] as { collection: string }
      return args.collection
    })

    expect(actualOrder).toEqual(expectedOrder)
    const baselineMedia = await loadSeedFile('baseline', 'platformContentMedia')
    const demoMedia = await loadSeedFile('demo', 'platformContentMedia')
    const baselineIds = new Set(baselineMedia.map((record) => record.stableId))
    const expectedStableIds = demoMedia
      .map((record) => record.stableId)
      .filter((id) => !baselineIds.has(id))
      .sort()
    expect(deleteDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'platformContentMedia',
        where: { stableId: { in: expectedStableIds } },
      }),
    )
  })
})
