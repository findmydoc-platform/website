import { randomUUID } from 'node:crypto'
import type { Payload } from 'payload'
import { createInactiveDoctor } from './createClinicFixture'

type PairOptions = {
  clinicId: number
  doctorId: number
  active?: 'both' | 'doctor' | 'offer' | 'neither'
} & (
  { offerId: number; treatmentId?: never; price?: never } | { offerId?: never; treatmentId?: number; price?: number }
)

async function baselineTreatmentId(payload: Payload) {
  const { docs } = await payload.find({ collection: 'treatments', sort: 'id', depth: 0, limit: 1 })
  if (!docs[0]) throw new Error('Expected a baseline treatment for the clinic fixture')
  return docs[0].id
}

export async function createClinicPair(payload: Payload, options: PairOptions) {
  const { clinicId, doctorId, active } = options
  let doctor = await payload.findByID({ collection: 'doctors', id: doctorId, depth: 0 })
  if (doctor.clinic !== clinicId) throw new Error('Expected a doctor from the fixture clinic')
  let offer =
    options.offerId !== undefined
      ? await payload.findByID({ collection: 'clinictreatments', id: options.offerId, depth: 0 })
      : await payload.create({
          collection: 'clinictreatments',
          data: {
            active: false,
            clinic: clinicId,
            treatment: options.treatmentId ?? (await baselineTreatmentId(payload)),
            price: options.price ?? 100,
          },
          depth: 0,
        })
  if (offer.clinic !== clinicId) throw new Error('Expected an offer from the fixture clinic')
  const treatmentId = typeof offer.treatment === 'number' ? offer.treatment : offer.treatment.id
  const assignment = await payload.create({
    collection: 'doctortreatments',
    data: { doctor: doctorId, treatment: treatmentId, specializationLevel: 'specialist' },
    depth: 0,
  })
  if (active === 'doctor' || active === 'both') {
    doctor = await payload.update({ collection: 'doctors', id: doctorId, data: { active: true }, depth: 0 })
  }
  if (active === 'offer' || active === 'both') {
    offer = await payload.update({ collection: 'clinictreatments', id: offer.id, data: { active: true }, depth: 0 })
  }
  return { doctor, offer, treatmentId, assignment }
}

export async function createActiveClinicPair(payload: Payload, clinicId: number, treatmentId?: number) {
  const doctor = await createInactiveDoctor(payload, clinicId, randomUUID())
  return createClinicPair(payload, { clinicId, doctorId: doctor.id, treatmentId, active: 'both' })
}
