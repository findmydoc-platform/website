import type { PayloadRequest } from 'payload'
import { z } from 'zod'
import { clinicAssignmentRelationId } from '@/auth/utilities/clinicStaffAssignment'
import { clinicTreatmentCreateInputSchema } from '@/features/clinicDashboard/treatments/contracts'
import {
  ClinicTreatmentServiceError,
  createClinicTreatment,
  updateClinicTreatment,
} from '@/features/clinicDashboard/treatments/service'
import { taskId, taskPagination, taskRevision } from './taskInputs'
import {
  defineGroupedTaskTool,
  defineTaskAction,
  defineTaskTool,
  McpTaskError,
  type TaskGrantSection,
} from './taskTools'

export const clinicTreatmentGrantSection = {
  name: 'clinicTreatmentOfferings',
  label: 'Clinic treatment offerings',
  description: 'Read or change one clinic’s Treatment offerings and their EUR prices.',
  grants: {
    read: { label: 'Read clinic treatment offerings', description: 'See current prices, availability and revisions.' },
    create: { label: 'Create inactive offerings', description: 'Add an existing Treatment to one clinic as inactive.' },
    updatePrice: { label: 'Change offering prices', description: 'Set the EUR price for an existing offering.' },
    activate: { label: 'Activate offerings', description: 'Make an existing offering available to the public.' },
    deactivate: { label: 'Deactivate offerings', description: 'Hide an offering and retain its price.' },
  },
} satisfies TaskGrantSection

const readClinic = (req: PayloadRequest, clinicId: number) =>
  req.payload.findByID({
    collection: 'clinics',
    id: clinicId,
    depth: 0,
    overrideAccess: false,
    req,
    select: { name: true },
  })

const projection = (
  clinicId: number,
  offeringId: number,
  treatmentId: number,
  state: { active: boolean; priceEUR: number; revision: string },
  treatmentLabel: string | null,
) => ({
  clinicId,
  offeringId,
  treatmentId,
  treatmentLabel,
  active: state.active,
  priceEUR: state.priceEUR,
  revision: state.revision,
})

const readClinicTreatments = defineTaskTool(
  'readClinicTreatments',
  'Read the current EUR price, availability and revision for one clinic’s Treatment offerings. Pass offeringId to read one offering before a change.',
  defineTaskAction(
    ['clinicTreatmentOfferings.read'],
    z.strictObject({ clinicId: taskId, offeringId: taskId.optional(), ...taskPagination }),
    async (req, { clinicId, offeringId, limit = 20, page = 1 }) => {
      const clinic = await readClinic(req, clinicId)
      const found = await req.payload.find({
        collection: 'clinictreatments',
        depth: 0,
        limit,
        page,
        overrideAccess: false,
        req,
        sort: 'id',
        select: { active: true, price: true, treatment: true, updatedAt: true },
        where: {
          clinic: { equals: clinicId },
          ...(offeringId !== undefined ? { id: { equals: offeringId } } : {}),
        },
      })
      if (offeringId !== undefined && found.docs.length === 0) throw new McpTaskError('invalid_input')
      const treatmentIds = found.docs.map(({ treatment }) => clinicAssignmentRelationId(treatment))
      const names = new Map<number, string>()
      if (treatmentIds.length) {
        const { docs } = await req.payload.find({
          collection: 'treatments',
          depth: 0,
          limit: treatmentIds.length,
          overrideAccess: false,
          pagination: false,
          req,
          select: { name: true },
          where: { id: { in: treatmentIds.filter((id) => id !== null) } },
        })
        for (const treatment of docs) names.set(treatment.id, treatment.name)
      }
      return {
        clinicId,
        clinicName: clinic.name,
        offerings: found.docs.map((offering) => {
          const treatmentId = clinicAssignmentRelationId(offering.treatment)
          if (treatmentId === null) throw new McpTaskError('unavailable')
          return projection(
            clinicId,
            offering.id,
            treatmentId,
            { active: offering.active, priceEUR: offering.price, revision: offering.updatedAt },
            names.get(treatmentId) ?? null,
          )
        }),
        nextPage: found.nextPage ?? null,
      }
    },
  ),
)

const priceEUR = clinicTreatmentCreateInputSchema.shape.priceEUR
const updateTarget = z.strictObject({ clinicId: taskId, offeringId: taskId, expectedRevision: taskRevision })
const write = { write: true }

function rethrowClinicTreatmentFailure(error: unknown): never {
  if (error instanceof ClinicTreatmentServiceError) {
    if (error.kind === 'conflict') throw new McpTaskError('conflict')
    if (error.kind === 'not-found' || error.kind === 'invalid-input') throw new McpTaskError('invalid_input')
  }
  throw error
}

function writeResult(clinicId: number, clinicName: string, result: Awaited<ReturnType<typeof updateClinicTreatment>>) {
  return {
    ...projection(clinicId, Number(result.id), Number(result.treatment.id), result, result.treatment.name),
    clinicName,
  }
}

async function changeOffering(
  req: PayloadRequest,
  target: z.infer<typeof updateTarget>,
  change: { active: boolean; priceEUR?: number } | { priceEUR: number },
) {
  const { clinicId, offeringId, expectedRevision } = target
  const clinic = await readClinic(req, clinicId)
  try {
    const result = await updateClinicTreatment(
      req,
      clinicId,
      { offeringId: String(offeringId), expectedRevision, ...change },
      { overrideAccess: false },
    )
    return writeResult(clinicId, clinic.name, result)
  } catch (error) {
    rethrowClinicTreatmentFailure(error)
  }
}

const manageClinicTreatment = defineGroupedTaskTool(
  'manageClinicTreatment',
  'Create an inactive offering or change its price or visibility. Read the current offering before changing it. For activation, deactivation or an active price change, show the clinic, Treatment and price effect in chat and ask the user before calling. Read again after an indeterminate write. After a conflict, obtain a fresh revision and preview the change again.',
  {
    createInactive: defineTaskAction(
      ['clinicTreatmentOfferings.create'],
      z.strictObject({ clinicId: taskId, treatmentId: taskId, priceEUR }),
      async (req, { clinicId, treatmentId, priceEUR }) => {
        const clinic = await readClinic(req, clinicId)
        try {
          const result = await createClinicTreatment(
            req,
            clinicId,
            { treatmentId: String(treatmentId), priceEUR },
            { overrideAccess: false },
          )
          return writeResult(clinicId, clinic.name, result)
        } catch (error) {
          rethrowClinicTreatmentFailure(error)
        }
      },
      write,
    ),
    updatePrice: defineTaskAction(
      ['clinicTreatmentOfferings.updatePrice'],
      updateTarget.extend({ priceEUR }),
      (req, { priceEUR, ...target }) => changeOffering(req, target, { priceEUR }),
      write,
    ),
    activate: defineTaskAction(
      ['clinicTreatmentOfferings.activate'],
      updateTarget,
      (req, target) => changeOffering(req, target, { active: true }),
      write,
    ),
    updatePriceAndActivate: defineTaskAction(
      ['clinicTreatmentOfferings.updatePrice', 'clinicTreatmentOfferings.activate'],
      updateTarget.extend({ priceEUR }),
      (req, { priceEUR, ...target }) => changeOffering(req, target, { active: true, priceEUR }),
      write,
    ),
    deactivate: defineTaskAction(
      ['clinicTreatmentOfferings.deactivate'],
      updateTarget,
      (req, target) => changeOffering(req, target, { active: false }),
      write,
    ),
  },
)

export const clinicTreatmentTools = [readClinicTreatments, manageClinicTreatment]
