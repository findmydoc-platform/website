import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Payload, PayloadRequest } from 'payload'
import type { CollectionImportOptions, CollectionImportResult } from '@/endpoints/seed/utils/import-collection'
import type { SeedQueueJobInput } from '@/endpoints/seed/utils/job-types'
import { createMockPayload, createMockReq } from '../../helpers/testHelpers'
import { mockUsers } from '../../helpers/mockUsers'

const importCollection = vi.hoisted(() =>
  vi.fn<(options: CollectionImportOptions) => Promise<CollectionImportResult>>(),
)
const resetCollections = vi.hoisted(() => vi.fn())

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

vi.mock('@/endpoints/seed/utils/import-collection', () => ({ importCollection }))
vi.mock('@/endpoints/seed/utils/reset', () => ({ resetCollections }))

import { seedChunkTask } from '@/endpoints/seed/tasks/seedChunkTask'
import {
  createSeedRunRecord,
  loadSeedRunRecord,
  registerSeedRunJob,
  saveSeedRunRecord,
} from '@/endpoints/seed/utils/state'

describe('seedChunkTask', () => {
  beforeEach(() => {
    importCollection.mockReset()
    importCollection.mockResolvedValue({
      name: 'posts',
      created: 0,
      updated: 1,
      warnings: [],
      failures: [],
    })
    resetCollections.mockReset()
    resetCollections.mockResolvedValue({ affectedPostSlugs: [] })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('refuses to activate demo doctors when the configured platform operator is missing', async () => {
    const payload = createMockPayload()
    const runId = 'missing-operator'
    const queue = `seed:${runId}`
    const input: SeedQueueJobInput = {
      runId,
      type: 'demo',
      reset: false,
      queue,
      kind: 'collection',
      collection: 'doctors',
      fileName: 'doctors',
      stepName: 'doctor-activation',
      reqUserStableId: 'seed-platform-admin',
    }
    const api = payload as unknown as Payload
    await saveSeedRunRecord(api, createSeedRunRecord({ ...input, totalJobs: 1 }))
    await registerSeedRunJob(api, runId, {
      ...input,
      id: '1',
      order: 1,
      status: 'queued',
      input,
      createdAt: new Date().toISOString(),
      created: 0,
      updated: 0,
      warnings: [],
      failures: [],
    })
    payload.find.mockResolvedValue({ docs: [], totalDocs: 0 })
    await expect(
      seedChunkTask.handler({
        input,
        job: { id: '1' },
        req: createMockReq(mockUsers.platform(), payload) as PayloadRequest,
      }),
    ).rejects.toThrow('Missing platformStaff')
    expect(importCollection).not.toHaveBeenCalled()
  })

  it('passes localized field metadata to collection imports', async () => {
    const payload = createMockPayload()
    const runId = 'seed-run-localized-posts'
    const queue = `seed:${runId}`
    const localizedFields = ['title', 'content', 'excerpt', 'meta.title', 'meta.description']
    const input: SeedQueueJobInput = {
      runId,
      type: 'demo',
      reset: false,
      queue,
      title: 'Posts',
      stepName: 'posts',
      kind: 'collection',
      collection: 'posts',
      fileName: 'posts',
      stableIds: ['11111111-1111-1111-1111-111111111111'],
      localizedFields,
    }

    const record = createSeedRunRecord({
      runId,
      type: 'demo',
      reset: false,
      queue,
      totalJobs: 1,
    })
    await saveSeedRunRecord(payload as unknown as Payload, record)
    await registerSeedRunJob(payload as unknown as Payload, runId, {
      id: 'job-1',
      order: 1,
      status: 'queued',
      input,
      queue,
      title: 'Posts',
      stepName: 'posts',
      kind: 'collection',
      collection: 'posts',
      fileName: 'posts',
      createdAt: '2026-05-04T12:00:00.000Z',
      created: 0,
      updated: 0,
      warnings: [],
      failures: [],
    })

    await seedChunkTask.handler({
      input,
      job: { id: 'job-1' },
      req: createMockReq(mockUsers.platform(), payload) as PayloadRequest,
    })

    expect(importCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'posts',
        fileName: 'posts',
        localizedFields,
      }),
    )
  })

  it('persists post slug scope before collection writes', async () => {
    const payload = createMockPayload()
    const runId = 'seed-run-prepared-post-scope'
    const queue = `seed:${runId}`
    const input: SeedQueueJobInput = {
      runId,
      type: 'demo',
      reset: false,
      queue,
      title: 'Posts',
      stepName: 'posts',
      kind: 'collection',
      collection: 'posts',
      fileName: 'posts',
    }
    const record = createSeedRunRecord({
      runId,
      type: 'demo',
      reset: false,
      queue,
      totalJobs: 1,
    })
    await saveSeedRunRecord(payload as unknown as Payload, record)
    await registerSeedRunJob(payload as unknown as Payload, runId, {
      id: 'job-prepared-posts',
      order: 1,
      status: 'queued',
      input,
      queue,
      title: 'Posts',
      stepName: 'posts',
      kind: 'collection',
      collection: 'posts',
      fileName: 'posts',
      createdAt: '2026-08-16T09:00:00.000Z',
      created: 0,
      updated: 0,
      warnings: [],
      failures: [],
    })
    importCollection.mockImplementationOnce(async (options) => {
      await options.onPrepared?.({ affectedPostSlugs: ['new-post', 'old-post'] })
      const preparedRun = await loadSeedRunRecord(payload as unknown as Payload, runId)
      expect(preparedRun?.jobs[0]?.output).toMatchObject({
        status: 'running',
        affectedPostSlugs: ['new-post', 'old-post'],
      })

      throw new Error('Worker exited after first write')
    })

    await expect(
      seedChunkTask.handler({
        input,
        job: { id: 'job-prepared-posts' },
        req: createMockReq(mockUsers.platform(), payload) as PayloadRequest,
      }),
    ).rejects.toThrow('Worker exited after first write')

    const failedRun = await loadSeedRunRecord(payload as unknown as Payload, runId)
    expect(failedRun?.jobs[0]?.output).toMatchObject({
      affectedPostSlugs: ['new-post', 'old-post'],
    })
  })

  it('passes the configured upsert policy to collection imports', async () => {
    const payload = createMockPayload()
    const runId = 'seed-run-upsert-policy'
    const queue = `seed:${runId}`
    const upsertPolicy = {
      recreateUploadOnRelationDrift: ['user', 'createdBy'],
    }
    const input: SeedQueueJobInput = {
      runId,
      type: 'demo',
      reset: false,
      queue,
      title: 'User profile media',
      stepName: 'user-profile-media',
      kind: 'collection',
      collection: 'userProfileMedia',
      fileName: 'userProfileMedia',
      upsertPolicy,
    }

    const record = createSeedRunRecord({
      runId,
      type: 'demo',
      reset: false,
      queue,
      totalJobs: 1,
    })
    await saveSeedRunRecord(payload as unknown as Payload, record)
    await registerSeedRunJob(payload as unknown as Payload, runId, {
      id: 'job-upsert-policy',
      order: 1,
      status: 'queued',
      input,
      queue,
      title: 'User profile media',
      stepName: 'user-profile-media',
      kind: 'collection',
      collection: 'userProfileMedia',
      fileName: 'userProfileMedia',
      createdAt: '2026-07-30T12:00:00.000Z',
      created: 0,
      updated: 0,
      warnings: [],
      failures: [],
    })

    await seedChunkTask.handler({
      input,
      job: { id: 'job-upsert-policy' },
      req: createMockReq(mockUsers.platform(), payload) as PayloadRequest,
    })

    expect(importCollection).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'userProfileMedia',
        upsertPolicy,
      }),
    )
  })

  it('forwards the authenticated request to principal-safe reset jobs', async () => {
    vi.stubEnv('VERCEL_ENV', '')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
    vi.stubEnv('NODE_ENV', 'test')

    const payload = createMockPayload()
    const runId = 'seed-run-reset-preserve-actor'
    const queue = `seed:${runId}`
    const input: SeedQueueJobInput = {
      runId,
      type: 'demo',
      reset: true,
      queue,
      title: 'Reset demo data',
      stepName: 'reset',
      kind: 'reset',
    }

    const record = createSeedRunRecord({
      runId,
      type: 'demo',
      reset: true,
      queue,
      totalJobs: 1,
    })
    await saveSeedRunRecord(payload as unknown as Payload, record)
    await registerSeedRunJob(payload as unknown as Payload, runId, {
      id: 'job-reset',
      order: 1,
      status: 'queued',
      input,
      queue,
      title: 'Reset demo data',
      stepName: 'reset',
      kind: 'reset',
      createdAt: '2026-07-13T10:00:00.000Z',
      created: 0,
      updated: 0,
      warnings: [],
      failures: [],
    })

    resetCollections.mockImplementation(async (_payload, _kind, options) => {
      const result = { affectedPostSlugs: ['retired-post'] }
      await options.onPrepared(result)
      return result
    })
    const req = createMockReq(mockUsers.platform(42), payload) as PayloadRequest

    const result = await seedChunkTask.handler({
      input,
      job: { id: 'job-reset' },
      req,
    })

    expect(resetCollections).toHaveBeenCalledWith(payload, 'demo', {
      req,
      onPrepared: expect.any(Function),
    })
    expect(result).toMatchObject({
      output: {
        runId,
        jobId: 'job-reset',
        kind: 'reset',
        status: 'succeeded',
        affectedPostSlugs: ['retired-post'],
        publicWorkStarted: true,
      },
    })
  })

  it.each(['doctor delete failed', 'Seed reset failed during file cleanup of inquiryAttachments:42'])(
    'persists reset scope and fails the job cleanly after %s',
    async (message) => {
      vi.stubEnv('VERCEL_ENV', '')
      vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'test')
      vi.stubEnv('NODE_ENV', 'test')

      const payload = createMockPayload()
      const runId = 'seed-run-reset-partial-failure'
      const queue = `seed:${runId}`
      const input: SeedQueueJobInput = {
        runId,
        type: 'demo',
        reset: true,
        queue,
        title: 'Reset demo data',
        stepName: 'reset',
        kind: 'reset',
      }
      const record = createSeedRunRecord({ runId, type: 'demo', reset: true, queue, totalJobs: 1 })
      await saveSeedRunRecord(payload as unknown as Payload, record)
      await registerSeedRunJob(payload as unknown as Payload, runId, {
        id: 'job-reset',
        order: 1,
        status: 'queued',
        input,
        queue,
        title: 'Reset demo data',
        stepName: 'reset',
        kind: 'reset',
        createdAt: '2026-08-16T10:00:00.000Z',
        created: 0,
        updated: 0,
        warnings: [],
        failures: [],
      })
      resetCollections.mockImplementation(async (_payload, _kind, options) => {
        await options.onPrepared({ affectedPostSlugs: ['retired-post'] })
        throw new Error(message)
      })

      const result = await seedChunkTask.handler({
        input,
        job: { id: 'job-reset' },
        req: createMockReq(mockUsers.platform(42), payload) as PayloadRequest,
      })

      expect(result).toEqual({ state: 'failed', errorMessage: message })
      const storedRun = await loadSeedRunRecord(payload as unknown as Payload, runId)
      expect(storedRun).toMatchObject({
        status: 'failed',
        jobs: [
          {
            id: 'job-reset',
            status: 'failed',
            output: {
              affectedPostSlugs: ['retired-post'],
              publicWorkStarted: true,
              status: 'failed',
            },
          },
        ],
      })
    },
  )

  it('blocks demo chunk execution in production before importing records', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    vi.stubEnv('NODE_ENV', 'production')

    const payload = createMockPayload()
    const runId = 'seed-run-production-demo'
    const queue = `seed:${runId}`
    const input: SeedQueueJobInput = {
      runId,
      type: 'demo',
      reset: false,
      queue,
      title: 'Clinics',
      stepName: 'clinics',
      kind: 'collection',
      collection: 'clinics',
      fileName: 'clinics',
      stableIds: ['seed-clinic-istanbul-bosphorus'],
    }

    const record = createSeedRunRecord({
      runId,
      type: 'demo',
      reset: false,
      queue,
      totalJobs: 1,
    })
    await saveSeedRunRecord(payload as unknown as Payload, record)
    await registerSeedRunJob(payload as unknown as Payload, runId, {
      id: 'job-1',
      order: 1,
      status: 'queued',
      input,
      queue,
      title: 'Clinics',
      stepName: 'clinics',
      kind: 'collection',
      collection: 'clinics',
      fileName: 'clinics',
      createdAt: '2026-05-20T10:00:00.000Z',
      created: 0,
      updated: 0,
      warnings: [],
      failures: [],
    })

    const result = await seedChunkTask.handler({
      input,
      job: { id: 'job-1' },
      req: createMockReq(mockUsers.platform(), payload) as PayloadRequest,
    })

    expect(result).toEqual({
      state: 'failed',
      errorMessage: 'Demo seeding is disabled in production runtime',
    })
    expect(importCollection).not.toHaveBeenCalled()
  })
})
