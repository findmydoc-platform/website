import { describe, expect, it, vi } from 'vitest'
import { PublicPairRead, publicPairAccess } from '@/features/clinicPairs/eligibility'
import { createMockPayload, createMockReq } from '../../helpers/testHelpers'

const doctorUpdatedAt = '2026-03-10T09:00:00.000Z'
const assignmentUpdatedAt = '2026-04-04T11:00:00.000Z'
const otherClinicUpdatedAt = '2026-05-01T10:00:00.000Z'

function publicCatalog() {
  const payload = createMockPayload()
  const clinics = [
    { id: 1, status: 'approved' },
    { id: 2, status: 'approved' },
    { id: 3, status: 'pending' },
  ]
  const doctors = [
    { id: 11, clinic: 1, active: true, updatedAt: doctorUpdatedAt },
    { id: 12, clinic: 1, active: false },
    { id: 21, clinic: 2, active: true, updatedAt: otherClinicUpdatedAt },
    { id: 31, clinic: 3, active: true },
  ]
  const offers = [
    { id: 101, clinic: 1, active: true, treatment: 7 },
    { id: 102, clinic: 1, active: true, treatment: 8 },
    { id: 201, clinic: 2, active: true, treatment: 7 },
    { id: 301, clinic: 3, active: true, treatment: 7 },
  ]
  const assignments = [
    { id: 111, doctor: 11, treatment: 7, updatedAt: assignmentUpdatedAt },
    { id: 112, doctor: 12, treatment: 8 },
    { id: 211, doctor: 21, treatment: 7 },
    { id: 311, doctor: 31, treatment: 7 },
  ]
  payload.find.mockImplementation(async ({ collection, where }) => {
    switch (collection) {
      case 'clinics':
        return {
          docs: clinics.filter(
            ({ id, status }) => status === where.status.equals && (!where.id || where.id.in.includes(id)),
          ),
        }
      case 'doctors':
        return { docs: doctors.filter(({ clinic }) => where.clinic.in.includes(clinic)) }
      case 'clinictreatments':
        return { docs: offers.filter(({ clinic }) => where.clinic.in.includes(clinic)) }
      case 'treatments':
        return { docs: [{ id: 7 }, { id: 8 }].filter(({ id }) => where.id.in.includes(id)) }
      case 'doctortreatments':
        return { docs: assignments.filter(({ doctor }) => where.doctor.in.includes(doctor)) }
      default:
        throw new Error('Unexpected public pair collection')
    }
  })
  return { payload, doctors }
}

describe('public pair access', () => {
  it('shares one clinic scope and its freshness across separately loaded page and access modules', async () => {
    const { payload } = publicCatalog()
    const publicPairRead = new PublicPairRead([1, 3])
    vi.resetModules()
    const { publicPairAccess: checkAccess } = await import('@/features/clinicPairs/eligibility')
    const request = () => createMockReq(null, payload, { context: { publicPairRead } })

    const [offers, doctors] = await Promise.all([
      checkAccess(request(), 'clinictreatments'),
      checkAccess(request(), 'doctors'),
    ])
    expect(offers).toEqual({ id: { in: [101] }, active: { equals: true } })
    expect(doctors).toEqual({ id: { in: [11] }, active: { equals: true } })
    expect(await checkAccess(request(), 'doctorspecialties')).toEqual({ doctor: { in: [11] } })
    expect(await checkAccess(request(), 'doctortreatments')).toEqual({ id: { in: [111] } })
    expect(await publicPairRead.timestamps()).toEqual([doctorUpdatedAt, assignmentUpdatedAt])
    expect(payload.find.mock.calls.filter(([args]) => args.collection === 'clinics')).toHaveLength(1)
  })

  it('uses ordinary public eligibility for unregistered contexts without invoking their methods', async () => {
    const { payload } = publicCatalog()
    const read = vi.fn()
    const lookalike = { clinicIds: [3], read }
    const inherited = Object.create(PublicPairRead.prototype, { read: { value: read } })
    for (const publicPairRead of [undefined, lookalike, inherited]) {
      const request = createMockReq(null, payload, { context: { publicPairRead } })
      expect(await publicPairAccess(request, 'doctors')).toEqual({ id: { in: [11, 21] }, active: { equals: true } })
    }
    expect(read).not.toHaveBeenCalled()
  })

  it('isolates overlapping reads and evaluates the same clinic again on a later request', async () => {
    const { payload, doctors } = publicCatalog()
    const first = new PublicPairRead([1])
    const second = new PublicPairRead([2])
    const read = (publicPairRead: PublicPairRead) =>
      publicPairAccess(createMockReq(null, payload, { context: { publicPairRead } }), 'doctortreatments')

    expect(await Promise.all([read(first), read(second)])).toEqual([{ id: { in: [111] } }, { id: { in: [211] } }])
    expect(await second.timestamps()).toEqual([otherClinicUpdatedAt])

    doctors[0]!.active = false
    doctors[0]!.updatedAt = '2026-06-02T09:00:00.000Z'
    const next = new PublicPairRead([1])
    expect(await next.timestamps()).toEqual([])
    expect(await read(next)).toEqual({ id: { equals: -1 } })
    expect(await next.timestamps()).toContain('2026-06-02T09:00:00.000Z')
    expect(await first.timestamps()).toEqual([doctorUpdatedAt, assignmentUpdatedAt])
  })
})
