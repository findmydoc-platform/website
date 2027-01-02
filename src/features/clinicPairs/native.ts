import { APIError, type PayloadRequest, type Where } from 'payload'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { guardNotificationAuthorizationSession } from '@/features/clinicNotifications/authorizationBarrier'
import { isCommandTarget } from './changes'
import { readClinicPairs } from './eligibility'
import { clinicForPairChange, pairImpact, type PairTarget } from './impact'

type Removal = PairTarget & { clinicId: number; transactionID: string | number }
type Input = { id?: string | number; where?: Where; data?: Record<string, unknown> }

const guarded = new WeakMap<PayloadRequest, Removal & { remaining: number[] }>()
const conflict = () =>
  new APIError('Edit one assignment, doctor or offer at a time. Refresh the clinic and try again.', 409)

export function scopePairOperation(input: Input, operation: string, candidates: number[]) {
  const data = input.data
  if (
    operation !== 'delete' &&
    !(
      data &&
      (['deletedAt', 'clinic', 'treatment', 'doctor'].some((field) => Object.hasOwn(data, field)) ||
        (Object.hasOwn(data, 'active') && data.active !== true && data.active !== 'true'))
    )
  )
    return
  if (input.id != null || !input.where) return
  if (candidates.length > 1) throw conflict()
  input.where = { and: [input.where, { id: { equals: candidates[0] ?? -1 } }] }
}

export async function guardPairLoss(
  req: PayloadRequest,
  collection: PairTarget['collection'],
  clinicId: number,
  original: Record<string, unknown>,
  draft?: Record<string, unknown>,
) {
  const id = relationId(original.id)
  if (!id) throw conflict()
  if (draft) {
    const same = (field: string) => relationId(draft[field]) === relationId(original[field])
    if (collection === 'doctortreatments') {
      if (same('doctor') && same('treatment')) return
    } else if (
      !original.active ||
      original.deletedAt ||
      (draft.active === true && !draft.deletedAt && same('clinic') && (collection === 'doctors' || same('treatment')))
    )
      return
  }
  const transactionID = await req.transactionID
  requireNotificationTransaction(req, transactionID)
  const state = await readClinicPairs({ payload: req.payload, req, clinicIds: [clinicId] })
  if (!state.active.length) return
  const clinic = await clinicForPairChange(req, clinicId)
  const doctor = relationId(draft?.doctor)
  const treatment = relationId(draft?.treatment)
  const impact = pairImpact(
    state,
    { collection, id },
    clinic.status === 'approved',
    doctor && treatment ? { doctor, treatment } : undefined,
  )
  if ((impact.doctors.length || impact.offers.length) && !isCommandTarget(req, collection, id, clinicId))
    throw new APIError('Review the additional deactivations in the Clinic Dashboard before making this change.', 409)
  guarded.set(req, {
    collection,
    id,
    clinicId,
    transactionID,
    remaining: impact.remaining.map((row) => row.assignmentId),
  })
}

export async function verifyPairLoss(req: PayloadRequest, collection: string, result: unknown) {
  const check = guarded.get(req)
  if (check?.collection !== collection) return
  guarded.delete(req)
  await guardNotificationAuthorizationSession({ req })
  if (check.transactionID !== (await req.transactionID)) throw conflict()
  requireNotificationTransaction(req, check.transactionID)
  if (
    result &&
    typeof result === 'object' &&
    'errors' in result &&
    Array.isArray(result.errors) &&
    result.errors.length
  )
    throw conflict()
  const state = await readClinicPairs({ payload: req.payload, req, clinicIds: [check.clinicId] })
  const active = new Set(state.active.map((row) => row.assignmentId))
  if (check.remaining.some((id) => !active.has(id))) throw conflict()
}
