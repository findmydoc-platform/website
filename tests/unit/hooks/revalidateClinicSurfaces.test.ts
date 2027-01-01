import { beforeEach, describe, expect, it, vi } from 'vitest'
import { revalidatePath, revalidateTag } from 'next/cache'
import type { PayloadRequest } from 'payload'

const afterMock = vi.hoisted(() => vi.fn())
vi.mock('next/server', () => ({ after: afterMock }))

import { Tags } from '@/collections/Tags'
import {
  dispatchClinicPairChangeRevalidation,
  dispatchClinicTreatmentChangeRevalidation,
  dispatchDoctorJoinChangeRevalidation,
  dispatchReviewChangeRevalidation,
  revalidateClinicChange,
  revalidateClinicDelete,
  revalidateClinicMediaChange,
} from '@/hooks/revalidateClinicSurfaces'
import { createMockReq } from '../helpers/testHelpers'

type ClinicDoc = {
  id: string | number
  slug: string
  status: 'draft' | 'pending' | 'approved' | 'rejected'
}

const buildReq = (context: Record<string, unknown> = {}): PayloadRequest =>
  createMockReq(null, undefined, {
    context,
  })

const getPathCalls = () => vi.mocked(revalidatePath).mock.calls.map(([path]) => path)
const getTagCalls = () => vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)

type AfterChangeArgs = Parameters<typeof revalidateClinicChange>[0]
type AfterDeleteArgs = Parameters<typeof revalidateClinicDelete>[0]
type MediaAfterChangeArgs = Parameters<typeof revalidateClinicMediaChange>[0]

const buildAfterChangeArgs = (args: {
  doc: ClinicDoc
  previousDoc?: ClinicDoc
  req: PayloadRequest
}): AfterChangeArgs => ({
  collection: { slug: 'clinics' } as unknown as AfterChangeArgs['collection'],
  context: args.req.context,
  data: {},
  doc: args.doc,
  operation: 'update',
  previousDoc: args.previousDoc,
  req: args.req,
})

const buildAfterDeleteArgs = (args: { doc: ClinicDoc; req: PayloadRequest }): AfterDeleteArgs => ({
  collection: { slug: 'clinics' } as unknown as AfterDeleteArgs['collection'],
  context: args.req.context,
  doc: args.doc,
  id: args.doc.id,
  req: args.req,
})

describe('clinic surface revalidation hooks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    afterMock.mockImplementation((callback: () => unknown) => callback())
  })

  it.each(['clinics', 'doctors'] as const)(
    'treats a missing profile in %s as optional and leaves trashed records hidden',
    async (collection) => {
      const req = buildReq()
      req.transactionID = 'tx'
      const findByID = vi.fn().mockResolvedValue(null)
      req.payload.findByID = findByID
      if (collection === 'clinics') {
        await dispatchReviewChangeRevalidation({ req, doc: { id: 8, clinic: 9, status: 'approved', starRating: 3.75 } })
      } else {
        await dispatchDoctorJoinChangeRevalidation({
          req,
          collection: 'doctorspecialties',
          operation: 'create',
          doc: { id: 8, doctor: 9 },
        })
      }
      expect(findByID).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ collection, id: 9, req, disableErrors: true }),
      )
      expect(findByID.mock.calls[0]?.[0].trash).not.toBe(true)
      expect(getPathCalls()).toEqual([])
      expect(getTagCalls()).not.toContain('surface:clinic-detail:9')
    },
  )

  it('refreshes both locales, directory entries and listing after a confirmed unlink', () => {
    const clinic = { id: 52, slug: 'test-clinic' }
    const changes = [
      { collection: 'doctortreatments', id: 12 },
      { collection: 'doctors', id: 34 },
      { collection: 'clinictreatments', id: 56 },
    ] as const
    dispatchClinicPairChangeRevalidation(buildReq({ disableRevalidate: true }), clinic, changes)
    expect(getTagCalls()).toHaveLength(0)
    dispatchClinicPairChangeRevalidation(buildReq(), clinic, changes)
    expect(getPathCalls()).toEqual(expect.arrayContaining(['/clinics/test-clinic', '/en/clinics/test-clinic']))
    expect(getTagCalls()).toEqual(
      expect.arrayContaining([
        'entity:doctortreatments:12',
        'entity:doctors:34',
        'entity:clinictreatments:56',
        'surface:clinic-detail:52',
        'surface:listing-comparison',
      ]),
    )
  })

  it('invalidates comparison results after a translated tag changes or disappears', async () => {
    const doc = { id: 61, name: 'Shared', displayName: 'Test' }
    const req = buildReq()
    const collection = { slug: 'tags' } as unknown as AfterChangeArgs['collection']
    const base = { doc, req, collection, context: req.context }
    for (const hook of Tags.hooks?.afterChange ?? []) {
      await hook({ ...base, data: doc, operation: 'update', previousDoc: doc })
    }
    expect(getTagCalls()).toEqual(expect.arrayContaining(['collection:tags', 'surface:listing-comparison']))
    vi.clearAllMocks()
    for (const hook of Tags.hooks?.afterDelete ?? []) {
      await hook({ ...base, id: doc.id })
    }
    expect(getTagCalls()).toEqual(expect.arrayContaining(['collection:tags', 'surface:listing-comparison']))
    expect(getPathCalls()).toEqual([])
  })

  it('revalidates approved clinic detail paths and listing tags', () => {
    const req = buildReq()
    const doc: ClinicDoc = { id: 12, slug: 'berlin-health', status: 'approved' }

    const result = revalidateClinicChange(buildAfterChangeArgs({ doc, req })) as ClinicDoc

    expect(result).toBe(doc)
    expect(getPathCalls()).toEqual(['/clinics/berlin-health', '/en/clinics/berlin-health'])
    expect(getTagCalls()).toEqual([
      'entity:clinics:12',
      'collection:clinics',
      'surface:clinic-detail',
      'surface:clinic-detail:12',
      'surface:listing-comparison',
      'surface:sitemap:pages',
      'slug:clinics:berlin-health',
    ])
  })

  it('revalidates old and new clinic detail paths on approved slug changes', () => {
    const req = buildReq()
    const previousDoc: ClinicDoc = { id: 12, slug: 'old-health', status: 'approved' }
    const doc: ClinicDoc = { id: 12, slug: 'new-health', status: 'approved' }

    revalidateClinicChange(buildAfterChangeArgs({ doc, previousDoc, req }))

    expect(getPathCalls()).toEqual([
      '/clinics/new-health',
      '/en/clinics/new-health',
      '/clinics/old-health',
      '/en/clinics/old-health',
    ])
    expect(getTagCalls()).toContain('slug:clinics:new-health')
    expect(getTagCalls()).toContain('slug:clinics:old-health')
  })

  it('skips clinic revalidation before planning when disabled or hook-triggered', () => {
    const doc: ClinicDoc = { id: 12, slug: 'skip-health', status: 'approved' }

    revalidateClinicChange(buildAfterChangeArgs({ doc, req: buildReq({ disableRevalidate: true }) }))
    revalidateClinicDelete(buildAfterDeleteArgs({ doc, req: buildReq({ skipHooks: true }) }))

    expect(getPathCalls()).toEqual([])
    expect(getTagCalls()).toEqual([])
  })

  it('dispatches an explicit post-commit treatment plan despite the hook suppression context', async () => {
    const clinic = { id: 12, slug: 'berlin-health', status: 'approved' as const }
    const req = buildReq({ disableRevalidate: true })

    await dispatchClinicTreatmentChangeRevalidation({
      doc: { clinic, id: 99 },
      previousDoc: { clinic, id: 99 },
      req,
    })

    expect(getPathCalls()).toEqual(['/clinics/berlin-health', '/en/clinics/berlin-health'])
    expect(getTagCalls()).toContain('surface:clinic-detail:12')
    expect(getTagCalls()).toContain('surface:listing-comparison')
  })

  it('retains the old clinic when the moved offer changes again before invalidation', async () => {
    const callbacks: Array<() => Promise<void>> = []
    afterMock.mockImplementation((callback: () => Promise<void>) => callbacks.push(callback))
    const req = buildReq()
    req.transactionID = 'tx'
    req.payload.findByID = vi.fn().mockResolvedValue({ updatedAt: '2026-01-03T00:00:00Z' })
    const previous = { id: 99, clinic: { id: 11, slug: 'old', status: 'approved' } }
    const moved = { id: 99, clinic: { id: 12, slug: 'new', status: 'approved' }, updatedAt: '2026-01-02T00:00:00Z' }
    await dispatchClinicTreatmentChangeRevalidation({ req, previousDoc: previous, doc: moved })
    await dispatchClinicTreatmentChangeRevalidation({
      req,
      previousDoc: moved,
      doc: { ...moved, updatedAt: '2026-01-03T00:00:00Z' },
    })
    for (const run of callbacks) await run()
    expect(getTagCalls()).toEqual(expect.arrayContaining(['surface:clinic-detail:11', 'surface:clinic-detail:12']))
  })

  it('defers direct clinic media revalidation until the post-response callback', async () => {
    let postCommitCallback: (() => Promise<void>) | undefined
    afterMock.mockImplementation((callback: () => Promise<void>) => {
      postCommitCallback = callback
    })
    const req = buildReq()
    req.payload.findByID = vi.fn().mockResolvedValue({
      id: 12,
      profileGallery: [99],
      slug: 'berlin-health',
      status: 'approved',
      thumbnail: 99,
    })
    const doc = { clinic: 12, id: 99 }

    const result = await revalidateClinicMediaChange({
      collection: { slug: 'clinicMedia' },
      context: req.context,
      data: {},
      doc,
      operation: 'update',
      previousDoc: doc,
      req,
    } as unknown as MediaAfterChangeArgs)

    expect(result).toBe(doc)
    expect(getTagCalls()).toEqual([])
    expect(postCommitCallback).toBeTypeOf('function')

    await postCommitCallback?.()

    expect(getTagCalls()).toContain('surface:clinic-detail:12')
    expect(getTagCalls()).toContain('surface:listing-comparison')
    expect(getTagCalls()).not.toContain('surface:clinic-detail')
  })
})
