import { beforeAll, afterEach, describe, expect, it } from 'vitest'
import { getPayload, type Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'

describe('Eligibility of clinic doctors and offers', () => {
  let payload: Payload
  let city: number
  let country: number
  let treatment: number
  const prefix = testSlug('clinicPairEligibility.test.ts')
  const clinics: number[] = []
  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const location = (await payload.find({ collection: 'cities', limit: 1, depth: 0 })).docs[0]!
    city = location.id
    country = Number(location.country)
    treatment = (await payload.find({ collection: 'treatments', limit: 1, depth: 0, sort: '-id' })).docs[0]!.id
  })
  afterEach(async () => {
    for (const id of clinics.splice(0)) {
      await payload.delete({ collection: 'doctortreatments', where: { 'doctor.clinic': { equals: id } } })
      await payload.delete({ collection: 'clinictreatments', where: { clinic: { equals: id } } })
      await payload.delete({ collection: 'doctors', where: { clinic: { equals: id } } })
      await payload.delete({ collection: 'clinics', id })
    }
  })
  async function setup(suffix: string) {
    const slug = prefix + '-' + suffix
    const clinic = await payload.create({
      collection: 'clinics',
      depth: 0,
      data: {
        name: slug,
        slug,
        status: 'pending',
        address: { street: 'East', houseNumber: '2', zipCode: '12345', city, country },
        contact: { phoneNumber: '+1000000000', email: slug + '@example.com' },
        internalPrimaryContact: {
          firstName: 'Test',
          lastName: 'Staff',
          email: slug + '@example.com',
          role: 'Clinic Management',
        },
        supportedLanguages: ['english'],
      },
    })
    clinics.push(clinic.id)
    const doctor = await payload.create({
      collection: 'doctors',
      depth: 0,
      data: {
        clinic: clinic.id,
        slug,
        firstName: 'Sam',
        lastName: 'John',
        fullName: 'Sam John',
        gender: 'male',
        languages: ['english'],
        qualifications: ['MD'],
        active: false,
      },
    })
    const offer = await payload.create({
      collection: 'clinictreatments',
      depth: 0,
      data: { clinic: clinic.id, treatment, price: 0, active: false },
    })
    return { clinic, doctor, offer }
  }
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
