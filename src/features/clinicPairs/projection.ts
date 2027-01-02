import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import type { Clinictreatment, Doctor, Doctortreatment } from '@/payload-types'

type PairDoctor = Pick<Doctor, 'id' | 'clinic' | 'active' | 'deletedAt'>
type PairOffer = Pick<Clinictreatment, 'id' | 'clinic' | 'treatment' | 'active'>
type Assignment = Pick<Doctortreatment, 'doctor' | 'treatment'>

export function projectClinicPairs<T extends Assignment>(
  doctors: readonly PairDoctor[],
  offers: readonly PairOffer[],
  assignments: readonly T[],
) {
  const byDoctor = new Map(doctors.filter((doctor) => !doctor.deletedAt).map((doctor) => [doctor.id, doctor]))
  const byClinicTreatment = new Map<string, PairOffer>()
  for (const offer of offers) {
    const clinic = relationId(offer.clinic)
    const treatment = relationId(offer.treatment)
    if (!clinic || !treatment || (typeof offer.treatment === 'object' && offer.treatment?.deletedAt)) continue
    byClinicTreatment.set(`${clinic}:${treatment}`, offer)
  }

  return assignments.flatMap((assignment) => {
    const doctorId = relationId(assignment.doctor)
    const treatmentId = relationId(assignment.treatment)
    if (!doctorId || !treatmentId) return []
    const doctor = byDoctor.get(doctorId)
    const clinicId = relationId(doctor?.clinic)
    if (!doctor || !clinicId) return []
    const offer = byClinicTreatment.get(`${clinicId}:${treatmentId}`)
    if (!offer) return []
    return [
      {
        clinicId,
        doctorId,
        treatmentId,
        offerId: offer.id,
        assignment,
        active: doctor.active === true && offer.active === true,
      },
    ]
  })
}
