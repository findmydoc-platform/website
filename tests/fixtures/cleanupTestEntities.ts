import { randomUUID } from 'node:crypto'
import type { Payload, CollectionSlug, Where } from 'payload'
import { deactivateClinicDoctor } from '@/features/clinicPairs/changes'
import { createPlatformTestUser } from './platformTestUser'

export type TestCollectionSlug =
  | 'pages'
  | 'posts'
  | 'categories'
  | 'clinics'
  | 'treatments'
  | 'tags'
  | 'doctors'
  | 'cities'
  | 'countries'
  | 'clinictreatments'
  | 'patientClinicInquiries'

type PrefixQueryableField = 'slug' | 'name'

function getPrefixQueryableField(collection: TestCollectionSlug): PrefixQueryableField | null {
  if (collection === 'cities') return 'name'
  if (collection === 'countries') return 'name'
  if (collection === 'treatments') return 'name'
  if (collection === 'clinictreatments') return null
  return 'slug'
}

async function deactivateClinicPairs(payload: Payload, clinicId: number) {
  const where = { clinic: { equals: clinicId } }
  const doctors = await payload.find({ collection: 'doctors', where, depth: 0, pagination: false, trash: true })
  const activeDoctors = doctors.docs.filter((doctor) => doctor.active && !doctor.deletedAt)
  if (activeDoctors.length) {
    const operator = await createPlatformTestUser(payload, { emailPrefix: `cleanup-${randomUUID()}` })
    try {
      for (const doctor of activeDoctors) {
        await deactivateClinicDoctor({
          payload,
          user: { ...operator, collection: 'platformStaff' },
          clinicId,
          doctorId: doctor.id,
          disableRevalidate: true,
        })
      }
    } finally {
      await payload.delete({ collection: 'platformStaff', id: operator.id })
    }
  }
  const offers = await payload.find({ collection: 'clinictreatments', where, depth: 0, pagination: false })
  for (const offer of offers.docs) {
    if (offer.active) {
      await payload.update({ collection: 'clinictreatments', id: offer.id, data: { active: false }, depth: 0 })
    }
  }
  return { doctors: doctors.docs, offers: offers.docs }
}

async function clearDoctorAssignments(payload: Payload, doctorIds: number[]) {
  if (!doctorIds.length) return
  const assignments = await payload.find({
    collection: 'doctortreatments',
    where: { doctor: { in: doctorIds } },
    depth: 0,
    pagination: false,
  })
  for (const assignment of assignments.docs) {
    await payload.delete({ collection: 'doctortreatments', id: assignment.id })
  }
}

export async function releaseClinicFixture(payload: Payload, clinicId: number) {
  const clinic = await payload.findByID({
    collection: 'clinics',
    id: clinicId,
    disableErrors: true,
    depth: 0,
    trash: true,
  })
  if (!clinic) return
  if (clinic.status === 'approved' || clinic.profileGallery?.length || clinic.thumbnail) {
    await payload.update({
      collection: 'clinics',
      id: clinicId,
      data: { status: 'pending', profileGallery: [] },
      trash: true,
      depth: 0,
    })
  }
  return deactivateClinicPairs(payload, clinicId)
}

export async function cleanupClinicFixture(payload: Payload, clinicId: number) {
  const entries = await releaseClinicFixture(payload, clinicId)
  if (!entries) return
  await clearDoctorAssignments(
    payload,
    entries.doctors.map(({ id }) => id),
  )
  for (const offer of entries.offers) await payload.delete({ collection: 'clinictreatments', id: offer.id })
  for (const doctor of entries.doctors) {
    if (doctor.profileImage) {
      await payload.update({ collection: 'doctors', id: doctor.id, data: { profileImage: null }, trash: true })
    }
    await payload.delete({ collection: 'doctors', id: doctor.id, trash: true })
  }
  await deleteClinicImages(payload, clinicId)
  await payload.delete({ collection: 'clinics', id: clinicId, trash: true })
}

export async function cleanupTestEntities(payload: Payload, collection: TestCollectionSlug, slugPrefix: string) {
  if (collection === 'patientClinicInquiries') {
    const clinics = await payload.find({
      collection: 'clinics',
      where: { slug: { like: `${slugPrefix}%` } },
      pagination: false,
      overrideAccess: true,
      depth: 0,
    })

    const clinicIds = clinics.docs.map((doc) => doc.id)
    if (!clinicIds.length) return

    const inquiries = await payload.find({
      collection: 'patientClinicInquiries',
      where: { clinic: { in: clinicIds } },
      pagination: false,
      overrideAccess: true,
      depth: 0,
    })

    const inquiryIds = inquiries.docs.map((doc) => doc.id)
    if (inquiryIds.length) {
      for (const [childCollection, where] of [
        ['inquiryAuditEvents', { inquiry: { in: inquiryIds } }],
        ['inquiryReadPositions', { inquiry: { in: inquiryIds } }],
        ['inquiryInternalNotes', { inquiry: { in: inquiryIds } }],
        ['inquiryAttachments', { inquiry: { in: inquiryIds } }],
        ['inquiryMessages', { inquiry: { in: inquiryIds } }],
        ['inquiryConversations', { inquiry: { in: inquiryIds } }],
      ] as const) {
        await payload.delete({
          collection: childCollection as never,
          overrideAccess: true,
          where,
        } as never)
      }
    }

    for (const doc of inquiries.docs) {
      await payload.delete({ collection: 'patientClinicInquiries', id: doc.id, overrideAccess: true })
    }

    return
  }

  if (collection === 'clinictreatments') {
    const clinics = await payload.find({
      collection: 'clinics',
      where: { slug: { like: `${slugPrefix}%` } },
      pagination: false,
      overrideAccess: true,
      depth: 0,
    })

    for (const clinic of clinics.docs) {
      const entries = await releaseClinicFixture(payload, clinic.id)
      if (!entries) continue
      await clearDoctorAssignments(
        payload,
        entries.doctors.map(({ id }) => id),
      )
      for (const offer of entries.offers) await payload.delete({ collection: 'clinictreatments', id: offer.id })
    }
    return
  }

  const field = getPrefixQueryableField(collection)
  if (!field) return

  const where: Where = field === 'slug' ? { slug: { like: `${slugPrefix}%` } } : { name: { like: `${slugPrefix}%` } }

  const { docs } = await payload.find({
    collection: collection as CollectionSlug,
    where,
    pagination: false,
    overrideAccess: true,
    depth: 0,
  })

  if (collection === 'clinics') {
    for (const doc of docs) await cleanupClinicFixture(payload, Number(doc.id))
    return
  }
  if (collection === 'doctors') {
    await clearDoctorAssignments(
      payload,
      docs.map(({ id }) => Number(id)),
    )
  }
  for (const doc of docs) {
    await payload.delete({ collection: collection as CollectionSlug, id: doc.id, overrideAccess: true })
  }
}

async function deleteClinicImages(payload: Payload, clinicId: number) {
  const images = await payload.find({
    collection: 'clinicMedia',
    where: { clinic: { equals: clinicId } },
    pagination: false,
    depth: 0,
    trash: true,
  })
  for (const image of images.docs) await payload.delete({ collection: 'clinicMedia', id: image.id, trash: true })
}

export async function cleanupPublicClinicImages(payload: Payload, clinicId: number) {
  await payload.update({
    collection: 'clinics',
    id: clinicId,
    data: { status: 'pending', profileGallery: [] },
    depth: 0,
    trash: true,
  })
  await deleteClinicImages(payload, clinicId)
}
