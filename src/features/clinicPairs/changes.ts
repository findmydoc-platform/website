import { createHmac } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import {
  APIError,
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { assertClinicTreatmentTarget, protectClinicTreatments } from './authorization'
import { guardNotificationAuthorizationSession } from '@/features/clinicNotifications/authorizationBarrier'
import { dispatchClinicPairChangeRevalidation } from '@/hooks/revalidateClinicSurfaces'
import type { PairChangeInput } from './contracts'
import { readClinicPairs } from './eligibility'
import { clinicForPairChange, pairImpact, type PairState, type PairTarget } from './impact'

const conflict = () => new APIError('The assignment or active status changed. Refresh the clinic and try again.', 409)
const missing = () => new APIError('The doctor, assignment or offer is unavailable.', 404)

function resolveTarget(state: PairState, change: PairChangeInput['change']): PairTarget & { updatedAt: string } {
  if (change.kind === 'unlink') {
    const link = state.linked.find(
      (pair) =>
        pair.assignmentId === change.assignmentId &&
        pair.doctorId === change.doctorId &&
        pair.offerId === change.offeringId,
    )
    const assignment = state.assignments.find((row) => row.id === link?.assignmentId)
    if (!assignment) throw missing()
    return { collection: 'doctortreatments', id: assignment.id, updatedAt: assignment.updatedAt }
  }
  const row =
    change.kind === 'deactivateDoctor'
      ? state.doctors.find((doctor) => doctor.id === change.doctorId)
      : state.offers.find((offer) => offer.id === change.offeringId)
  if (!row) throw missing()
  if (!row.active || (change.kind === 'deactivateOffer' && row.updatedAt !== change.expectedRevision)) throw conflict()
  return {
    collection: change.kind === 'deactivateDoctor' ? 'doctors' : 'clinictreatments',
    id: row.id,
    updatedAt: row.updatedAt,
  }
}

function planChange(state: PairState, change: PairChangeInput['change'], published: boolean) {
  const target = resolveTarget(state, change)
  const { remaining, doctors, offers } = pairImpact(state, target, published)
  const names = new Map(state.treatments.map((treatment) => [treatment.id, treatment.name]))
  const affected = [
    ...doctors.map((doctor) => ({ kind: 'doctor' as const, id: String(doctor.id), name: doctor.fullName })),
    ...offers.map((offer) => ({
      kind: 'offer' as const,
      id: String(offer.id),
      name: names.get(relationId(offer.treatment)!)!,
    })),
  ]
  const writes: PairTarget[] = [
    target,
    ...doctors.map(({ id }) => ({ collection: 'doctors' as const, id })),
    ...offers.map(({ id }) => ({ collection: 'clinictreatments' as const, id })),
  ]
  const revisions = [...doctors, ...offers].map((row) => row.updatedAt)
  return { target, remaining, affected, writes, revisions }
}

async function requireActor(req: PayloadRequest, clinicId: number) {
  if (req.user?.collection === 'platformStaff')
    await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
  else if (req.user?.collection !== 'clinicStaff') throw new APIError('Staff access is required.', 403)
  await assertClinicTreatmentTarget(req, clinicId)
}

async function verifySession(req: PayloadRequest, transactionID: string | number) {
  if ((await req.transactionID) !== transactionID) throw new Error('The pair change lost its transaction.')
  requireNotificationTransaction(req, transactionID)
  await guardNotificationAuthorizationSession({ req })
}

const command = new WeakMap<PayloadRequest, PairTarget & { clinicId: number; transactionID: string | number }>()

async function writePairTarget(req: PayloadRequest, clinicId: number, target: PairTarget) {
  const transactionID = await req.transactionID
  requireNotificationTransaction(req, transactionID)
  if (command.has(req)) throw conflict()
  command.set(req, { ...target, clinicId, transactionID })
  try {
    const options = { id: target.id, req, depth: 0 }
    if (target.collection === 'doctortreatments') {
      await req.payload.delete({ ...options, collection: target.collection, overrideAccess: true })
    } else {
      await req.payload.update({
        ...options,
        collection: target.collection,
        data: { active: false },
        overrideAccess: false,
      })
    }
  } finally {
    command.delete(req)
  }
}

export function isCommandTarget(
  req: PayloadRequest,
  collection: PairTarget['collection'],
  id: number,
  clinicId: number,
) {
  const grant = command.get(req)
  return (
    grant?.transactionID === req.transactionID &&
    grant?.clinicId === clinicId &&
    grant.collection === collection &&
    grant.id === id
  )
}

function verifyChange(state: PairState, plan: ReturnType<typeof planChange>) {
  if (!isDeepStrictEqual(state.active, plan.remaining)) throw conflict()
  for (const { collection, id } of plan.writes) {
    if (collection === 'doctortreatments') {
      if (state.assignments.some((row) => row.id === id)) throw conflict()
    } else {
      const entries = collection === 'doctors' ? state.doctors : state.offers
      if (entries.find((row) => row.id === id)?.active !== false) throw conflict()
    }
  }
}

type PairCommand = PairChangeInput & { req: PayloadRequest; clinicId: number }

export function changeClinicPair(command: PairCommand) {
  return runPairChange(command, false)
}

async function runPairChange({ req, clinicId, change, confirmation }: PairCommand, retirePendingDoctor: boolean) {
  if (req.transactionID !== undefined) throw new APIError('Pair changes require their own transaction.', 503)
  await requireActor(req, clinicId)
  const previous = req.context
  req.context = { ...previous, disableRevalidate: true }
  const readState = () => readClinicPairs({ req, payload: req.payload, clinicIds: [clinicId] })
  try {
    if (!(await initTransaction(req))) throw new APIError('The pair transaction could not be started.', 503)
    const transactionID = await req.transactionID
    requireNotificationTransaction(req, transactionID)
    await protectClinicTreatments(req, [clinicId])
    await requireActor(req, clinicId)
    const clinic = await clinicForPairChange(req, clinicId)
    if (retirePendingDoctor && clinic.status === 'approved') throw conflict()
    const plan = planChange(await readState(), change, clinic.status === 'approved')
    const { affected, target, revisions } = plan
    const revision = createHmac('sha256', req.payload.secret)
      .update(
        JSON.stringify([
          'clinic-pairs-v1',
          req.user?.collection,
          req.user?.id,
          clinicId,
          change,
          target,
          affected,
          revisions,
        ]),
      )
      .digest('hex')
    await verifySession(req, transactionID)
    if (confirmation !== revision && (affected.length || confirmation !== undefined)) {
      await killTransaction(req)
      return { status: 'preview' as const, revision, affected }
    }
    for (const entry of plan.writes) {
      await verifySession(req, transactionID)
      await writePairTarget(req, clinicId, entry)
    }
    await verifySession(req, transactionID)
    verifyChange(await readState(), plan)
    await requireActor(req, clinicId)
    await verifySession(req, transactionID)
    await commitTransaction(req)
    req.context = previous
    dispatchClinicPairChangeRevalidation(req, clinic, plan.writes)
    return { status: 'applied' as const }
  } catch (error) {
    await killTransaction(req)
    throw error
  } finally {
    req.context = previous
  }
}

export async function deactivateClinicDoctor({
  payload,
  user,
  clinicId,
  doctorId,
  disableRevalidate,
}: {
  payload: Payload
  user: NonNullable<PayloadRequest['user']>
  clinicId: number
  doctorId: number
  disableRevalidate?: boolean
}) {
  const req = await createLocalReq({ user, context: { disableRevalidate } }, payload)
  await requireCurrentPlatformStaff(req, { propagateDatabaseFailure: true })
  const retirement = { req, clinicId, change: { kind: 'deactivateDoctor' as const, doctorId } }
  const result = await runPairChange(retirement, true)
  if (result.status === 'preview') {
    const confirmed = await runPairChange({ ...retirement, confirmation: result.revision }, true)
    if (confirmed.status !== 'applied') throw conflict()
  }
}
