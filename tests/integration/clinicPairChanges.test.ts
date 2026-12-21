import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { createClinicPair } from '../fixtures/clinicPair'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import { createClinicTestUser, asClinicScopedPayloadUser, cleanupTrackedUsers } from '../fixtures/testUsers'
import { testSlug } from '../fixtures/testSlug'

const identity = vi.hoisted(() => ({ extract: vi.fn(), validate: vi.fn() }))
vi.mock('@/auth/utilities/jwtValidation', async (original) => ({
  ...(await original<typeof import('@/auth/utilities/jwtValidation')>()),
  extractSupabaseUserData: identity.extract,
  validateSupabaseBearerToken: identity.validate,
}))

describe('Changes to active clinic assignments', () => {
  let payload: Payload
  let cityId: number
  const clinics: number[] = []
  const staff: Array<number | string> = []
  const prefix = testSlug('clinicPairChanges.test.ts')
  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    cityId = (await payload.find({ collection: 'cities', limit: 1, depth: 0 })).docs[0]!.id
  })
  afterEach(async () => {
    await cleanupTrackedUsers(payload, { staffIds: staff })
    for (const id of clinics.splice(0)) await cleanupClinicFixture(payload, id)
  })

  async function setup() {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix: prefix })
    clinics.push(clinic.id)
    const pair = await createClinicPair(payload, { clinicId: clinic.id, doctorId: doctor.id, active: 'both' })
    const principal = await createClinicTestUser(payload, { emailPrefix: prefix, createdStaffIds: staff })
    await asClinicScopedPayloadUser(payload, principal, clinic.id)
    const authData = { userType: 'clinic', supabaseUserId: principal.supabaseUserId, userEmail: principal.email }
    identity.extract.mockResolvedValue(authData)
    identity.validate.mockResolvedValue({ status: 'authenticated', authData })
    const post = (change: unknown, confirmation?: string, version = 'clinic-pairs-v1') =>
      handleEndpoints({
        config,
        request: new Request(
          `https://clinic-dashboard.test/api/clinic-dashboard/clinics/${clinic.id}/doctor-treatments/change`,
          {
            method: 'POST',
            headers: {
              Authorization: 'Bearer synthetic-personal-token',
              'X-Findmydoc-Clinic-Scope-Contract': 'clinic-scope-v1',
              'X-Findmydoc-Clinic-Pairs-Contract': version,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ change, confirmation }),
          },
        ),
      })
    return { clinic, pair, post }
  }

  it('previews both affected entries before unlinking the only pending pair', async () => {
    const { clinic, pair, post } = await setup()
    const change = {
      kind: 'unlink',
      assignmentId: String(pair.assignment.id),
      offeringId: String(pair.offer.id),
      doctorId: String(pair.doctor.id),
    }
    const response = await post(change)
    expect(response.status).toBe(409)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    const { error } = await response.json()
    expect(error.code).toBe('PAIR_CONFIRMATION_REQUIRED')
    expect(error.preview.affected).toEqual([
      { kind: 'doctor', id: change.doctorId, name: pair.doctor.fullName },
      { kind: 'offer', id: change.offeringId, name: expect.any(String) },
    ])
    expect((await payload.findByID({ collection: 'doctors', id: pair.doctor.id, depth: 0 })).active).toBe(true)
    const confirmed = await post(change, error.preview.revision)
    expect(await confirmed.json()).toEqual({ clinicId: String(clinic.id), status: 'applied' })
    expect((await payload.findByID({ collection: 'doctors', id: pair.doctor.id, depth: 0 })).active).toBe(false)
    expect((await payload.findByID({ collection: 'clinictreatments', id: pair.offer.id, depth: 0 })).active).toBe(false)
    expect(
      (await payload.find({ collection: 'doctortreatments', where: { id: { equals: pair.assignment.id } } })).docs,
    ).toHaveLength(0)
  })
})
