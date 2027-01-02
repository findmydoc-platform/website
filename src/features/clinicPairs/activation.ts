import { APIError, type PayloadRequest } from 'payload'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import { readClinicPairs } from './eligibility'

export class AssignmentRequired extends APIError {
  constructor(target: 'doctors' | 'clinictreatments') {
    super(
      target === 'doctors'
        ? 'Assign a treatment offer from this clinic before activating the doctor.'
        : 'Assign this offer to a doctor at this clinic before activating it.',
      422,
    )
  }
}

export async function guardPairChange(
  req: PayloadRequest,
  collection: 'doctors' | 'doctortreatments' | 'clinictreatments',
  clinicId: number,
  original: Record<string, unknown> | undefined,
  draft: Record<string, unknown>,
) {
  if (collection === 'doctortreatments') {
    const doctorId = relationId(draft.doctor)
    const treatmentId = relationId(draft.treatment)
    if (!doctorId || !treatmentId) return
    const { doctors, offers } = await readClinicPairs({ payload: req.payload, req, clinicIds: [clinicId] })
    if (
      !doctors.some((doctor) => doctor.id === doctorId && relationId(doctor.clinic) === clinicId) ||
      !offers.some((offer) => relationId(offer.treatment) === treatmentId && relationId(offer.clinic) === clinicId)
    )
      throw new APIError('Select an existing doctor and treatment offer from this clinic.', 422)
    return
  }
  if (draft.active !== true) return
  const moved =
    relationId(original?.clinic) !== clinicId ||
    (collection === 'clinictreatments' && relationId(original?.treatment) !== relationId(draft.treatment))
  if (original?.active === true && !original.deletedAt && !moved) return
  if (!original || moved) throw new AssignmentRequired(collection)
  const restoring = collection === 'doctors' && original.deletedAt && !draft.deletedAt ? relationId(original.id) : null
  const { linked } = await readClinicPairs({
    payload: req.payload,
    req,
    clinicIds: [clinicId],
    restoringDoctors: restoring ? [restoring] : undefined,
  })
  if (
    !linked.some(
      (pair) => pair.clinicId === clinicId && (collection === 'doctors' ? pair.doctorId : pair.offerId) === original.id,
    )
  )
    throw new AssignmentRequired(collection)
}

export type ActivationTarget = { id: number; clinic?: unknown; active?: boolean; deletedAt?: string | null }

export async function guardConditionalActivation(
  req: PayloadRequest,
  collection: 'doctors' | 'clinictreatments',
  records: readonly ActivationTarget[],
) {
  const targets = records.filter((record) => !record.active || record.deletedAt)
  if (!targets.length) return
  const clinicIds = [...new Set(targets.map((record) => relationId(record.clinic)).filter((id) => id !== null))]
  const { linked } = await readClinicPairs({
    payload: req.payload,
    req,
    clinicIds,
    restoringDoctors:
      collection === 'doctors' ? targets.filter((row) => row.deletedAt).map((row) => row.id) : undefined,
  })
  const eligible = new Set(linked.map((pair) => (collection === 'doctors' ? pair.doctorId : pair.offerId)))
  if (targets.some((record) => !eligible.has(record.id))) throw new AssignmentRequired(collection)
}
