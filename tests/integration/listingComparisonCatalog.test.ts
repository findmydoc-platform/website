import config from '@payload-config'
import { getPayload } from 'payload'
import { expect, it } from 'vitest'

import { getListingComparisonServerData } from '@/utilities/listingComparison/serverData'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import { createClinicPair } from '../fixtures/clinicPair'
import { createInactiveDoctor } from '../fixtures/createClinicFixture'
import { createPublicClinicFixture } from '../fixtures/createPublicClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'

it('includes an active offer in the public comparison only while its clinic and doctor are public', async () => {
  const payload = await getPayload({ config })
  await ensureBaseline(payload)
  const city = (await payload.find({ collection: 'cities', depth: 0, limit: 1 })).docs[0]!
  const [first, second] = (
    await payload.find({
      collection: 'treatments',
      depth: 0,
      joins: false,
      sort: 'id',
      limit: 2,
    })
  ).docs
  const prefix = testSlug('listingComparisonCatalog.test.ts')
  const { clinic } = await createPublicClinicFixture(payload, city.id, {
    slugPrefix: prefix,
    treatmentId: first!.id,
    price: 250,
  })
  try {
    const doctor = await createInactiveDoctor(payload, clinic.id, prefix + '-second')
    const pair = await createClinicPair(payload, {
      clinicId: clinic.id,
      doctorId: doctor.id,
      treatmentId: second!.id,
      active: 'offer',
      price: 0,
    })
    const filter = { city: String(city.id), treatment: String(pair.treatmentId) }
    const before = await getListingComparisonServerData(payload, filter, 'de')
    expect(before.results.map(({ id }) => id)).not.toContain(clinic.id)
    const active = await payload.update({
      collection: 'doctors',
      id: doctor.id,
      data: { active: true },
      depth: 0,
      overrideAccess: true,
    })
    const after = await getListingComparisonServerData(payload, filter, 'de')
    expect(after.results.find(({ id }) => id === clinic.id)).toMatchObject({
      name: clinic.name,
      actions: { details: { href: `/clinics/${clinic.slug}` } },
      priceFrom: { value: 0, currency: 'EUR' },
    })
    expect(after.metrics.priceEntries).toBe(before.metrics.priceEntries + 1)
    expect(Date.parse(after.freshness.updatedAt!)).toBeGreaterThanOrEqual(Date.parse(active.updatedAt))

    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { status: 'pending' },
      depth: 0,
      overrideAccess: true,
    })
    const unpublished = await getListingComparisonServerData(payload, filter, 'de')
    expect(unpublished.results.map(({ id }) => id)).not.toContain(clinic.id)
    expect(unpublished.pagination.totalAvailableResults).toBe(before.pagination.totalAvailableResults - 1)
  } finally {
    await cleanupClinicFixture(payload, clinic.id)
  }
})
