import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import { createLocalReq, getPayload } from 'payload'
import { revalidatePath, revalidateTag } from 'next/cache'
import type { Payload } from 'payload'
import config from '@payload-config'
import { reconcileRatings } from '@/collections/reviews/reconcileRatings'
import { getServerSideURL } from '@/utilities/getURL'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { testSlug } from '../fixtures/testSlug'
import {
  asPayloadStaffUser,
  cleanupTrackedUsers,
  createPatientTestUser,
  createPlatformTestUser,
} from '../fixtures/testUsers'
import type { Review } from '@/payload-types'

const createdPatientIds: Array<string | number> = []
const createdStaffIds: Array<string | number> = []
type PayloadCreateArgs = Parameters<Payload['create']>[0]

async function createReviewPatient(payload: Payload, suffix = 'single') {
  const patient = await createPatientTestUser(payload, {
    emailPrefix: 'ratings.tester-' + suffix,
    firstName: 'Ratings',
    lastName: 'Tester',
    supabaseUserId: 'sb-ratings-' + suffix,
    createdPatientIds,
  })

  return patient.id
}

async function adminRequests(payload: Payload, emailPrefix: string) {
  const operator = await createPlatformTestUser(payload, { emailPrefix, createdStaffIds })
  const user = asPayloadStaffUser(
    await payload.update({
      collection: 'platformStaff',
      id: operator.id,
      data: { role: 'admin' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    }),
  )
  const origin = new URL(payload.config.serverURL || getServerSideURL()).origin
  return async (input: unknown) =>
    Object.assign(await createLocalReq({ user }, payload), {
      method: 'POST',
      url: origin + '/api/reviews/reconcile-ratings',
      headers: new Headers({ origin, 'content-type': 'application/json' }),
      body: new Response(JSON.stringify(input)).body,
    })
}

describe('Review average ratings hooks', () => {
  let payload: Payload
  let cityId: number
  const slugPrefix = testSlug('reviews.averageRatings.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)

    const cityRes = await payload.find({ collection: 'cities', limit: 1, overrideAccess: true })
    const cityDoc = cityRes.docs[0]
    if (!cityDoc) throw new Error('Expected baseline city for review rating tests')
    cityId = cityDoc.id as number
  }, 60000)

  afterEach(async () => {
    await cleanupTrackedUsers(payload, { staffIds: createdStaffIds, patientIds: createdPatientIds })

    await cleanupTestEntities(payload, 'doctors', slugPrefix)
    await cleanupTestEntities(payload, 'clinics', slugPrefix)
    await cleanupTestEntities(payload, 'treatments', slugPrefix)
  })

  it('recomputes average ratings on review create, update, and delete', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-ratings`,
    })

    const medicalSpecialtyRes = await payload.find({
      collection: 'medical-specialties',
      limit: 1,
      overrideAccess: true,
      depth: 0,
    })
    const medicalSpecialty = medicalSpecialtyRes.docs[0]
    if (!medicalSpecialty) throw new Error('Expected baseline medical specialty for review rating tests')

    const platformUser = await createPlatformTestUser(payload, {
      emailPrefix: `${slugPrefix}-platform`,
      createdStaffIds,
    })
    const platformPayloadUser = asPayloadStaffUser(platformUser)

    const treatment = await payload.create({
      collection: 'treatments',
      data: {
        name: `${slugPrefix}-ratings-treatment`,
        description: {
          root: {
            type: 'root',
            children: [
              {
                type: 'paragraph',
                version: 1,
                children: [{ type: 'text', text: 'Treatment created for review rating tests.' }],
              },
            ],
            direction: 'ltr',
            format: '',
            indent: 0,
            version: 1,
          },
        },
        medicalSpecialty: medicalSpecialty.id,
        averageRating: 1,
      },
      user: platformPayloadUser,
      overrideAccess: false,
      depth: 0,
    })

    expect(treatment.averageRating ?? null).toBeNull()

    const patient = await createReviewPatient(payload)

    const review = (await payload.create({
      collection: 'reviews',
      data: {
        patient,
        clinic: clinic.id,
        doctor: doctor.id,
        treatment: treatment.id,
        starRating: 4,
        comment: 'Solid experience.',
        status: 'approved',
      },
      overrideAccess: true,
      depth: 0,
    } as PayloadCreateArgs)) as Review

    const clinicAfterCreate = await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })
    const doctorAfterCreate = await payload.findByID({ collection: 'doctors', id: doctor.id, overrideAccess: true })
    const treatmentAfterCreate = await payload.findByID({
      collection: 'treatments',
      id: treatment.id,
      overrideAccess: true,
    })

    expect(clinicAfterCreate.averageRating).toBeCloseTo(4, 5)
    expect(doctorAfterCreate.averageRating).toBeCloseTo(4, 5)
    expect(treatmentAfterCreate.averageRating).toBeCloseTo(4, 5)

    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { averageRating: 1 },
      user: platformPayloadUser,
      overrideAccess: false,
      depth: 0,
    })
    await payload.update({
      collection: 'doctors',
      id: doctor.id,
      data: { averageRating: 1 },
      user: platformPayloadUser,
      overrideAccess: false,
      depth: 0,
    })
    await payload.update({
      collection: 'treatments',
      id: treatment.id,
      data: { averageRating: 1 },
      user: platformPayloadUser,
      overrideAccess: false,
      depth: 0,
    })

    const clinicAfterDirectWrite = await payload.findByID({
      collection: 'clinics',
      id: clinic.id,
      overrideAccess: true,
    })
    const doctorAfterDirectWrite = await payload.findByID({
      collection: 'doctors',
      id: doctor.id,
      overrideAccess: true,
    })
    const treatmentAfterDirectWrite = await payload.findByID({
      collection: 'treatments',
      id: treatment.id,
      overrideAccess: true,
    })

    expect(clinicAfterDirectWrite.averageRating).toBeCloseTo(4, 5)
    expect(doctorAfterDirectWrite.averageRating).toBeCloseTo(4, 5)
    expect(treatmentAfterDirectWrite.averageRating).toBeCloseTo(4, 5)

    const reviewAfterUpdate = await payload.update({
      collection: 'reviews',
      id: review.id,
      data: {
        starRating: 2,
        comment: 'Could improve follow-up.',
        status: 'approved',
      },
      overrideAccess: true,
      depth: 0,
    })

    expect(reviewAfterUpdate.starRating).toBe(2)

    const clinicAfterUpdate = await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })
    const doctorAfterUpdate = await payload.findByID({ collection: 'doctors', id: doctor.id, overrideAccess: true })
    const treatmentAfterUpdate = await payload.findByID({
      collection: 'treatments',
      id: treatment.id,
      overrideAccess: true,
    })

    expect(clinicAfterUpdate.averageRating).toBeCloseTo(2, 5)
    expect(doctorAfterUpdate.averageRating).toBeCloseTo(2, 5)
    expect(treatmentAfterUpdate.averageRating).toBeCloseTo(2, 5)

    await payload.update({
      collection: 'reviews',
      id: review.id,
      data: { publicMeasure: 'placeholder' },
      overrideAccess: true,
      depth: 0,
    })
    expect(
      (await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })).averageRating,
    ).toBeCloseTo(2, 5)

    await payload.update({
      collection: 'reviews',
      id: review.id,
      data: { publicMeasure: 'removed' },
      overrideAccess: true,
      depth: 0,
    })
    expect(
      (await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })).averageRating ?? null,
    ).toBeNull()

    await payload.update({
      collection: 'reviews',
      id: review.id,
      data: {
        publicMeasure: 'redaction',
        publicComment: 'Could improve follow-up.',
        withdrawalState: 'active',
      },
      overrideAccess: true,
      depth: 0,
    })
    expect(
      (await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })).averageRating,
    ).toBeCloseTo(2, 5)

    await payload.update({
      collection: 'reviews',
      id: review.id,
      data: { withdrawalState: 'withdrawn' },
      overrideAccess: true,
      depth: 0,
    })
    expect(
      (await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })).averageRating ?? null,
    ).toBeNull()

    await payload.delete({ collection: 'reviews', id: review.id, overrideAccess: true })

    const clinicAfterDelete = await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true })
    const doctorAfterDelete = await payload.findByID({ collection: 'doctors', id: doctor.id, overrideAccess: true })
    const treatmentAfterDelete = await payload.findByID({
      collection: 'treatments',
      id: treatment.id,
      overrideAccess: true,
    })

    expect(clinicAfterDelete.averageRating ?? null).toBeNull()
    expect(doctorAfterDelete.averageRating ?? null).toBeNull()
    expect(treatmentAfterDelete.averageRating ?? null).toBeNull()
  }, 60000)

  it('updates ratings when projected responses omit all rating inputs', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix: slugPrefix + '-projected' })
    const treatment = (await payload.find({ collection: 'treatments', limit: 1, depth: 0 })).docs[0]!
    const patient = await createReviewPatient(payload)
    const review = await payload.create({
      collection: 'reviews',
      data: {
        patient,
        clinic: clinic.id,
        doctor: doctor.id,
        treatment: treatment.id,
        starRating: 4.25,
        comment: 'Test',
        status: 'approved',
        reviewDate: new Date().toISOString(),
        authorVisibility: 'anonymous',
        publicMeasure: 'none',
        withdrawalState: 'active',
      },
      depth: 0,
      select: { reviewDate: true },
      overrideAccess: true,
    })
    const average = async () =>
      (await payload.findByID({ collection: 'clinics', id: clinic.id, depth: 0 })).averageRating
    expect(review).not.toHaveProperty('starRating')
    expect(await average()).toBe(4.25)
    await payload.update({
      collection: 'reviews',
      id: review.id,
      data: { starRating: 3.75 },
      select: { reviewDate: true },
      depth: 0,
    })
    expect(await average()).toBe(3.75)
    await payload.delete({
      collection: 'reviews',
      overrideAccess: true,
      id: review.id,
      select: { reviewDate: true },
      depth: 0,
    })
    expect(await average()).toBeNull()
  })

  async function createRatingFixture(suffix: string, skipHooks = false) {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix: slugPrefix + suffix })
    const template = (await payload.find({ collection: 'treatments', limit: 1, depth: 0 })).docs[0]!
    const treatment = await payload.create({
      collection: 'treatments',
      overrideAccess: true,
      depth: 0,
      data: {
        name: slugPrefix + suffix,
        description: template.description,
        medicalSpecialty: template.medicalSpecialty,
      },
    })
    const patient = await createReviewPatient(payload, suffix)
    const data = {
      patient,
      clinic: clinic.id,
      doctor: doctor.id,
      treatment: treatment.id,
      starRating: 3.75,
      comment: 'Test',
      status: 'approved',
      reviewDate: new Date().toISOString(),
      authorVisibility: 'anonymous',
      publicMeasure: 'none',
      withdrawalState: 'active',
    } as const
    const review = await payload.create({
      collection: 'reviews',
      overrideAccess: true,
      data,
      depth: 0,
      context: { skipHooks, disableRevalidate: true },
    })
    return { clinic, doctor, treatment, review, data }
  }

  const historicalReview = (suffix: string) => createRatingFixture(suffix, true)

  it.each([
    ['clinics', 0],
    ['clinics', 1],
    ['doctors', 1],
    ['treatments', 1],
  ] as const)(
    'clears the last public rating while the target in %s stays in the trash at depth %i',
    async (collection, depth) => {
      const { clinic, doctor, treatment, review } = await createRatingFixture('-trashed-' + collection + depth)
      const id = { clinics: clinic.id, doctors: doctor.id, treatments: treatment.id }[collection]
      const target = { collection, id, depth: 0, overrideAccess: true }
      const deletedAt = new Date().toISOString()
      expect((await payload.findByID(target)).averageRating).toBe(3.75)
      await payload.update({ ...target, data: { deletedAt } })
      let deleted = false
      try {
        await payload.delete({ collection: 'reviews', id: review.id, overrideAccess: true, depth })
        deleted = true
        const hidden = await payload.findByID({ ...target, trash: true })
        expect(hidden.deletedAt).toBe(deletedAt)
        expect(await payload.findByID({ ...target, disableErrors: true })).toBeNull()
        expect(hidden.averageRating).toBeNull()
      } finally {
        await payload.update({ ...target, data: { deletedAt: null }, trash: true })
        if (!deleted) await payload.delete({ collection: 'reviews', id: review.id, overrideAccess: true })
      }
      expect((await payload.findByID(target)).averageRating).toBeNull()
    },
    60000,
  )

  it('tracks a review made public again while its doctor stays in the trash', async () => {
    const { doctor, review } = await createRatingFixture('-trashed-doctor-review')
    const target = { collection: 'doctors', id: doctor.id, depth: 0, overrideAccess: true } as const
    const source = { collection: 'reviews', id: review.id, overrideAccess: true } as const
    const deletedAt = new Date().toISOString()
    await payload.update({ ...target, data: { deletedAt } })
    let deleted = false
    try {
      await payload.update({ ...source, data: { publicMeasure: 'removed' } })
      expect((await payload.findByID({ ...target, trash: true })).averageRating).toBeNull()
      await payload.update({ ...source, data: { publicMeasure: 'none' } })
      expect(await payload.findByID({ ...target, trash: true })).toMatchObject({ deletedAt, averageRating: 3.75 })
      await payload.delete({ ...source, select: { reviewDate: true }, depth: 0 })
      deleted = true
    } finally {
      await payload.update({ ...target, data: { deletedAt: null }, trash: true })
      if (!deleted) await payload.delete(source)
    }
    expect((await payload.findByID(target)).averageRating).toBeNull()
  }, 60000)

  it('keeps ordinary doctor writes blocked while the clinic stays in the trash', async () => {
    const { clinic, doctor, review } = await createRatingFixture('-blocked')
    const user = asPayloadStaffUser(
      await createPlatformTestUser(payload, {
        emailPrefix: slugPrefix + '-blocked-staff',
        createdStaffIds,
      }),
    )
    const edit = () =>
      payload.update({
        collection: 'doctors',
        id: doctor.id,
        user,
        overrideAccess: false,
        depth: 0,
        data: { firstName: 'Updated' },
      })
    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { deletedAt: new Date().toISOString() },
      overrideAccess: true,
      depth: 0,
    })
    try {
      await expect(edit()).rejects.toMatchObject({ status: 404 })
      await expect(
        payload.update({
          collection: 'doctors',
          id: doctor.id,
          user,
          depth: 0,
          overrideAccess: true,
          data: { averageRating: 1.25 },
          trash: true,
          context: { skipHooks: true },
        }),
      ).rejects.toMatchObject({ status: 404 })
      expect(
        (await payload.findByID({ collection: 'doctors', id: doctor.id, depth: 0, overrideAccess: true }))
          .averageRating,
      ).toBe(3.75)
    } finally {
      await payload.update({
        collection: 'clinics',
        id: clinic.id,
        data: { deletedAt: null },
        trash: true,
        overrideAccess: true,
        depth: 0,
      })
      await payload.delete({ collection: 'reviews', id: review.id, overrideAccess: true })
    }
    expect((await edit()).firstName).toBe('Updated')
  }, 60000)

  it('repairs trashed targets without counting trashed reviews or refreshing public caches', async () => {
    const { clinic, doctor, treatment, review, data } = await historicalReview('-trash-history')
    const deletedAt = new Date().toISOString()
    const deleted = await payload.create({
      collection: 'reviews',
      depth: 0,
      overrideAccess: true,
      data: { ...data, patient: await createReviewPatient(payload, 'trash-excluded'), starRating: 1.25, deletedAt },
      context: { skipHooks: true, disableRevalidate: true },
    })
    const request = await adminRequests(payload, slugPrefix + '-trash-admin')
    try {
      expect(
        await payload.findByID({ collection: 'reviews', id: deleted.id, disableErrors: true, overrideAccess: true }),
      ).toBeNull()
      for (const [collection, id] of [
        ['clinics', clinic.id],
        ['doctors', doctor.id],
        ['treatments', treatment.id],
      ] as const) {
        const target = { collection, id, depth: 0, overrideAccess: true }
        const batch = { collection, afterId: id - 1, batchSize: 1 }
        const run = async (mode: 'dry-run' | 'apply') => {
          const result = await reconcileRatings(await request({ ...batch, mode }))
          expect(result.status).toBe(200)
          return result.json()
        }
        await payload.update({ ...target, data: { deletedAt } })
        try {
          vi.mocked(revalidateTag).mockClear()
          vi.mocked(revalidatePath).mockClear()
          const differences = [{ id, before: null, after: 3.75 }]
          expect(await run('dry-run')).toMatchObject({ checked: 1, written: 0, differences })
          expect((await payload.findByID({ ...target, trash: true })).averageRating).toBeNull()
          expect(await run('apply')).toMatchObject({ checked: 1, written: 1, differences })
          expect(await run('apply')).toMatchObject({ checked: 1, written: 0, differences: [] })
          expect(await payload.findByID({ ...target, trash: true })).toMatchObject({ deletedAt, averageRating: 3.75 })
          expect(await payload.findByID({ ...target, disableErrors: true })).toBeNull()
          expect(revalidateTag).not.toHaveBeenCalled()
          expect(revalidatePath).not.toHaveBeenCalled()
        } finally {
          await payload.update({ ...target, trash: true, data: { deletedAt: null } })
        }
        expect((await payload.findByID(target)).averageRating).toBe(3.75)
      }
    } finally {
      await payload.delete({
        collection: 'reviews',
        where: { id: { in: [review.id, deleted.id] } },
        trash: true,
        overrideAccess: true,
      })
    }
  }, 60000)

  it('repairs historical differences in restartable batches, including targets with no public reviews', async () => {
    const { clinic, doctor, treatment, review } = await historicalReview('-history')
    try {
      const empty = await payload.create({
        collection: 'treatments',
        overrideAccess: true,
        depth: 0,
        data: {
          name: slugPrefix + '-empty',
          description: treatment.description,
          medicalSpecialty: treatment.medicalSpecialty,
          averageRating: 4,
        },
        context: { skipHooks: true, disableRevalidate: true },
      })
      const request = await adminRequests(payload, slugPrefix + '-history-admin')
      const run = async (input: unknown) => {
        const response = await reconcileRatings(await request(input))
        expect(response.status).toBe(200)
        return response.json()
      }
      for (const [collection, id] of [
        ['clinics', clinic.id],
        ['doctors', doctor.id],
        ['treatments', treatment.id],
      ] as const) {
        const batch = { collection, afterId: id - 1, batchSize: 1 }
        const average = async () => (await payload.findByID({ collection, id, depth: 0 })).averageRating ?? null
        const preview = await run(batch)
        expect(preview).toMatchObject({
          mode: 'dry-run',
          checked: 1,
          written: 0,
          differences: [{ id, before: null, after: 3.75 }],
        })
        expect(await average()).toBeNull()
        const applied = await run({ ...batch, mode: 'apply' })
        expect(applied).toMatchObject({ checked: 1, written: 1, differences: preview.differences })
        expect(await average()).toBe(3.75)
        expect(await run({ ...batch, mode: 'apply' })).toMatchObject({ checked: 1, written: 0, differences: [] })
        if (collection === 'treatments') {
          expect(applied.nextAfterId).toBe(treatment.id)
          const next = { ...batch, mode: 'apply', afterId: applied.nextAfterId }
          expect(await run({ ...next, mode: 'dry-run' })).toMatchObject({
            checked: 1,
            written: 0,
            differences: [{ id: empty.id, before: 4, after: null }],
          })
          vi.mocked(revalidateTag).mockImplementationOnce(() => {
            throw new Error('simulated invalidation failure')
          })
          expect((await reconcileRatings(await request(next))).status).toBe(503)
          expect((await payload.findByID({ collection, id: empty.id, depth: 0 })).averageRating).toBeNull()
          vi.mocked(revalidateTag).mockClear()
          expect(await run(next)).toMatchObject({ checked: 1, written: 0, differences: [] })
          expect(revalidateTag).toHaveBeenCalledWith('surface:listing-comparison', { expire: 0 })
          vi.mocked(revalidateTag).mockClear()
          expect(await run(next)).toMatchObject({ written: 0 })
          expect(revalidateTag).not.toHaveBeenCalled()
        }
      }
    } finally {
      await payload.delete({ collection: 'reviews', overrideAccess: true, id: review.id })
    }
  }, 60000)

  it('restarts from a fresh snapshot after a concurrent rating edit', async () => {
    const { clinic, review } = await historicalReview('-concurrent')
    const request = await adminRequests(payload, slugPrefix + '-concurrent-admin')
    const req = await request({ collection: 'clinics', afterId: clinic.id - 1, batchSize: 1, mode: 'apply' })
    const find = payload.find.bind(payload)
    let scans = 0
    const reads = vi.spyOn(payload, 'find').mockImplementation(async (args) => {
      const result = await find(args)
      if (args.collection === 'reviews' && args.req === req && ++scans === 1) {
        await payload.update({
          collection: 'reviews',
          id: review.id,
          data: { starRating: 4.75 },
          depth: 0,
          context: { disableRevalidate: true },
        })
      }
      return result
    })
    try {
      const response = await reconcileRatings(req)
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ written: 0, differences: [] })
      expect(scans).toBe(2)
      expect((await payload.findByID({ collection: 'clinics', id: clinic.id, depth: 0 })).averageRating).toBe(4.75)
    } finally {
      reads.mockRestore()
      await payload.delete({ collection: 'reviews', overrideAccess: true, id: review.id })
    }
  }, 60000)

  it('rolls back the review and earlier target updates when a later write fails', async () => {
    const { clinic, doctor, treatment, review } = await historicalReview('-rollback')
    const edit = (starRating: number) =>
      payload.update({ collection: 'reviews', id: review.id, data: { starRating }, depth: 0 })
    await edit(4.5)
    const update = payload.update.bind(payload)
    const writes = vi.spyOn(payload, 'update').mockImplementation(async (args) => {
      if (args.collection === 'treatments') throw new Error('failed treatment write')
      return update(args)
    })
    try {
      await expect(edit(1)).rejects.toThrow('failed treatment write')
      expect((await payload.findByID({ collection: 'reviews', id: review.id, depth: 0 })).starRating).toBe(4.5)
      for (const [collection, id] of [
        ['clinics', clinic.id],
        ['doctors', doctor.id],
        ['treatments', treatment.id],
      ] as const) {
        expect((await payload.findByID({ collection, id, depth: 0 })).averageRating).toBe(4.5)
      }
    } finally {
      writes.mockRestore()
      await payload.delete({ collection: 'reviews', overrideAccess: true, id: review.id })
    }
  }, 60000)

  it('updates all 27 linked records across a bulk operation larger than one batch', async () => {
    const fixtures = []
    for (let index = 0; index < 9; index++) fixtures.push(await historicalReview('-batch-' + index))
    const where = { id: { in: fixtures.map(({ review }) => review.id) } }
    try {
      const result = await payload.update({ collection: 'reviews', where, data: { starRating: 4.25 }, depth: 0 })
      expect(result.errors).toEqual([])
      for (const [collection, ids] of [
        ['clinics', fixtures.map(({ clinic }) => clinic.id)],
        ['doctors', fixtures.map(({ doctor }) => doctor.id)],
        ['treatments', fixtures.map(({ treatment }) => treatment.id)],
      ] as const) {
        const records = await payload.find({
          collection,
          where: { id: { in: ids } },
          depth: 0,
          select: { averageRating: true },
        })
        expect(records.docs.map(({ averageRating }) => averageRating)).toEqual(ids.map(() => 4.25))
      }
    } finally {
      await payload.delete({ collection: 'reviews', overrideAccess: true, where })
    }
  }, 60000)

  it('settles projected bulk updates and deletions using all successful changes', async () => {
    const { clinic, review, data } = await historicalReview('-bulk')
    const second = await payload.create({
      collection: 'reviews',
      overrideAccess: true,
      data: { ...data, patient: await createReviewPatient(payload, 'second'), starRating: 2.25 },
      depth: 0,
    })
    const average = async () =>
      (await payload.findByID({ collection: 'clinics', id: clinic.id, depth: 0 })).averageRating
    expect(await average()).toBe(3)
    const where = { id: { in: [review.id, second.id] } }
    const result = await payload.update({
      collection: 'reviews',
      where,
      data: { starRating: 4.5 },
      depth: 0,
      select: { reviewDate: true },
    })
    expect(result.errors).toEqual([])
    expect(await average()).toBe(4.5)
    const removal = await payload.delete({
      collection: 'reviews',
      overrideAccess: true,
      where,
      depth: 0,
      select: { reviewDate: true },
    })
    expect(removal.errors).toEqual([])
    expect(await average()).toBeNull()
  }, 60000)
})
