import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'
import { assertDeniedCrud } from '../fixtures/accessAssertions'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { testSlug } from '../fixtures/testSlug'
import {
  asPayloadStaffUser,
  asPayloadPatientUser,
  createClinicTestUser,
  createPatientTestUser,
  createPlatformTestUser,
} from '../fixtures/testUsers'

describe('Cities Integration Tests (Clinic Dependency)', () => {
  let payload: Payload
  const slugPrefix = testSlug('cities.creation.test.ts')
  let countryId: number

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)

    const countryRes = await payload.find({ collection: 'countries', limit: 1, overrideAccess: true, depth: 0 })
    const countryDoc = countryRes.docs[0]
    if (!countryDoc) throw new Error('Expected baseline country for city creation tests')
    countryId = countryDoc.id as number
  }, 60000)

  afterEach(async () => {
    await cleanupTestEntities(payload, 'cities', slugPrefix)
    await payload.delete({
      collection: 'clinicStaff',
      where: { email: { like: `${slugPrefix}%` } },
      overrideAccess: true,
    })
    await payload.delete({
      collection: 'platformStaff',
      where: { email: { like: `${slugPrefix}%` } },
      overrideAccess: true,
    })
    await payload.delete({
      collection: 'patients',
      where: { email: { like: `${slugPrefix}%` } },
      overrideAccess: true,
    })
  })

  const createPlatformUser = (suffix: string) =>
    createPlatformTestUser(payload, {
      emailPrefix: `${slugPrefix}-${suffix}`,
      lastName: `User-${suffix}`,
    })

  const createPatientUser = (suffix: string) =>
    createPatientTestUser(payload, {
      emailPrefix: `${slugPrefix}-patient-${suffix}`,
      lastName: `User-${suffix}`,
    })

  const createClinicUser = (suffix: string) =>
    createClinicTestUser(payload, {
      emailPrefix: `${slugPrefix}-clinic-${suffix}`,
      lastName: `User-${suffix}`,
    })

  it('creates a city with all required fields', async () => {
    const city = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-test-city`,
        airportcode: 'IST',
        coordinates: [28.9784, 41.0082],
        country: countryId,
      },
      overrideAccess: true,
      depth: 0,
    })

    const persistedCity = await payload.findByID({
      collection: 'cities',
      id: city.id,
      overrideAccess: true,
      depth: 0,
    })

    expect(city.id).toBeDefined()
    expect(city.name).toBe(`${slugPrefix}-test-city`)
    expect(city.airportcode).toBe('IST')
    expect(persistedCity.airportcode).toBe('IST')
    expect(city.coordinates).toEqual([28.9784, 41.0082])
    expect(city.country).toBe(countryId)
  })

  it('creates a city without airport code (optional field)', async () => {
    const city = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-no-airport`,
        coordinates: [32.8597, 39.9334],
        country: countryId,
      },
      overrideAccess: true,
      depth: 0,
    })

    expect(city.id).toBeDefined()
    expect(city.name).toBe(`${slugPrefix}-no-airport`)
    expect(city.airportcode ?? null).toBeNull()
    expect(city.coordinates).toEqual([32.8597, 39.9334])
  })

  it('validates required fields when creating a city', async () => {
    await expect(
      payload.create({
        collection: 'cities',
        data: {
          name: `${slugPrefix}-invalid-city`,
        },
        overrideAccess: true,
        depth: 0,
      } as unknown as Parameters<Payload['create']>[0]),
    ).rejects.toThrow()
  })

  it('validates coordinates format', async () => {
    await expect(
      payload.create({
        collection: 'cities',
        data: {
          name: `${slugPrefix}-invalid-coords`,
          coordinates: 'invalid' as unknown as [number, number],
          country: countryId,
        },
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('rejects invalid country references when creating a city', async () => {
    await expect(
      payload.create({
        collection: 'cities',
        data: {
          name: `${slugPrefix}-invalid-country`,
          coordinates: [29.1, 40.1],
          country: 99999999,
        },
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('updates city information', async () => {
    const city = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-update-city`,
        coordinates: [30.0, 40.0],
        country: countryId,
      },
      overrideAccess: true,
      depth: 0,
    })

    const updatedCity = await payload.update({
      collection: 'cities',
      id: city.id,
      data: {
        name: `${slugPrefix}-updated-city`,
        airportcode: 'ESB',
        coordinates: [30.5, 40.5],
      },
      overrideAccess: true,
      depth: 0,
    })

    const refreshedCity = await payload.findByID({
      collection: 'cities',
      id: city.id,
      overrideAccess: true,
      depth: 0,
    })

    expect(updatedCity.id).toBe(city.id)
    expect(updatedCity.name).toBe(`${slugPrefix}-updated-city`)
    expect(updatedCity.airportcode).toBe('ESB')
    expect(refreshedCity.airportcode).toBe('ESB')
    expect(refreshedCity.coordinates).toEqual([30.5, 40.5])
  })

  it('allows anyone to read cities (public access)', async () => {
    const city = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-public-city`,
        coordinates: [29.0, 41.0],
        country: countryId,
      },
      overrideAccess: true,
      depth: 0,
    })

    const result = await payload.find({
      collection: 'cities',
      where: { id: { equals: city.id } },
      depth: 0,
    })

    expect(result.docs).toHaveLength(1)
    expect(result.docs[0]?.name).toBe(`${slugPrefix}-public-city`)
  })

  it('enforces platform-only create, update, and delete access', async () => {
    const platformUser = await createPlatformUser('access-platform')
    const clinicUser = await createClinicUser('access-clinic')
    const patientUser = await createPatientUser('access-patient')

    const city = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-access-city`,
        coordinates: [29.1, 41.1],
        country: countryId,
      },
      user: asPayloadStaffUser(platformUser),
      overrideAccess: false,
      depth: 0,
    })

    const deniedUsers = [
      {
        label: 'clinic',
        user: asPayloadStaffUser(clinicUser),
        createData: {
          name: `${slugPrefix}-clinic-denied-create`,
          coordinates: [29.25, 41.25] as [number, number],
          country: countryId,
        },
      },
      {
        label: 'patient',
        user: asPayloadPatientUser(patientUser),
        createData: {
          name: `${slugPrefix}-access-denied-create`,
          coordinates: [29.2, 41.2] as [number, number],
          country: countryId,
        },
      },
    ]

    await assertDeniedCrud(
      deniedUsers.map((deniedUser) => ({
        create: () =>
          payload.create({
            collection: 'cities',
            data: deniedUser.createData,
            user: deniedUser.user,
            overrideAccess: false,
            depth: 0,
          }),
        update: () =>
          payload.update({
            collection: 'cities',
            id: city.id,
            data: { name: `${slugPrefix}-${deniedUser.label}-update` },
            user: deniedUser.user,
            overrideAccess: false,
            depth: 0,
          }),
        delete: () =>
          payload.delete({
            collection: 'cities',
            id: city.id,
            user: deniedUser.user,
            overrideAccess: false,
          }),
      })),
    )

    const updated = await payload.update({
      collection: 'cities',
      id: city.id,
      data: { name: `${slugPrefix}-platform-update` },
      user: asPayloadStaffUser(platformUser),
      overrideAccess: false,
      depth: 0,
    })

    expect(updated.name).toBe(`${slugPrefix}-platform-update`)

    const deleted = await payload.delete({
      collection: 'cities',
      id: city.id,
      user: asPayloadStaffUser(platformUser),
      overrideAccess: false,
    })

    expect(deleted.id).toBe(city.id)
  })

  it('creates multiple cities with different airport codes', async () => {
    const city1 = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-city-1`,
        airportcode: 'IST',
        coordinates: [28.0, 41.0],
        country: countryId,
      },
      overrideAccess: true,
      depth: 0,
    })

    const city2 = await payload.create({
      collection: 'cities',
      data: {
        name: `${slugPrefix}-city-2`,
        airportcode: 'ESB',
        coordinates: [29.0, 42.0],
        country: countryId,
      },
      overrideAccess: true,
      depth: 0,
    })

    expect(city1.id).toBeDefined()
    expect(city2.id).toBeDefined()
    const [persistedCity1, persistedCity2] = await Promise.all([
      payload.findByID({ collection: 'cities', id: city1.id, overrideAccess: true, depth: 0 }),
      payload.findByID({ collection: 'cities', id: city2.id, overrideAccess: true, depth: 0 }),
    ])

    expect(city1.airportcode).toBe('IST')
    expect(persistedCity1.airportcode).toBe('IST')
    expect(city2.airportcode).toBe('ESB')
    expect(persistedCity2.airportcode).toBe('ESB')
  })
})
