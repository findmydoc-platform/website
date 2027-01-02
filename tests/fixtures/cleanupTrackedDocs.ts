import type { CollectionSlug, Payload } from 'payload'
import { cleanupClinicFixture, releaseClinicFixture } from './cleanupTestEntities'

export type CleanupTask = {
  collection: CollectionSlug
  ids: Array<number | string>
}

export async function clearTrackedDoctorImageReferences(payload: Payload, mediaIds: Array<number>): Promise<void> {
  if (!mediaIds.length) return
  const doctors = await payload.find({
    collection: 'doctors',
    where: { profileImage: { in: mediaIds } },
    depth: 0,
    pagination: false,
    overrideAccess: true,
    trash: true,
  })
  for (const doctor of doctors.docs) {
    await payload.update({
      collection: 'doctors',
      id: doctor.id,
      data: { profileImage: null },
      overrideAccess: true,
      trash: true,
    })
  }
}

export async function cleanupTrackedDocs(payload: Payload, tasks: CleanupTask[]): Promise<void> {
  for (const task of tasks) {
    if (task.collection !== 'clinics') continue
    for (const id of task.ids) await releaseClinicFixture(payload, Number(id))
  }
  for (const task of tasks) {
    while (task.ids.length) {
      const id = task.ids.pop()
      if (id === undefined) continue

      if (task.collection === 'clinics') {
        await cleanupClinicFixture(payload, Number(id))
        continue
      }
      try {
        await payload.delete({
          collection: task.collection,
          id,
          overrideAccess: true,
        })
      } catch (error) {
        if (typeof error === 'object' && error !== null && 'status' in error && error.status === 404) continue
        throw error
      }
    }
  }
}
