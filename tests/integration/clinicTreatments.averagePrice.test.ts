import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { prepareClinicGalleryAndHours } from '../fixtures/createPublicClinicFixture'
import { overlapTreatmentPriceChanges } from '../fixtures/concurrentTreatmentPrices'
import { createClinicPair } from '../fixtures/clinicPair'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { testSlug } from '../fixtures/testSlug'

describe('Clinic treatment average price hooks', () => {
  let payload: Payload
  let cityId: number
  let treatmentId: number
  let replacementId: number
  const slugPrefix = testSlug('clinicTreatments.averagePrice.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)

    const cityRes = await payload.find({ collection: 'cities', limit: 1, overrideAccess: true })
    const cityDoc = cityRes.docs[0]
    if (!cityDoc) throw new Error('Expected baseline city for clinic treatment tests')
    cityId = cityDoc.id as number

    const treatmentRes = await payload.find({ collection: 'treatments', limit: 1, overrideAccess: true })
    const treatmentDoc = treatmentRes.docs[0]
    if (!treatmentDoc) throw new Error('Expected baseline treatment for clinic treatment tests')
    const isolated = await payload.create({
      collection: 'treatments',
      depth: 0,
      overrideAccess: true,
      data: {
        name: slugPrefix,
        medicalSpecialty: treatmentDoc.medicalSpecialty,
        description: treatmentDoc.description,
      },
    })
    treatmentId = isolated.id
    const replacement = await payload.create({
      collection: 'treatments',
      depth: 0,
      overrideAccess: true,
      data: {
        name: slugPrefix + '-replacement',
        medicalSpecialty: treatmentDoc.medicalSpecialty,
        description: treatmentDoc.description,
      },
    })
    replacementId = replacement.id
  }, 60000)

  afterAll(async () => {
    if (treatmentId) await payload.delete({ collection: 'treatments', id: treatmentId, overrideAccess: true })
    if (replacementId) await payload.delete({ collection: 'treatments', id: replacementId, overrideAccess: true })
  })
  afterEach(async () => {
    await cleanupTestEntities(payload, 'clinics', slugPrefix)
  })

  it('keeps the internal average private while public offers follow approval', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix: slugPrefix + '-public' })
    await createClinicPair(payload, {
      clinicId: clinic.id,
      doctorId: doctor.id,
      treatmentId,
      active: 'both',
      price: 315,
    })
    const read = async () =>
      (await payload.findByID({ collection: 'treatments', id: treatmentId, depth: 0, overrideAccess: false }))
        .averagePrice
    expect(await read()).toBeUndefined()
    await prepareClinicGalleryAndHours(payload, clinic.id)
    await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'approved' } })
    expect(await read()).toBeUndefined()
    const result = await payload.find({
      collection: 'clinictreatments',
      where: { clinic: { equals: clinic.id } },
      depth: 1,
      overrideAccess: false,
    })
    expect(result.docs).toMatchObject([{ price: 315, treatment: { id: treatmentId } }])
    expect(result.docs[0]?.treatment).not.toHaveProperty('averagePrice')
    await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'pending' } })
    expect(await read()).toBeUndefined()
  })

  it('recalculates average price when clinic treatments are activated and deleted', async () => {
    const { clinic: firstClinic, doctor: firstDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-a`,
    })
    const { clinic: secondClinic, doctor: secondDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-b`,
      clinicIndex: 1,
      doctorIndex: 1,
    })

    const { offer: firstTreatment } = await createClinicPair(payload, {
      clinicId: firstClinic.id,
      doctorId: firstDoctor.id,
      treatmentId,
      price: 100,
      active: 'offer',
    })

    const treatmentAfterFirst = await payload.findByID({
      collection: 'treatments',
      id: treatmentId,
      overrideAccess: true,
    })
    expect(treatmentAfterFirst.averagePrice).toBeCloseTo(100, 5)

    const { offer: secondTreatment } = await createClinicPair(payload, {
      clinicId: secondClinic.id,
      doctorId: secondDoctor.id,
      treatmentId,
      price: 200,
      active: 'offer',
    })

    const treatmentAfterSecond = await payload.findByID({
      collection: 'treatments',
      id: treatmentId,
      overrideAccess: true,
    })
    expect(treatmentAfterSecond.averagePrice).toBeCloseTo(150, 5)

    await payload.delete({ collection: 'clinictreatments', id: firstTreatment.id, overrideAccess: true })

    const treatmentAfterDeleteOne = await payload.findByID({
      collection: 'treatments',
      id: treatmentId,
      overrideAccess: true,
    })
    expect(treatmentAfterDeleteOne.averagePrice).toBeCloseTo(200, 5)

    await payload.delete({ collection: 'clinictreatments', id: secondTreatment.id, overrideAccess: true })

    const treatmentAfterDeleteTwo = await payload.findByID({
      collection: 'treatments',
      id: treatmentId,
      overrideAccess: true,
    })
    expect(treatmentAfterDeleteTwo.averagePrice ?? null).toBeNull()
  }, 60000)

  it('excludes inactive clinic treatments and recalculates when activation changes', async () => {
    const { clinic: firstClinic, doctor: firstDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-activation-a`,
    })
    const { clinic: secondClinic, doctor: secondDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-activation-b`,
      clinicIndex: 1,
      doctorIndex: 1,
    })

    const { offer: activeTreatment } = await createClinicPair(payload, {
      clinicId: firstClinic.id,
      doctorId: firstDoctor.id,
      treatmentId,
      price: 100,
      active: 'offer',
    })
    const { offer: inactiveTreatment } = await createClinicPair(payload, {
      clinicId: secondClinic.id,
      doctorId: secondDoctor.id,
      treatmentId,
      price: 300,
      active: 'neither',
    })

    await expect(
      payload.findByID({
        collection: 'treatments',
        id: treatmentId,
        overrideAccess: true,
      }),
    ).resolves.toMatchObject({ averagePrice: 100 })

    await payload.update({
      collection: 'clinictreatments',
      id: inactiveTreatment.id,
      data: { active: true },
      overrideAccess: true,
    })

    await expect(
      payload.findByID({
        collection: 'treatments',
        id: treatmentId,
        overrideAccess: true,
      }),
    ).resolves.toMatchObject({ averagePrice: 200 })

    await payload.update({
      collection: 'clinictreatments',
      id: activeTreatment.id,
      data: { active: false },
      overrideAccess: true,
    })

    await expect(
      payload.findByID({
        collection: 'treatments',
        id: treatmentId,
        overrideAccess: true,
      }),
    ).resolves.toMatchObject({ averagePrice: 300 })
  }, 60000)

  it('stores the mean after concurrent native price changes in two clinics', async () => {
    const createOffer = async (index: number) => {
      const { clinic, doctor } = await createClinicFixture(payload, cityId, {
        slugPrefix: slugPrefix + '-concurrent-' + index,
        clinicIndex: index,
        doctorIndex: index,
      })
      const { offer } = await createClinicPair(payload, {
        clinicId: clinic.id,
        doctorId: doctor.id,
        treatmentId,
        price: 100,
        active: 'offer',
      })
      return offer.id
    }
    const first = await createOffer(0)
    const second = await createOffer(1)
    const target = { collection: 'clinictreatments', depth: 0, overrideAccess: true } as const
    const read = () => payload.findByID({ collection: 'treatments', id: treatmentId, depth: 0, overrideAccess: true })
    expect((await read()).averagePrice).toBe(100)
    const results = await overlapTreatmentPriceChanges(
      payload,
      treatmentId,
      () => payload.update({ ...target, id: first, data: { price: 140 } }),
      () => payload.update({ ...target, id: second, data: { price: 260 } }),
    )
    const expected = [
      { id: first, active: true, price: 140 },
      { id: second, active: true, price: 260 },
    ]
    expect(results).toMatchObject(expected)
    const stored = await payload.find({ ...target, where: { treatment: { equals: treatmentId } }, sort: 'id' })
    expect(stored.docs).toMatchObject(expected)
    expect((await read()).averagePrice).toBe(200)
  }, 60_000)

  it('keeps both averages correct when an offer moves to a different treatment', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix: slugPrefix + '-move' })
    const { offer } = await createClinicPair(payload, {
      clinicId: clinic.id,
      doctorId: doctor.id,
      treatmentId,
      price: 37.5,
      active: 'offer',
    })
    const average = async (id: number) =>
      (
        await payload.findByID({
          collection: 'treatments',
          id,
          depth: 0,
          select: { averagePrice: true },
        })
      ).averagePrice
    const target = { collection: 'clinictreatments', id: offer.id, depth: 0 } as const
    await expect(payload.update({ ...target, data: { treatment: replacementId } })).rejects.toMatchObject({
      status: 422,
    })
    expect(await average(treatmentId)).toBe(37.5)
    expect(await average(replacementId)).toBeNull()

    await payload.update({ ...target, data: { active: false, treatment: replacementId } })
    await createClinicPair(payload, { clinicId: clinic.id, doctorId: doctor.id, offerId: offer.id, active: 'offer' })
    expect(await average(treatmentId)).toBeNull()
    expect(await average(replacementId)).toBe(37.5)
  }, 60000)

  it('keeps projected writes and bulk changes in sync without changing the response shape', async () => {
    const ids: number[] = []
    for (const [index, price] of [12.34, 12.35].entries()) {
      const { clinic, doctor } = await createClinicFixture(payload, cityId, {
        slugPrefix: `${slugPrefix}-projection-${index}`,
      })
      const { offer } = await createClinicPair(payload, {
        clinicId: clinic.id,
        doctorId: doctor.id,
        treatmentId,
        price,
        active: 'neither',
      })
      ids.push(offer.id)
    }

    const read = () =>
      payload.findByID({
        collection: 'treatments',
        id: treatmentId,
        depth: 0,
        select: { averagePrice: true, updatedAt: true },
      })
    const projection = { collection: 'clinictreatments', depth: 0, select: { updatedAt: true } } as const
    const where = { id: { in: ids } }
    const activation = await payload.update({ ...projection, where, data: { active: true } })
    expect(activation.errors).toEqual([])
    expect(activation.docs).toHaveLength(2)
    expect(activation.docs[0]).not.toHaveProperty('price')
    expect((await read()).averagePrice).toBe(12.345)

    const changed = await payload.update({ ...projection, where, data: { price: 0 } })
    expect(changed.errors).toEqual([])
    const free = await read()
    expect(free.averagePrice).toBe(0)

    await payload.update({ ...projection, id: ids[0]!, data: { offerDetails: { summary: 'Updated offer' } } })
    expect(await read()).toEqual(free)
    await payload.delete({ ...projection, id: ids[0]!, overrideAccess: true })
    expect(await read()).toEqual(free)
    const deleted = await payload.delete({ ...projection, id: ids[1]!, overrideAccess: true })
    expect(deleted).not.toHaveProperty('treatment')
    expect((await read()).averagePrice).toBeNull()
  }, 60000)

  it('includes zero-priced clinic treatments in average calculation (integration)', async () => {
    const { clinic: zeroClinic, doctor: zeroDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-zero`,
    })
    const { clinic: hundredClinic, doctor: hundredDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-hundred`,
      clinicIndex: 1,
      doctorIndex: 1,
    })

    const { offer: zeroTreatment } = await createClinicPair(payload, {
      clinicId: zeroClinic.id,
      doctorId: zeroDoctor.id,
      treatmentId,
      price: 0,
      active: 'offer',
    })

    const { offer: hundredTreatment } = await createClinicPair(payload, {
      clinicId: hundredClinic.id,
      doctorId: hundredDoctor.id,
      treatmentId,
      price: 100,
      active: 'offer',
    })

    const treatmentAfter = await payload.findByID({ collection: 'treatments', id: treatmentId, overrideAccess: true })
    expect(treatmentAfter.averagePrice).toBeCloseTo(50, 5)

    await payload.delete({ collection: 'clinictreatments', id: zeroTreatment.id, overrideAccess: true })
    await payload.delete({ collection: 'clinictreatments', id: hundredTreatment.id, overrideAccess: true })
  }, 60000)
})
