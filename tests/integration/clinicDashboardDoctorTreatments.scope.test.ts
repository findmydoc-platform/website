import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import {
  asPayloadStaffUser,
  createPlatformTestUser,
  createClinicTestUser,
  asClinicScopedPayloadUser,
  cleanupTrackedUsers,
} from '../fixtures/testUsers'
import { testSlug } from '../fixtures/testSlug'
import { replaceClinicStaffAssignment } from '@/features/clinicGroups/staffAssignments'
import { addDoctorTreatments, readDoctorTreatments } from '@/features/doctorProfiles/treatments'

vi.mock('@payloadcms/storage-s3', () => ({ s3Storage: () => (incomingConfig: unknown) => incomingConfig }))

describe('Clinic Dashboard doctor assignments', () => {
  let payload: Payload
  let operator: PayloadRequest
  let cityId: number
  const clinics: number[] = []
  const doctors: number[] = []
  const groups: number[] = []
  const treatments: number[] = []
  const offerings: number[] = []
  const staff: Array<number | string> = []
  const prefix = testSlug('clinicDashboardDoctorTreatments.scope.test.ts')
  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    cityId = (await payload.find({ collection: 'cities', limit: 1, overrideAccess: true })).docs[0]!.id
    operator = await createLocalReq(
      { user: asPayloadStaffUser(await createPlatformTestUser(payload, { emailPrefix: prefix })) },
      payload,
    )
  })
  afterAll(async () => {
    await cleanupTrackedUsers(payload, { staffIds: [`platform:${operator.user!.id}`] })
  })
  afterEach(async () => {
    await cleanupTrackedUsers(payload, { staffIds: staff })
    for (const id of treatments.splice(0))
      await payload.delete({ collection: 'doctortreatments', id, overrideAccess: true })
    for (const id of offerings.splice(0))
      await payload.delete({ collection: 'clinictreatments', id, overrideAccess: true })
    for (const id of doctors.splice(0)) await payload.delete({ collection: 'doctors', id, overrideAccess: true })
    for (const id of clinics.splice(0)) await payload.delete({ collection: 'clinics', id, overrideAccess: true })
    for (const id of groups.splice(0))
      await payload.delete({ collection: 'clinicGroups', id, req: operator, overrideAccess: false })
  })
  async function fixtures() {
    const group = await payload.create({
      collection: 'clinicGroups',
      data: { name: 'Doctor network' },
      req: operator,
      overrideAccess: false,
    })
    groups.push(group.id)
    async function clinic(suffix: string) {
      const result = await createClinicFixture(payload, cityId, { slugPrefix: `${prefix}-${suffix}` })
      clinics.push(result.clinic.id)
      doctors.push(result.doctor.id)
      await payload.update({
        collection: 'clinics',
        id: result.clinic.id,
        data: { participationStatus: 'approved', group: group.id },
        req: operator,
        overrideAccess: true,
      })
      return result
    }
    const first = await clinic('first')
    const second = await clinic('second')
    const principal = await createClinicTestUser(payload, { emailPrefix: prefix, createdStaffIds: staff })
    const user = await asClinicScopedPayloadUser(payload, principal, first.clinic.id)
    const request = (clinicId: number) =>
      createLocalReq({ user, req: { routeParams: { clinicId: String(clinicId) } } }, payload)
    return { group, first, second, principal, request }
  }
  async function offer(clinicId: number, treatmentId: number) {
    const offering = await payload.create({
      collection: 'clinictreatments',
      data: { active: false, clinic: clinicId, price: 100, treatment: treatmentId },
      req: operator,
      overrideAccess: false,
    })
    offerings.push(offering.id)
    return String(offering.id)
  }
  it('adds several inactive offers once and preserves earlier assignments and their levels', async () => {
    const f = await fixtures()
    const clinicId = f.first.clinic.id
    const doctorId = String(f.first.doctor.id)
    const {
      docs: [first, second, third],
    } = await payload.find({ collection: 'treatments', depth: 0, limit: 3, overrideAccess: true })
    if (!first || !second || !third) throw new Error('Expected three baseline treatments')
    const a = await offer(clinicId, first.id)
    const b = await offer(clinicId, second.id)
    const c = await offer(clinicId, third.id)
    await payload.update({
      collection: 'doctors',
      id: doctorId,
      data: { active: false },
      req: await f.request(clinicId),
      overrideAccess: false,
    })
    const created = await addDoctorTreatments(await f.request(clinicId), clinicId, {
      doctorId,
      assignments: [{ offeringId: a, specializationLevel: 'specialist' }],
    })
    treatments.push(Number(created.assignments[0]!.id))
    const extra = {
      doctorId,
      assignments: [
        { offeringId: b, specializationLevel: 'general_practice' as const },
        { offeringId: c, specializationLevel: 'sub_specialist' as const },
      ],
    }
    const updated = await addDoctorTreatments(await f.request(clinicId), clinicId, extra)
    treatments.push(...updated.assignments.filter((row) => row.offeringId !== a).map((row) => Number(row.id)))
    await addDoctorTreatments(await f.request(clinicId), clinicId, {
      doctorId,
      assignments: [...extra.assignments, { offeringId: b, specializationLevel: 'specialist' }],
    })
    const saved = await readDoctorTreatments(await f.request(clinicId), clinicId)
    expect(saved).toEqual({
      clinicId: String(clinicId),
      assignments: [
        created.assignments[0],
        expect.objectContaining({ doctorId, offeringId: b, specializationLevel: 'general_practice' }),
        expect.objectContaining({ doctorId, offeringId: c, specializationLevel: 'sub_specialist' }),
      ],
    })
    expect(saved.assignments[0]).toMatchObject({ doctorId, offeringId: a, specializationLevel: 'specialist' })
    const doctor = await payload.findByID({
      collection: 'doctors',
      id: doctorId,
      req: await f.request(clinicId),
      overrideAccess: false,
    })
    expect(doctor.active).toBe(false)
    const activeOffers = await payload.count({
      collection: 'clinictreatments',
      where: { clinic: { equals: clinicId }, active: { equals: true } },
      req: await f.request(clinicId),
      overrideAccess: false,
    })
    expect(activeOffers.totalDocs).toBe(0)
  })
  it('rejects foreign offers and doctors in the same group without adding a partial batch', async () => {
    const f = await fixtures()
    const clinicId = f.first.clinic.id
    const doctorId = String(f.first.doctor.id)
    const {
      docs: [treatment],
    } = await payload.find({ collection: 'treatments', depth: 0, limit: 1, overrideAccess: true })
    const own = await offer(clinicId, treatment!.id)
    const foreign = await offer(f.second.clinic.id, treatment!.id)
    await replaceClinicStaffAssignment(operator, f.principal.id, { scope: 'group', groupId: f.group.id })
    const assignments = [{ offeringId: own, specializationLevel: 'specialist' as const }]
    await expect(
      addDoctorTreatments(await f.request(clinicId), clinicId, {
        doctorId,
        assignments: [...assignments, { offeringId: foreign, specializationLevel: 'general_practice' }],
      }),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      addDoctorTreatments(await f.request(clinicId), clinicId, {
        doctorId: String(f.second.doctor.id),
        assignments,
      }),
    ).rejects.toMatchObject({ status: 404 })
    const stale = await f.request(clinicId)
    await expect(readDoctorTreatments(stale, clinicId)).resolves.toMatchObject({ assignments: [] })
    await replaceClinicStaffAssignment(operator, f.principal.id, { scope: 'unassigned' })
    await expect(addDoctorTreatments(stale, clinicId, { doctorId, assignments })).rejects.toMatchObject({ status: 403 })
  })
})
