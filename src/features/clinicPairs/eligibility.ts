import type { Payload, PayloadRequest } from 'payload'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import { projectClinicPairs } from './projection'

type PairRead = {
  payload: Payload
  req?: PayloadRequest
  clinicIds: readonly number[]
  restoringDoctors?: readonly number[]
}

async function pages<T>(read: (page: number) => Promise<{ docs: T[]; hasNextPage: boolean }>) {
  const docs: T[] = []
  for (let page = 1; ; page++) {
    const result = await read(page)
    docs.push(...result.docs)
    if (!result.hasNextPage) return docs
  }
}

const options = { depth: 0, pagination: true, limit: 200, sort: 'id', overrideAccess: true } as const

export async function readClinicPairs({ payload, req, clinicIds, restoringDoctors }: PairRead) {
  const scope = { clinic: { in: [...clinicIds] } }
  const records = clinicIds.length
    ? await pages((page) =>
        payload.find({
          ...options,
          req,
          page,
          collection: 'doctors',
          ...(restoringDoctors?.length ? { trash: true } : {}),
          where: scope,
          select: { deletedAt: true, clinic: true, active: true, updatedAt: true, fullName: true },
        }),
      )
    : []
  const doctors = records.flatMap((doctor) =>
    !doctor.deletedAt ? [doctor] : restoringDoctors?.includes(doctor.id) ? [{ ...doctor, deletedAt: null }] : [],
  )
  const offers = clinicIds.length
    ? await pages((page) =>
        payload.find({
          ...options,
          req,
          page,
          collection: 'clinictreatments',
          where: scope,
          select: { clinic: true, treatment: true, active: true, updatedAt: true },
        }),
      )
    : []
  const treatmentIds = [...new Set(offers.map((offer) => relationId(offer.treatment)).filter((id) => id !== null))]
  const treatments = treatmentIds.length
    ? await pages((page) =>
        payload.find({
          ...options,
          req,
          page,
          collection: 'treatments',
          where: { id: { in: treatmentIds } },
          select: { updatedAt: true, name: true },
        }),
      )
    : []
  const live = new Set(treatments.map((treatment) => treatment.id))
  const liveOffers = offers.filter((offer) => live.has(relationId(offer.treatment) ?? 0))
  const assignments = doctors.length
    ? await pages((page) =>
        payload.find({
          ...options,
          req,
          page,
          collection: 'doctortreatments',
          where: { doctor: { in: doctors.map((doctor) => doctor.id) } },
          select: { doctor: true, treatment: true, updatedAt: true },
        }),
      )
    : []
  const linked = projectClinicPairs(doctors, liveOffers, assignments).map(({ assignment, ...pair }) => ({
    ...pair,
    assignmentId: assignment.id,
  }))
  return { doctors, offers: liveOffers, assignments, treatments, linked, active: linked.filter((pair) => pair.active) }
}

async function readPublicPairs(req: PayloadRequest, clinicIds?: number[]) {
  const active: Awaited<ReturnType<typeof readClinicPairs>>['active'] = []
  const updatedAt: string[] = []
  for (let page = 1; ; page++) {
    const result = await req.payload.find({
      ...options,
      req,
      page,
      collection: 'clinics',
      select: { status: true },
      where: { status: { equals: 'approved' }, ...(clinicIds ? { id: { in: clinicIds } } : {}) },
    })
    const rows = await readClinicPairs({ payload: req.payload, req, clinicIds: result.docs.map(({ id }) => id) })
    active.push(...rows.active)
    for (const row of [...rows.doctors, ...rows.assignments, ...rows.offers])
      if (row.updatedAt) updatedAt.push(row.updatedAt)
    if (!result.hasNextPage) break
  }
  return { active, updatedAt }
}

type PublicPairScope = {
  readonly clinicIds: number[]
  snapshot?: ReturnType<typeof readPublicPairs>
}

const scopesKey = Symbol.for('findmydoc.clinic-pairs.public-reads.v1')
const existingScopes: unknown = Reflect.get(globalThis, scopesKey)
const scopes = (existingScopes ?? new WeakMap<object, PublicPairScope>()) as WeakMap<object, PublicPairScope>
if (!existingScopes)
  Object.defineProperty(globalThis, scopesKey, { value: scopes, writable: false, configurable: false })

function readScopedPairs(req: PayloadRequest, scope: PublicPairScope) {
  return (scope.snapshot ??= readPublicPairs(req, scope.clinicIds))
}

export class PublicPairRead {
  readonly #scope: PublicPairScope
  constructor(clinicIds: number[]) {
    this.#scope = { clinicIds: [...clinicIds] }
    scopes.set(this, this.#scope)
  }
  read(req: PayloadRequest) {
    return readScopedPairs(req, this.#scope)
  }
  async timestamps() {
    return (await this.#scope.snapshot)?.updatedAt ?? []
  }
}

export async function publicPairAccess(
  req: PayloadRequest,
  collection: 'doctors' | 'clinictreatments' | 'doctortreatments' | 'doctorspecialties',
) {
  const reader = req.context?.publicPairRead
  const scope = reader && typeof reader === 'object' ? scopes.get(reader) : undefined
  const { active } = await (scope ? readScopedPairs(req, scope) : readPublicPairs(req))
  const ids = new Set<number>()
  for (const pair of active) {
    ids.add(
      collection === 'clinictreatments'
        ? pair.offerId
        : collection === 'doctortreatments'
          ? pair.assignmentId
          : pair.doctorId,
    )
  }
  return {
    [collection === 'doctorspecialties' ? 'doctor' : 'id']: ids.size ? { in: [...ids] } : { equals: -1 },
    ...(collection === 'doctors' || collection === 'clinictreatments' ? { active: { equals: true } } : {}),
  }
}
