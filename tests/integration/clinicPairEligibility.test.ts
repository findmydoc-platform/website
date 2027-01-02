import { updateClinicTreatment } from '@/features/clinicDashboard/treatments/service'
import { createClinicFixture, createInactiveDoctor } from '../fixtures/createClinicFixture'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import { prepareClinicGalleryAndHours } from '../fixtures/createPublicClinicFixture'
import { beforeAll, afterEach, describe, expect, it } from 'vitest'
import { getPayload, createLocalReq, type Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'

describe('Eligibility of clinic doctors and offers', () => {
  let payload: Payload
  let city: number
  let treatment: number
  const prefix = testSlug('clinicPairEligibility.test.ts')
  const clinics: number[] = []
  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const location = (await payload.find({ collection: 'cities', limit: 1, depth: 0 })).docs[0]!
    city = location.id
    treatment = (await payload.find({ collection: 'treatments', limit: 1, depth: 0, sort: '-id' })).docs[0]!.id
  })
  afterEach(async () => {
    for (const id of clinics.splice(0)) await cleanupClinicFixture(payload, id)
  })
  async function setup(suffix: string) {
    const { clinic, doctor } = await createClinicFixture(payload, city, { slugPrefix: prefix + '-' + suffix })
    clinics.push(clinic.id)
    const offer = await payload.create({
      collection: 'clinictreatments',
      depth: 0,
      data: { clinic: clinic.id, treatment, price: 0, active: false },
    })
    return { clinic, doctor, offer }
  }
  it('restores a previously active doctor only through the surviving clinic assignment', async () => {
    const { doctor } = await setup('restore')
    await payload.create({
      collection: 'doctortreatments',
      data: { doctor: doctor.id, treatment, specializationLevel: 'specialist' },
    })
    await payload.update({ collection: 'doctors', id: doctor.id, data: { active: true } })
    await payload.update({ collection: 'doctors', id: doctor.id, data: { deletedAt: new Date().toISOString() } })
    const restored = await payload.update({
      collection: 'doctors',
      id: doctor.id,
      trash: true,
      data: { deletedAt: null },
      depth: 0,
    })
    expect(restored).toMatchObject({ active: true, deletedAt: null })
  })

  it('deletes multiple unreferenced catalogue entries in one request', async () => {
    const original = await payload.findByID({ collection: 'treatments', id: treatment, depth: 0 })
    const ids: number[] = []
    for (const suffix of ['first', 'second']) {
      const entry = await payload.create({
        collection: 'treatments',
        depth: 0,
        data: { name: prefix + suffix, medicalSpecialty: original.medicalSpecialty, description: original.description },
      })
      ids.push(entry.id)
    }
    const result = await payload.delete({ collection: 'treatments', where: { id: { in: ids } } })
    expect(result.docs).toHaveLength(2)
    expect(result.errors).toEqual([])
  })

  it('refuses activation without a stored assignment, including direct local writes', async () => {
    const { doctor, offer } = await setup('unassigned')
    for (const [collection, id] of [
      ['doctors', doctor.id],
      ['clinictreatments', offer.id],
    ] as const) {
      await expect(payload.update({ collection, id, data: { active: true } })).rejects.toMatchObject({ status: 422 })
      expect((await payload.findByID({ collection, id })).active).toBe(false)
    }
  })
  it('keeps the previous price when the scoped offer activation has no assignment', async () => {
    const { clinic, offer } = await setup('revision')
    const req = await createLocalReq({}, payload)
    await expect(
      updateClinicTreatment(req, clinic.id, {
        offeringId: String(offer.id),
        expectedRevision: offer.updatedAt,
        priceEUR: 137,
        active: true,
      }),
    ).rejects.toMatchObject({ status: 422 })
    expect(await payload.findByID({ collection: 'clinictreatments', id: offer.id, depth: 0 })).toMatchObject({
      active: false,
      price: 0,
    })
  })
  it('does not partially activate a group containing an unassigned doctor', async () => {
    const { clinic, doctor } = await setup('bulk')
    await createInactiveDoctor(payload, clinic.id, prefix + '-extra')
    await payload.create({
      collection: 'doctortreatments',
      data: { doctor: doctor.id, treatment, specializationLevel: 'specialist' },
    })
    await expect(
      payload.update({ collection: 'doctors', where: { clinic: { equals: clinic.id } }, data: { active: true } }),
    ).rejects.toMatchObject({ status: 422 })
    const after = await payload.find({ collection: 'doctors', depth: 0, where: { clinic: { equals: clinic.id } } })
    expect(after.docs.map((entry) => entry.active)).toEqual([false, false])
  })
  it.each(['doctors', 'clinictreatments'] as const)(
    'allows %s first and exposes neither side while pending',
    async (first) => {
      const { clinic, doctor, offer } = await setup(first)
      const assignment = await payload.create({
        collection: 'doctortreatments',
        depth: 0,
        data: { doctor: doctor.id, treatment, specializationLevel: 'specialist' },
      })
      const entries = { doctors: doctor.id, clinictreatments: offer.id }
      const second = first === 'doctors' ? 'clinictreatments' : 'doctors'
      for (const collection of [first, second] as const) {
        const id = entries[collection]
        expect((await payload.findByID({ collection, id, depth: 0 })).active).toBe(false)
        expect((await payload.update({ collection, id, data: { active: true }, depth: 0 })).active).toBe(true)
        for (const [target, targetId] of [
          ['doctors', doctor.id],
          ['clinictreatments', offer.id],
          ['doctortreatments', assignment.id],
        ] as const) {
          const result = await payload.find({
            collection: target,
            where: { id: { equals: targetId } },
            depth: 0,
            overrideAccess: false,
          })
          expect(result.docs).toHaveLength(0)
        }
      }
      await prepareClinicGalleryAndHours(payload, clinic.id)
      await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'approved' } })
      for (const [target, targetId] of [
        ['doctors', doctor.id],
        ['clinictreatments', offer.id],
        ['doctortreatments', assignment.id],
      ] as const) {
        const result = await payload.find({
          collection: target,
          where: { id: { equals: targetId } },
          depth: 0,
          overrideAccess: false,
        })
        expect(result.docs).toHaveLength(1)
      }
      await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'pending' } })
    },
  )
})
