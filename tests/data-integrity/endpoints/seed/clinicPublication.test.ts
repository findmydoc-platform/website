import { expect, it } from 'vitest'

import { loadSeedFile } from '@/endpoints/seed/utils/load-json'

it('provides local assignments for every active demo offer and a complete profile for each public clinic', async () => {
  const clinics = await loadSeedFile('demo', 'clinics')
  const doctors = await loadSeedFile('demo', 'doctors')
  const offers = await loadSeedFile('demo', 'clinicTreatments')
  const assignments = await loadSeedFile('demo', 'doctorTreatments')
  const images = await loadSeedFile('demo', 'clinicMedia')

  const covered = new Set<string>()
  for (const assignment of assignments) {
    const doctor = doctors.find((doc) => doc.stableId === assignment.doctorStableId)
    const offer = offers.find(
      (doc) => doc.clinicStableId === doctor?.clinicStableId && doc.treatmentStableId === assignment.treatmentStableId,
    )
    expect(offer, assignment.stableId).toBeDefined()
    if (doctor?.active && offer?.active) covered.add(offer.stableId)
  }
  for (const offer of offers.filter((doc) => doc.active)) expect(covered, offer.stableId).toContain(offer.stableId)
  for (const clinic of clinics.filter((doc) => doc.status === 'approved')) {
    expect(clinic.openingHours, clinic.stableId).toBeDefined()
    expect(offers.some((offer) => offer.clinicStableId === clinic.stableId && covered.has(offer.stableId))).toBe(true)
    const published = images.filter((image) => image.clinicStableId === clinic.stableId && image.status === 'published')
    const gallery = clinic.profileGalleryStableIds
    expect(published.some((image) => Array.isArray(gallery) && gallery.includes(image.stableId))).toBe(true)
  }
})
