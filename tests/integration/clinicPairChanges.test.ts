import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { prepareClinicGalleryAndHours, createPublicClinicFixture } from '../fixtures/createPublicClinicFixture'
import { createClinicPair, createActiveClinicPair } from '../fixtures/clinicPair'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import {
  replaceClinicTestUserAssignment,
  createClinicTestUser,
  asClinicScopedPayloadUser,
  cleanupTrackedUsers,
} from '../fixtures/testUsers'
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
    return { clinic, pair, post, principal }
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

  it('rejects native writes that remove the last published pair even with internal access and skip flags', async () => {
    const { clinic, doctor, offer, assignment, treatmentId } = await createPublicClinicFixture(payload, cityId, {
      slugPrefix: prefix,
    })
    clinics.push(clinic.id)
    const other = await createClinicFixture(payload, cityId, { slugPrefix: prefix + '-other' })
    clinics.push(other.clinic.id)
    const base = { overrideAccess: true, depth: 0, context: { skipHooks: true, seedReset: true } }
    const unchanged = async () => {
      expect(await payload.findByID({ collection: 'doctors', id: doctor.id, depth: 0 })).toMatchObject({
        clinic: clinic.id,
        active: true,
      })
      expect(await payload.findByID({ collection: 'clinictreatments', id: offer.id, depth: 0 })).toMatchObject({
        clinic: clinic.id,
        active: true,
        price: offer.price,
      })
      expect(await payload.findByID({ collection: 'doctortreatments', id: assignment.id, depth: 0 })).toMatchObject({
        doctor: doctor.id,
        treatment: treatmentId,
      })
    }
    const blocked = { status: 409 }
    await expect(
      payload.update({ ...base, collection: 'doctors', id: doctor.id, data: { active: false } }),
    ).rejects.toMatchObject(blocked)
    await expect(
      payload.update({ ...base, collection: 'doctors', id: doctor.id, data: { deletedAt: new Date().toISOString() } }),
    ).rejects.toMatchObject(blocked)
    await expect(
      payload.update({
        ...base,
        collection: 'doctors',
        id: doctor.id,
        data: { clinic: other.clinic.id, active: false },
      }),
    ).rejects.toMatchObject(blocked)
    await expect(
      payload.update({ ...base, collection: 'clinictreatments', id: offer.id, data: { active: false, price: 900 } }),
    ).rejects.toMatchObject(blocked)
    await expect(payload.delete({ ...base, collection: 'clinictreatments', id: offer.id })).rejects.toMatchObject(
      blocked,
    )
    await expect(payload.delete({ ...base, collection: 'doctortreatments', id: assignment.id })).rejects.toMatchObject(
      blocked,
    )
    await expect(
      payload.update({
        ...base,
        collection: 'treatments',
        id: treatmentId,
        data: { deletedAt: new Date().toISOString() },
      }),
    ).rejects.toMatchObject(blocked)
    await unchanged()
    const secondTreatment = (
      await payload.find({ collection: 'treatments', depth: 0, where: { id: { not_equals: treatmentId } }, limit: 1 })
    ).docs[0]!
    await expect(
      payload.update({
        ...base,
        collection: 'treatments',
        where: { id: { in: [treatmentId, secondTreatment.id] } },
        data: { deletedAt: new Date().toISOString() },
      }),
    ).rejects.toMatchObject(blocked)
    const second = await createActiveClinicPair(payload, clinic.id, secondTreatment.id)
    await expect(
      payload.delete({
        ...base,
        collection: 'doctortreatments',
        where: { id: { in: [assignment.id, second.assignment.id] } },
      }),
    ).rejects.toMatchObject(blocked)
    await expect(
      payload.update({
        ...base,
        collection: 'doctors',
        where: { clinic: { equals: clinic.id } },
        data: { active: false },
      }),
    ).rejects.toMatchObject(blocked)
    await expect(
      payload.update({
        ...base,
        collection: 'clinictreatments',
        where: { clinic: { equals: clinic.id } },
        data: { active: false },
      }),
    ).rejects.toMatchObject(blocked)
    await expect(payload.delete({ ...base, collection: 'doctortreatments', id: assignment.id })).rejects.toMatchObject(
      blocked,
    )
    await unchanged()
  })

  async function twoPublicPairs() {
    const initial = await setup()
    const { clinic, pair } = initial
    const another = (
      await payload.find({
        collection: 'treatments',
        depth: 0,
        where: { id: { not_equals: pair.treatmentId } },
        limit: 1,
      })
    ).docs[0]!
    const second = await createActiveClinicPair(payload, clinic.id, another.id)
    await prepareClinicGalleryAndHours(payload, clinic.id)
    await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'approved' } })
    return { ...initial, second }
  }
  it('keeps the losing pair intact when two independently safe deactivations compete', async () => {
    const { post, pair, second, clinic } = await twoPublicPairs()
    const changes = [
      { kind: 'deactivateDoctor', doctorId: String(pair.doctor.id) },
      { kind: 'deactivateOffer', offeringId: String(second.offer.id), expectedRevision: second.offer.updatedAt },
    ]
    const previews = await Promise.all(changes.map(async (change) => (await (await post(change)).json()).error))
    expect(
      previews.map((error) => error.preview.affected.map(({ kind, id }: { kind: string; id: string }) => [kind, id])),
    ).toEqual([[['offer', String(pair.offer.id)]], [['doctor', String(second.doctor.id)]]])
    const attempts = await Promise.all(changes.map((change, index) => post(change, previews[index].preview.revision)))
    expect(attempts.map((r) => r.status).sort()).toEqual([200, 409])
    const loser = attempts.findIndex((r) => r.status === 409)
    expect(await attempts[loser]!.json()).toEqual({ error: { code: 'LAST_PAIR_REQUIRED' } })
    for (const [index, entry] of [pair, second].entries()) {
      expect((await payload.findByID({ collection: 'doctors', id: entry.doctor.id, depth: 0 })).active).toBe(
        index === loser,
      )
      expect((await payload.findByID({ collection: 'clinictreatments', id: entry.offer.id, depth: 0 })).active).toBe(
        index === loser,
      )
      expect(
        (await payload.findByID({ collection: 'doctortreatments', id: entry.assignment.id, depth: 0 })).doctor,
      ).toBe(entry.doctor.id)
    }
    expect((await payload.findByID({ collection: 'clinics', id: clinic.id, depth: 0 })).status).toBe('approved')
  })
  it('refreshes a stale unlink preview even after the list becomes empty', async () => {
    const { post, pair, second, clinic } = await twoPublicPairs()
    const change = {
      kind: 'unlink',
      assignmentId: String(pair.assignment.id),
      offeringId: String(pair.offer.id),
      doctorId: String(pair.doctor.id),
    }
    const preview = (await (await post(change)).json()).error.preview
    await createClinicPair(payload, { clinicId: clinic.id, doctorId: pair.doctor.id, offerId: second.offer.id })
    const stale = await post(change, preview.revision)
    expect(stale.status).toBe(409)
    const refreshed = (await stale.json()).error
    expect(refreshed).toMatchObject({
      code: 'PAIR_CONFIRMATION_STALE',
      preview: { affected: [{ kind: 'offer', id: String(pair.offer.id) }] },
    })
    await createClinicPair(payload, { clinicId: clinic.id, doctorId: second.doctor.id, offerId: pair.offer.id })
    const empty = (await (await post(change, refreshed.preview.revision)).json()).error
    expect(empty).toMatchObject({ code: 'PAIR_CONFIRMATION_STALE', preview: { affected: [] } })
    expect((await payload.findByID({ collection: 'doctortreatments', id: pair.assignment.id, depth: 0 })).doctor).toBe(
      pair.doctor.id,
    )
    expect((await post(change, empty.preview.revision)).status).toBe(200)
    expect((await payload.findByID({ collection: 'doctors', id: pair.doctor.id, depth: 0 })).active).toBe(true)
    expect((await payload.findByID({ collection: 'clinictreatments', id: pair.offer.id, depth: 0 })).active).toBe(true)
  })

  it('rolls back unlink and doctor deactivation if the final offer write fails', async () => {
    const { post, pair } = await twoPublicPairs()
    const change = {
      kind: 'unlink',
      assignmentId: String(pair.assignment.id),
      offeringId: String(pair.offer.id),
      doctorId: String(pair.doctor.id),
    }
    const preview = (await (await post(change)).json()).error.preview
    const observed: unknown[] = []
    const hooks = payload.collections.clinictreatments.config.hooks
    const original = hooks.afterChange
    hooks.afterChange = [
      ...(original ?? []),
      async ({ doc, req }) => {
        if (doc.id === pair.offer.id && !doc.active) {
          const links = await payload.find({
            collection: 'doctortreatments',
            where: { id: { equals: pair.assignment.id } },
            req,
            depth: 0,
          })
          const doctor = await payload.findByID({ collection: 'doctors', id: pair.doctor.id, req, depth: 0 })
          observed.push({ links: links.totalDocs, active: doctor.active })
          throw new Error('Rejected offer write')
        }
        return doc
      },
    ]
    try {
      expect((await post(change, preview.revision)).status).toBe(503)
    } finally {
      hooks.afterChange = original
    }
    expect(observed).toEqual([{ links: 0, active: false }])
    expect((await payload.findByID({ collection: 'doctortreatments', id: pair.assignment.id, depth: 0 })).doctor).toBe(
      pair.doctor.id,
    )
    expect((await payload.findByID({ collection: 'doctors', id: pair.doctor.id, depth: 0 })).active).toBe(true)
    expect((await payload.findByID({ collection: 'clinictreatments', id: pair.offer.id, depth: 0 })).active).toBe(true)
  })

  it('rejects a foreign doctor, an outdated offer and a confirmation after the staff member loses access', async () => {
    const { pair, post, principal } = await setup()
    const other = await createClinicFixture(payload, cityId, { slugPrefix: prefix + '-other' })
    clinics.push(other.clinic.id)
    expect((await post({ kind: 'deactivateDoctor', doctorId: String(other.doctor.id) })).status).toBe(404)
    const change = {
      kind: 'deactivateOffer',
      offeringId: String(pair.offer.id),
      expectedRevision: pair.offer.updatedAt,
    }
    expect((await post({ ...change, expectedRevision: '2020-01-01T00:00:00Z' })).status).toBe(409)
    const preview = (await (await post(change)).json()).error.preview
    await replaceClinicTestUserAssignment(payload, principal.id, null, { skipClinicStaffAuthSync: true })
    expect((await post(change, preview.revision)).status).toBe(403)
    expect((await payload.findByID({ collection: 'doctors', id: pair.doctor.id, depth: 0 })).active).toBe(true)
    expect((await payload.findByID({ collection: 'clinictreatments', id: pair.offer.id, depth: 0 })).active).toBe(true)
  })

  it('accepts a transfer with active replacements and leaves both doctors active', async () => {
    const { clinic, pair, second } = await twoPublicPairs()
    await createClinicPair(payload, { clinicId: clinic.id, doctorId: pair.doctor.id, offerId: second.offer.id })
    await payload.update({ collection: 'doctortreatments', id: pair.assignment.id, data: { doctor: second.doctor.id } })
    expect((await payload.findByID({ collection: 'doctortreatments', id: pair.assignment.id, depth: 0 })).doctor).toBe(
      second.doctor.id,
    )
    const active = await payload.find({
      collection: 'doctors',
      where: { clinic: { equals: clinic.id } },
      overrideAccess: false,
      depth: 0,
    })
    expect(active.docs.map((row) => row.id)).toEqual(expect.arrayContaining([pair.doctor.id, second.doctor.id]))
  })
})
