import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { testSlug } from '../fixtures/testSlug'
import {
  asClinicScopedPayloadUser,
  asPayloadStaffUser,
  createClinicTestUser,
  createPlatformTestUser,
  cleanupTrackedUsers,
} from '../fixtures/testUsers'
import type { Doctor, Doctorspecialty, MedicalSpecialty } from '@/payload-types'

const createdDoctorSpecialtyIds: Array<number> = []
const createdMedicalSpecialtyIds: Array<number> = []
const createdStaffIds: Array<number | string> = []

describe('DoctorSpecialties lifecycle integration', () => {
  let payload: Payload
  let cityId: number
  let medicalSpecialtyId: number
  const slugPrefix = testSlug('doctorSpecialties.lifecycle.test.ts')

  const createPlatformUser = async (emailPrefix: string) => {
    const staffUser = await createPlatformTestUser(payload, {
      emailPrefix,
      createdStaffIds,
    })

    return asPayloadStaffUser(staffUser)
  }

  const createClinicUser = async (emailPrefix: string, clinicId: number) => {
    const staffUser = await createClinicTestUser(payload, {
      emailPrefix,
      createdStaffIds,
    })

    return asClinicScopedPayloadUser(payload, staffUser, clinicId)
  }

  const ensureMedicalSpecialty = async () => {
    const specialtyRes = await payload.find({
      collection: 'medical-specialties',
      limit: 1,
      overrideAccess: true,
      depth: 0,
    })

    const existing = specialtyRes.docs[0]
    if (existing) return existing.id as number

    const specialty = (await payload.create({
      collection: 'medical-specialties',
      data: {
        name: `${slugPrefix}-specialty`,
        description: 'Test specialty',
      } as unknown as MedicalSpecialty,
      overrideAccess: true,
      depth: 0,
    })) as MedicalSpecialty

    createdMedicalSpecialtyIds.push(specialty.id)

    return specialty.id as number
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)

    const cityRes = await payload.find({ collection: 'cities', limit: 1, overrideAccess: true, depth: 0 })
    const cityDoc = cityRes.docs[0]
    if (!cityDoc) throw new Error('Expected baseline city for doctor specialties tests')
    cityId = cityDoc.id as number

    medicalSpecialtyId = await ensureMedicalSpecialty()
  }, 60000)

  afterEach(async () => {
    while (createdDoctorSpecialtyIds.length) {
      const id = createdDoctorSpecialtyIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'doctorspecialties', id, overrideAccess: true })
      } catch {}
    }

    while (createdMedicalSpecialtyIds.length) {
      const id = createdMedicalSpecialtyIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'medical-specialties', id, overrideAccess: true })
      } catch {}
    }

    await cleanupTrackedUsers(payload, { staffIds: createdStaffIds })

    await cleanupTestEntities(payload, 'doctors', slugPrefix)
    await cleanupTestEntities(payload, 'clinics', slugPrefix)
  })

  it('creates a doctor specialty with certifications', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix })

    const doctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'expert',
        certifications: [{ certification: 'Board Certified' }],
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(doctorSpecialty.id)

    expect(doctorSpecialty.doctor).toBe(doctor.id)
    expect(doctorSpecialty.medicalSpecialty).toBe(medicalSpecialtyId)
    expect(doctorSpecialty.certifications?.length).toBe(1)
  })

  it('validates required fields when creating a doctor specialty', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix })

    await expect(
      payload.create({
        collection: 'doctorspecialties',
        data: {
          doctor: doctor.id,
        } as unknown as Doctorspecialty,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('enforces unique doctor-specialty combinations', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix })

    const doctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'advanced',
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(doctorSpecialty.id)

    await expect(
      payload.create({
        collection: 'doctorspecialties',
        data: {
          doctor: doctor.id,
          medicalSpecialty: medicalSpecialtyId,
          specializationLevel: 'advanced',
        } as unknown as Doctorspecialty,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('rejects doctor specialties with non-existent doctor or medical specialty references', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix: `${slugPrefix}-invalid-ref` })

    await expect(
      payload.create({
        collection: 'doctorspecialties',
        data: {
          doctor: 99999999,
          medicalSpecialty: medicalSpecialtyId,
          specializationLevel: 'advanced',
        } as unknown as Doctorspecialty,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()

    await expect(
      payload.create({
        collection: 'doctorspecialties',
        data: {
          doctor: doctor.id,
          medicalSpecialty: 99999999,
          specializationLevel: 'advanced',
        } as unknown as Doctorspecialty,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('exposes doctor specialties on doctor and medical specialty joins', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix })

    const doctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'specialist',
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(doctorSpecialty.id)

    const hydratedDoctor = (await payload.findByID({
      collection: 'doctors',
      id: doctor.id,
      overrideAccess: true,
      depth: 2,
      joins: {
        specialties: {
          limit: 10,
        },
      },
    })) as Doctor

    const specialtyJoinIds = (hydratedDoctor.specialties?.docs ?? []).map((doc) =>
      typeof doc === 'object' ? doc.id : doc,
    )

    expect(specialtyJoinIds).toContain(doctorSpecialty.id)

    const hydratedSpecialty = (await payload.findByID({
      collection: 'medical-specialties',
      id: medicalSpecialtyId,
      overrideAccess: true,
      depth: 2,
      joins: {
        doctorLinks: {
          limit: 10,
        },
      },
    })) as MedicalSpecialty

    const doctorLinkIds = (hydratedSpecialty.doctorLinks?.docs ?? []).map((doc) =>
      typeof doc === 'object' ? doc.id : doc,
    )

    expect(doctorLinkIds).toContain(doctorSpecialty.id)
  })

  it('updates specialization level and certifications', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix })

    const doctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'beginner',
        certifications: [],
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(doctorSpecialty.id)

    const updated = (await payload.update({
      collection: 'doctorspecialties',
      id: doctorSpecialty.id,
      data: {
        specializationLevel: 'advanced',
        certifications: [{ certification: 'Advanced Certification' }],
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    expect(updated.specializationLevel).toBe('advanced')
    expect(updated.certifications?.length).toBe(1)
    expect(updated.certifications?.[0]?.certification).toBe('Advanced Certification')
  })

  it('allows platform users to delete doctor specialties', async () => {
    const { doctor } = await createClinicFixture(payload, cityId, { slugPrefix })

    const doctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'intermediate',
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    const platformUser = await createPlatformUser(`${slugPrefix}-platform-delete`)

    await payload.delete({
      collection: 'doctorspecialties',
      id: doctorSpecialty.id,
      user: platformUser,
      overrideAccess: false,
    })

    await expect(
      payload.findByID({
        collection: 'doctorspecialties',
        id: doctorSpecialty.id,
        overrideAccess: true,
      }),
    ).rejects.toThrow()
  })

  it('blocks clinic users from deleting doctor specialties', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix: `${slugPrefix}-delete-block` })
    const clinicUser = await createClinicUser(`${slugPrefix}-delete-block-user`, clinic.id as number)

    const doctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: doctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'advanced',
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(doctorSpecialty.id)

    await expect(
      payload.delete({
        collection: 'doctorspecialties',
        id: doctorSpecialty.id,
        user: clinicUser,
        overrideAccess: false,
      }),
    ).rejects.toThrow()

    const stillThere = (await payload.findByID({
      collection: 'doctorspecialties',
      id: doctorSpecialty.id,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    expect(stillThere.id).toBe(doctorSpecialty.id)
  })

  it('blocks clinic users from creating doctor specialties for doctors outside their clinic', async () => {
    const { clinic: ownClinic } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-foreign-create-own`,
    })
    const { doctor: foreignDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-foreign-create-foreign`,
      clinicIndex: 1,
      doctorIndex: 1,
    })

    const clinicUser = await createClinicUser(`${slugPrefix}-foreign-create-user`, ownClinic.id as number)

    await expect(
      payload.create({
        collection: 'doctorspecialties',
        data: {
          doctor: foreignDoctor.id,
          medicalSpecialty: medicalSpecialtyId,
          specializationLevel: 'expert',
        } as unknown as Doctorspecialty,
        user: clinicUser,
        overrideAccess: false,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('allows clinic users to create doctor specialties and enforces clinic scope on updates', async () => {
    const { clinic: ownClinic, doctor: ownDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-scope-own`,
    })
    const { doctor: foreignDoctor } = await createClinicFixture(payload, cityId, {
      slugPrefix: `${slugPrefix}-scope-foreign`,
      clinicIndex: 1,
      doctorIndex: 1,
    })

    const clinicUser = await createClinicUser(`${slugPrefix}-scope-user`, ownClinic.id as number)

    const ownDoctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: String(ownDoctor.id) as unknown as number,
        medicalSpecialty: String(medicalSpecialtyId) as unknown as number,
        specializationLevel: 'advanced',
      } as unknown as Doctorspecialty,
      user: clinicUser,
      overrideAccess: false,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(ownDoctorSpecialty.id)
    expect(ownDoctorSpecialty.doctor).toBe(ownDoctor.id)
    expect(ownDoctorSpecialty.medicalSpecialty).toBe(medicalSpecialtyId)

    const updatedOwnDoctorSpecialty = (await payload.update({
      collection: 'doctorspecialties',
      id: ownDoctorSpecialty.id,
      data: {
        specializationLevel: 'expert',
      } as unknown as Doctorspecialty,
      user: clinicUser,
      overrideAccess: false,
      depth: 0,
    })) as Doctorspecialty

    expect(updatedOwnDoctorSpecialty.specializationLevel).toBe('expert')

    const foreignDoctorSpecialty = (await payload.create({
      collection: 'doctorspecialties',
      data: {
        doctor: foreignDoctor.id,
        medicalSpecialty: medicalSpecialtyId,
        specializationLevel: 'intermediate',
      } as unknown as Doctorspecialty,
      overrideAccess: true,
      depth: 0,
    })) as Doctorspecialty

    createdDoctorSpecialtyIds.push(foreignDoctorSpecialty.id)

    await expect(
      payload.update({
        collection: 'doctorspecialties',
        id: foreignDoctorSpecialty.id,
        data: {
          specializationLevel: 'expert',
        } as unknown as Doctorspecialty,
        user: clinicUser,
        overrideAccess: false,
        depth: 0,
      }),
    ).rejects.toThrow()
  })
})
