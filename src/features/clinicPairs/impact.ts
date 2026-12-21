import { projectClinicPairs } from './projection'
import { APIError, type PayloadRequest } from 'payload'
import type { readClinicPairs } from './eligibility'

export type PairState = Awaited<ReturnType<typeof readClinicPairs>>
export type PairTarget = { collection: 'doctors' | 'clinictreatments' | 'doctortreatments'; id: number }

export class LastClinicPair extends APIError {
  constructor() {
    super(
      'This change would remove the last active doctor and treatment pair. Assign and activate a replacement first.',
      409,
    )
  }
}

function remainingPairs({ active }: PairState, target: PairTarget) {
  return active.filter((pair) => {
    switch (target.collection) {
      case 'doctors':
        return pair.doctorId !== target.id
      case 'clinictreatments':
        return pair.offerId !== target.id
      case 'doctortreatments':
        return pair.assignmentId !== target.id
    }
  })
}

export async function clinicForPairChange(req: PayloadRequest, clinicId: number) {
  const [clinic] = (
    await req.payload.find({
      collection: 'clinics',
      where: { id: { equals: clinicId } },
      req,
      depth: 0,
      limit: 1,
      overrideAccess: true,
      select: { status: true, slug: true },
    })
  ).docs
  if (!clinic) throw new APIError('The clinic is unavailable.', 404)
  return clinic
}

export function pairImpact(
  state: PairState,
  target: PairTarget,
  published: boolean,
  replacement?: { doctor: number; treatment: number },
) {
  const remaining = remainingPairs(state, target)
  if (replacement && target.collection === 'doctortreatments') {
    for (const { assignment: _assignment, ...pair } of projectClinicPairs(state.doctors, state.offers, [replacement])) {
      if (pair.active) remaining.push({ ...pair, assignmentId: target.id })
    }
  }
  if (published && state.active.length && !remaining.length) throw new LastClinicPair()
  const doctors = new Set(state.active.map((pair) => pair.doctorId))
  const offers = new Set(state.active.map((pair) => pair.offerId))
  if (target.collection === 'doctors') doctors.delete(target.id)
  if (target.collection === 'clinictreatments') offers.delete(target.id)
  for (const pair of remaining) {
    doctors.delete(pair.doctorId)
    offers.delete(pair.offerId)
  }
  return {
    remaining,
    doctors: state.doctors.filter((row) => doctors.has(row.id)),
    offers: state.offers.filter((row) => offers.has(row.id)),
  }
}
