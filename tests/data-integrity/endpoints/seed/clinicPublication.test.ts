import { expect, it } from 'vitest'

import clinics from '@/endpoints/seed/data/demo/clinics.json'
import doctors from '@/endpoints/seed/data/demo/doctors.json'
import offers from '@/endpoints/seed/data/demo/clinicTreatments.json'
import assignments from '@/endpoints/seed/data/demo/doctorTreatments.json'
import images from '@/endpoints/seed/data/demo/clinicMedia.json'

it('provides local assignments for every active demo offer and a complete profile for each public clinic', () => {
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
    expect(published.some((image) => gallery.includes(image.stableId))).toBe(true)
  }
})
