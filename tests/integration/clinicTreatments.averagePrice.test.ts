import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createClinicPair } from '../fixtures/clinicPair'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { testSlug } from '../fixtures/testSlug'

describe('Clinic treatment average price hooks', () => {
  let payload: Payload
  let cityId: number
  let treatmentId: number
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
    treatmentId = treatmentDoc.id as number
  }, 60000)

  afterEach(async () => {
    await cleanupTestEntities(payload, 'clinics', slugPrefix)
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
