import type { Payload } from 'payload'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cleanupClinicGalleryDraftMedia,
  CLINIC_GALLERY_CLEANUP_BATCH_SIZE,
  CLINIC_GALLERY_CLEANUP_CONCURRENCY,
  CLINIC_GALLERY_CLEANUP_RETRY_DELAYS_MS,
} from '@/features/clinicDashboard/gallery/cleanup'

const sendPostHogException = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('@/posthog/api', () => ({ sendPostHogException }))

const buildPayload = (deleteImplementation: (id: unknown) => Promise<unknown>) =>
  ({
    findByID: vi.fn(async ({ id }) => ({ id, clinic: 1, status: 'draft' })),
    find: vi.fn(async () => ({ docs: [] })),
    delete: vi.fn(async ({ id }) => deleteImplementation(id)),
    logger: {
      error: vi.fn(),
    },
  }) as unknown as Payload

describe('clinic gallery draft cleanup', () => {
  beforeEach(() => vi.clearAllMocks())
  it('caps a batch at twelve IDs and deletes at most three objects concurrently', async () => {
    const pending: Array<() => void> = []
    const started: string[] = []
    const payload = buildPayload((id) => {
      started.push(String(id))
      return new Promise<void>((resolve) => pending.push(resolve))
    })
    const ids = Array.from({ length: CLINIC_GALLERY_CLEANUP_BATCH_SIZE + 1 }, (_, index) => String(index + 1))

    vi.useFakeTimers()
    try {
      const cleanup = cleanupClinicGalleryDraftMedia(payload, 1, ids, 'gallery-read')
      for (let completed = 0; completed < 12; completed += 1) {
        await vi.advanceTimersByTimeAsync(0)
        if (completed === 0) expect(started).toHaveLength(CLINIC_GALLERY_CLEANUP_CONCURRENCY)
        expect(started.length - completed).toBeLessThanOrEqual(3)
        expect(pending.length).toBeGreaterThan(0)
        pending.shift()!()
      }

      await vi.advanceTimersByTimeAsync(0)
      expect(started).toHaveLength(12)
      expect(new Set(started)).toEqual(new Set(ids.slice(0, 12)))
      await cleanup
    } finally {
      vi.useRealTimers()
    }
  })

  it('rechecks eligibility for every attempt and uses the two retry delays', async () => {
    const payload = buildPayload(async () => {
      throw Object.assign(new Error('Serialization aborted'), { code: '40001' })
    })
    const sleep = vi.fn().mockResolvedValue(undefined)

    await expect(
      cleanupClinicGalleryDraftMedia(payload, 1, ['9'], 'discard', {
        random: () => 0.5,
        sleep,
      }),
    ).resolves.toBeUndefined()

    expect(payload.findByID).toHaveBeenCalledTimes(3)
    expect(payload.find).toHaveBeenCalledTimes(3)
    expect(payload.delete).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map(([delay]) => delay)).toEqual([...CLINIC_GALLERY_CLEANUP_RETRY_DELAYS_MS])
    expect(payload.logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        attemptCount: 3,
        event: 'clinic_gallery.media_cleanup_failed',
        mediaId: '9',
        reason: 'discard',
      }),
      'Clinic gallery media cleanup failed',
    )
    expect(sendPostHogException).toHaveBeenCalledOnce()
  })

  it('does not retry an external cleanup with an unknown outcome', async () => {
    const payload = buildPayload(async () => {
      throw new Error('Object cleanup unavailable')
    })
    const sleep = vi.fn()
    await cleanupClinicGalleryDraftMedia(payload, 1, ['9'], 'discard', { sleep })
    expect(payload.delete).toHaveBeenCalledOnce()
    expect(sleep).not.toHaveBeenCalled()
  })

  it('does not delete a draft that becomes referenced', async () => {
    const payload = buildPayload(async () => ({}))
    vi.mocked(payload.find).mockResolvedValueOnce({ docs: [{ id: 1 }] } as never)

    await cleanupClinicGalleryDraftMedia(payload, 1, ['9'], 'gallery-save')

    expect(payload.delete).not.toHaveBeenCalled()
  })
})
