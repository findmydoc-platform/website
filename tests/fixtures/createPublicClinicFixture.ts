import { randomUUID } from 'node:crypto'
import type { Payload } from 'payload'
import { cleanupClinicFixture } from './cleanupTestEntities'
import { createClinicPair } from './clinicPair'
import { createClinicFixture } from './createClinicFixture'
import { createTinyPngFile } from './mediaFile'

const weekday = { isClosed: false, opensAt: '09:00', closesAt: '17:00' }
const openingHours = {
  monday: weekday,
  tuesday: weekday,
  wednesday: weekday,
  thursday: weekday,
  friday: weekday,
  saturday: { isClosed: true },
  sunday: { isClosed: true },
}

export async function prepareClinicGalleryAndHours(payload: Payload, clinicId: number, existingMediaId?: number) {
  const mediaId =
    existingMediaId ??
    (
      await payload.create({
        collection: 'clinicMedia',
        data: { clinic: clinicId, alt: 'Clinic entrance', status: 'published', storagePath: '' },
        file: createTinyPngFile(`clinic-${randomUUID()}.png`),
        depth: 0,
      })
    ).id
  await payload.update({
    collection: 'clinics',
    id: clinicId,
    data: { openingHours, profileGallery: [mediaId] },
    depth: 0,
  })
  return mediaId
}

export async function createPublicClinicFixture(
  payload: Payload,
  cityId: number,
  options: Parameters<typeof createClinicFixture>[2] & { treatmentId?: number; price?: number } = {},
) {
  const { clinic, doctor } = await createClinicFixture(payload, cityId, options)
  try {
    const pair = await createClinicPair(payload, {
      clinicId: clinic.id,
      doctorId: doctor.id,
      treatmentId: options.treatmentId,
      price: options.price,
      active: 'both',
    })
    const mediaId = await prepareClinicGalleryAndHours(payload, clinic.id)
    const approved = await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { status: 'approved' },
      depth: 0,
    })
    return { clinic: approved, mediaId, ...pair }
  } catch (error) {
    await cleanupClinicFixture(payload, clinic.id)
    throw error
  }
}
