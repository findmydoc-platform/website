import { APIError, commitTransaction, initTransaction, killTransaction, type PayloadRequest } from 'payload'
import { z } from 'zod'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { assertClinicTreatmentTarget } from '@/features/clinicDashboard/treatments/authorization'
import { guardNotificationAuthorizationSession } from '@/features/clinicNotifications/authorizationBarrier'
import { dispatchDoctorJoinChangeRevalidation } from '@/hooks/revalidateClinicSurfaces'
import type { Doctortreatment } from '@/payload-types'
import { protectDoctorClinics } from './authorization'

const id = z
  .string()
  .regex(/^[1-9]\d*$/u)
  .refine((value) => Number.isSafeInteger(Number(value)))
export const doctorTreatmentInput = z.strictObject({
  doctorId: id,
  assignments: z
    .array(
      z.strictObject({
        offeringId: id,
        specializationLevel: z.enum(['general_practice', 'specialist', 'sub_specialist']),
      }),
    )
    .min(1)
    .max(100),
})

type Assignment = {
  id: string
  doctorId: string
  offeringId: string
  specializationLevel: Doctortreatment['specializationLevel']
}

async function clinicOffers(req: PayloadRequest, clinicId: number) {
  const byTreatment = new Map<number, string>()
  for (let page = 1; ; page++) {
    const result = await req.payload.find({
      collection: 'clinictreatments',
      req,
      overrideAccess: false,
      where: { clinic: { equals: clinicId }, 'treatment.deletedAt': { exists: false } },
      select: { treatment: true },
      depth: 0,
      page,
      limit: 100,
      sort: 'id',
    })
    for (const offer of result.docs) {
      const treatmentId = relationId(offer.treatment)
      if (treatmentId) byTreatment.set(treatmentId, String(offer.id))
    }
    if (!result.hasNextPage) return byTreatment
  }
}

async function linkedOffers(req: PayloadRequest, clinicId: number, offers: Map<number, string>, doctorId?: string) {
  const assignments: Assignment[] = []
  for (let page = 1; ; page++) {
    const result = await req.payload.find({
      collection: 'doctortreatments',
      req,
      overrideAccess: false,
      depth: 0,
      page,
      limit: 100,
      sort: 'id',
      select: { doctor: true, treatment: true, specializationLevel: true },
      where: {
        'doctor.clinic': { equals: clinicId },
        'doctor.deletedAt': { exists: false },
        ...(doctorId ? { doctor: { equals: doctorId } } : {}),
      },
    })
    for (const link of result.docs) {
      const owner = relationId(link.doctor)
      const treatmentId = relationId(link.treatment)
      const offeringId = treatmentId && offers.get(treatmentId)
      if (owner && offeringId)
        assignments.push({
          id: String(link.id),
          doctorId: String(owner),
          offeringId,
          specializationLevel: link.specializationLevel,
        })
    }
    if (!result.hasNextPage) return assignments
  }
}

async function authorize(req: PayloadRequest, clinicId: number) {
  if (req.user?.collection !== 'clinicStaff') throw new APIError('Clinic staff access is required.', 403)
  await assertClinicTreatmentTarget(req, clinicId)
}

export async function readDoctorTreatments(req: PayloadRequest, clinicId: number) {
  await authorize(req, clinicId)
  const offers = await clinicOffers(req, clinicId)
  const assignments = await linkedOffers(req, clinicId, offers)
  await authorize(req, clinicId)
  return { clinicId: String(clinicId), assignments }
}

export async function addDoctorTreatments(
  req: PayloadRequest,
  clinicId: number,
  input: z.infer<typeof doctorTreatmentInput>,
) {
  await authorize(req, clinicId)
  if (req.transactionID !== undefined) throw new APIError('Doctor assignments require their own transaction.', 503)
  const context = req.context
  req.context = { ...context, disableRevalidate: true }
  const created: Doctortreatment[] = []
  let assignments: Assignment[]
  try {
    if (!(await initTransaction(req))) throw new APIError('Cannot start the assignment transaction.', 503)
    const transactionID = await req.transactionID
    await protectDoctorClinics(req, [clinicId])
    const {
      docs: [doctor],
    } = await req.payload.find({
      collection: 'doctors',
      req,
      overrideAccess: false,
      depth: 0,
      limit: 1,
      select: { clinic: true },
      where: { id: { equals: input.doctorId }, clinic: { equals: clinicId } },
    })
    const offers = await clinicOffers(req, clinicId)
    const byId = new Map([...offers].map(([treatment, offering]) => [offering, treatment]))
    if (!doctor || input.assignments.some((row) => !byId.has(row.offeringId)))
      throw new APIError('The doctor or treatment offer is unavailable.', 404)
    assignments = await linkedOffers(req, clinicId, offers, input.doctorId)
    const assigned = new Set(assignments.map((row) => row.offeringId))
    for (const { offeringId, specializationLevel } of input.assignments) {
      if (assigned.has(offeringId)) continue
      const link = await req.payload.create({
        collection: 'doctortreatments',
        req,
        overrideAccess: false,
        depth: 0,
        data: { doctor: doctor.id, treatment: byId.get(offeringId)!, specializationLevel },
      })
      created.push(link)
      assignments.push({ id: String(link.id), doctorId: String(doctor.id), offeringId, specializationLevel })
      assigned.add(offeringId)
    }
    await authorize(req, clinicId)
    await guardNotificationAuthorizationSession({ req })
    if ((await req.transactionID) !== transactionID) throw new Error('Doctor assignments lost their transaction.')
    requireNotificationTransaction(req, transactionID)
    await commitTransaction(req)
  } catch (error) {
    await killTransaction(req)
    throw error
  } finally {
    req.context = context
  }
  for (const doc of created)
    await dispatchDoctorJoinChangeRevalidation({ collection: 'doctortreatments', doc, operation: 'create', req })
  return { clinicId: String(clinicId), assignments }
}
