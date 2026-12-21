import { requireCurrentPlatformStaff } from '@/access/requireCurrentPlatformStaff'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { guardNotificationAuthorizationSession } from '@/features/clinicNotifications/authorizationBarrier'
import { assertClinicTreatmentTarget } from './authorization'
import { createLocalReq, type PayloadRequest } from 'payload'

import { richTextToPlainText } from '@/features/clinicDashboard/profile/richText'
import { readOfferDetails, writeOfferDetails } from '@/features/clinicTreatments/offerDetails'
import { dispatchClinicTreatmentChangeRevalidation } from '@/hooks/revalidateClinicSurfaces'
import type { Clinictreatment, Treatment } from '@/payload-types'
import type {
  ClinicTreatmentCreateInput,
  ClinicTreatmentMasterDTO,
  ClinicTreatmentOfferingDTO,
  ClinicTreatmentSnapshotDTO,
  ClinicTreatmentUpdateInput,
} from './contracts'

export type ClinicTreatmentServiceErrorKind = 'conflict' | 'invalid-input' | 'not-found' | 'unavailable'

export class ClinicTreatmentServiceError extends Error {
  constructor(
    readonly kind: ClinicTreatmentServiceErrorKind,
    message: string,
  ) {
    super(message)
    this.name = 'ClinicTreatmentServiceError'
  }
}

type RelationId = number | string
type TreatmentAccess = { overrideAccess: boolean }
type ClinicTreatmentUpdateIntent = Pick<
  ClinicTreatmentUpdateInput,
  'offeringId' | 'expectedRevision' | 'offerDetails'
> &
  ({ active: boolean; priceEUR?: number } | { active?: boolean; priceEUR: number })

const dashboardAccess = { overrideAccess: true }

const relationId = (value: unknown): RelationId | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (value && typeof value === 'object' && 'id' in value) return relationId((value as { id?: unknown }).id)
  return null
}

const payloadId = (value: string): RelationId => {
  if (!/^[1-9]\d*$/u.test(value)) return value
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) ? numeric : value
}

const numericClinicId = (clinicId: RelationId): number => {
  const numeric = typeof clinicId === 'number' ? clinicId : Number(clinicId)
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new ClinicTreatmentServiceError('unavailable', 'The assigned clinic identity is invalid.')
  }
  return numeric
}

const duplicateConstraint = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false
  const record = error as { code?: unknown; cause?: { code?: unknown }; message?: unknown }
  return (
    record.code === '23505' ||
    record.cause?.code === '23505' ||
    (typeof record.message === 'string' && /duplicate|unique/iu.test(record.message))
  )
}

const masterDTO = (treatment: Treatment): ClinicTreatmentMasterDTO => ({
  descriptionText: richTextToPlainText(treatment.description),
  id: String(treatment.id),
  name: treatment.name.trim(),
})

const offeringDTO = (
  offering: Clinictreatment,
  clinicId: RelationId,
  treatment: Treatment,
): ClinicTreatmentOfferingDTO => {
  if (
    String(relationId(offering.clinic)) !== String(clinicId) ||
    String(relationId(offering.treatment)) !== String(treatment.id)
  ) {
    throw new ClinicTreatmentServiceError('unavailable', 'Clinic treatment relationships are unavailable.')
  }

  const offerDetails = readOfferDetails(offering.offerDetails)
  return {
    active: offering.active,
    id: String(offering.id),
    ...(offerDetails ? { offerDetails } : {}),
    priceEUR: offering.price,
    revision: offering.updatedAt,
    treatment: masterDTO(treatment),
  }
}

const SNAPSHOT_PAGE_SIZE = 100

const readAllClinicOfferings = async (req: PayloadRequest, clinicId: RelationId): Promise<Clinictreatment[]> => {
  const docs: Clinictreatment[] = []
  let page = 1

  while (true) {
    const result = await req.payload.find({
      collection: 'clinictreatments',
      depth: 0,
      limit: SNAPSHOT_PAGE_SIZE,
      overrideAccess: true,
      page,
      req,
      where: { clinic: { equals: clinicId } },
    })
    docs.push(...result.docs)
    if (!result.hasNextPage) return docs
    if (typeof result.nextPage !== 'number' || result.nextPage <= page) {
      throw new ClinicTreatmentServiceError('unavailable', 'Clinic treatments could not be loaded completely.')
    }
    page = result.nextPage
  }
}

const readAllTreatments = async (req: PayloadRequest): Promise<Treatment[]> => {
  const docs: Treatment[] = []
  let page = 1

  while (true) {
    const result = await req.payload.find({
      collection: 'treatments',
      depth: 0,
      limit: SNAPSHOT_PAGE_SIZE,
      overrideAccess: true,
      page,
      req,
      sort: 'name',
    })
    docs.push(...result.docs)
    if (!result.hasNextPage) return docs
    if (typeof result.nextPage !== 'number' || result.nextPage <= page) {
      throw new ClinicTreatmentServiceError('unavailable', 'The treatment catalogue could not be loaded completely.')
    }
    page = result.nextPage
  }
}

const MAX_TRANSACTION_ATTEMPTS = 3

const isSerializationFailure = (error: unknown): boolean => {
  const visited = new Set<unknown>()
  let current = error

  while (current !== null && typeof current !== 'undefined' && !visited.has(current)) {
    visited.add(current)
    if (typeof current !== 'object' && typeof current !== 'function') return false
    const record = current as Record<string, unknown>
    if (record.code === '40001' || record.sqlState === '40001' || record.sqlstate === '40001') return true
    current = record.cause
  }

  return false
}

const runSerializableTransaction = async <Result>(
  req: PayloadRequest,
  command: () => Promise<Result>,
  options: { allowSerializationRetry: boolean } = { allowSerializationRetry: true },
): Promise<Result> => {
  if (typeof req.transactionID !== 'undefined') {
    throw new ClinicTreatmentServiceError('unavailable', 'Treatment updates cannot join another transaction.')
  }

  const callerContext = req.context
  const attempts = options.allowSerializationRetry ? MAX_TRANSACTION_ATTEMPTS : 1
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let transactionID: null | number | string = null

    try {
      req.context = { ...callerContext }
      transactionID = await req.payload.db.beginTransaction({
        accessMode: 'read write',
        isolationLevel: 'serializable',
      })
      if (transactionID === null) {
        throw new ClinicTreatmentServiceError('unavailable', 'A database transaction could not be started.')
      }

      req.transactionID = transactionID
      const result = await command()
      requireNotificationTransaction(req, transactionID)
      if ((await req.transactionID) !== transactionID)
        throw new ClinicTreatmentServiceError('unavailable', 'Treatment mutation lost its native owner.')
      await guardNotificationAuthorizationSession({ req })
      await req.payload.db.commitTransaction(transactionID)
      return result
    } catch (error: unknown) {
      if (transactionID !== null) await req.payload.db.rollbackTransaction(transactionID)
      if (options.allowSerializationRetry && isSerializationFailure(error)) {
        if (attempt < attempts) continue
        throw new ClinicTreatmentServiceError('conflict', 'The clinic treatment changed.')
      }
      throw error
    } finally {
      req.context = callerContext
      if (transactionID !== null && (await req.transactionID) === transactionID) delete req.transactionID
    }
  }

  throw new ClinicTreatmentServiceError('conflict', 'The clinic treatment changed.')
}

export const readClinicTreatmentSnapshot = async (
  req: PayloadRequest,
  clinicId: RelationId,
): Promise<ClinicTreatmentSnapshotDTO> => {
  await assertClinicTreatmentTarget(req, clinicId)
  const [offerings, catalogue] = await Promise.all([readAllClinicOfferings(req, clinicId), readAllTreatments(req)])
  await assertClinicTreatmentTarget(req, clinicId)
  const treatmentsById = new Map(catalogue.map((treatment) => [String(treatment.id), treatment]))

  return {
    catalogue: catalogue.map(masterDTO),
    offerings: offerings.map((offering) => {
      const treatment = treatmentsById.get(String(relationId(offering.treatment)))
      if (!treatment) {
        throw new ClinicTreatmentServiceError('unavailable', 'Clinic treatment relationships are unavailable.')
      }
      return offeringDTO(offering, clinicId, treatment)
    }),
  }
}

async function assertTreatmentWriteTarget(req: PayloadRequest, clinicId: RelationId, access: TreatmentAccess) {
  await assertClinicTreatmentTarget(req, clinicId)
  if (!access.overrideAccess) {
    const currentPrincipal = await createLocalReq({ user: req.user ?? undefined }, req.payload)
    await requireCurrentPlatformStaff(currentPrincipal, { propagateDatabaseFailure: true })
  }
}

export const createClinicTreatment = async (
  req: PayloadRequest,
  clinicId: RelationId,
  input: ClinicTreatmentCreateInput,
  access: TreatmentAccess = dashboardAccess,
): Promise<ClinicTreatmentOfferingDTO> => {
  try {
    const create = async () => {
      await assertTreatmentWriteTarget(req, clinicId, access)
      const treatment = await req.payload.findByID({
        collection: 'treatments',
        depth: 0,
        id: payloadId(input.treatmentId),
        overrideAccess: access.overrideAccess,
        req,
      })
      if (!treatment.name.trim())
        throw new ClinicTreatmentServiceError('invalid-input', 'The selected treatment is unavailable.')
      const offering = await req.payload.create({
        collection: 'clinictreatments',
        context: { disableRevalidate: true },
        data: {
          active: false,
          clinic: numericClinicId(clinicId),
          ...(input.offerDetails ? { offerDetails: writeOfferDetails(input.offerDetails) } : {}),
          price: input.priceEUR,
          treatment: treatment.id,
        },
        depth: 0,
        overrideAccess: access.overrideAccess,
        req,
      })
      await assertTreatmentWriteTarget(req, clinicId, access)
      return { offering, treatment }
    }
    const result = await runSerializableTransaction(req, create, { allowSerializationRetry: false })
    await dispatchClinicTreatmentChangeRevalidation({ doc: result.offering, req })
    return offeringDTO(result.offering, clinicId, result.treatment)
  } catch (error: unknown) {
    if (error instanceof ClinicTreatmentServiceError) throw error
    if (duplicateConstraint(error))
      throw new ClinicTreatmentServiceError('conflict', 'The clinic already offers this treatment.')
    if (error && typeof error === 'object' && 'status' in error && error.status === 404)
      throw new ClinicTreatmentServiceError('invalid-input', 'The selected treatment is unavailable.')
    throw error
  }
}

export const updateClinicTreatment = async (
  req: PayloadRequest,
  clinicId: RelationId,
  input: ClinicTreatmentUpdateIntent,
  access: TreatmentAccess = dashboardAccess,
): Promise<ClinicTreatmentOfferingDTO> => {
  const update = async () => {
    await assertTreatmentWriteTarget(req, clinicId, access)
    const existing = await req.payload.find({
      collection: 'clinictreatments',
      depth: 0,
      limit: 1,
      overrideAccess: access.overrideAccess,
      pagination: false,
      req,
      where: {
        and: [{ id: { equals: payloadId(input.offeringId) } }, { clinic: { equals: clinicId } }],
      },
    })
    const current = existing.docs[0]
    if (!current) throw new ClinicTreatmentServiceError('not-found', 'The clinic treatment does not exist.')
    if (current.updatedAt !== input.expectedRevision) {
      throw new ClinicTreatmentServiceError('conflict', 'The clinic treatment changed.')
    }
    const treatmentId = relationId(current.treatment)
    if (treatmentId === null) {
      throw new ClinicTreatmentServiceError('unavailable', 'Clinic treatment relationships are unavailable.')
    }
    const treatment = await req.payload.findByID({
      collection: 'treatments',
      depth: 0,
      id: treatmentId,
      overrideAccess: access.overrideAccess,
      req,
    })

    const options = {
      collection: 'clinictreatments' as const,
      context: { disableRevalidate: true },
      data: {
        ...(input.active === undefined ? {} : { active: input.active }),
        ...(input.offerDetails ? { offerDetails: writeOfferDetails(input.offerDetails) } : {}),
        ...(input.priceEUR === undefined ? {} : { price: input.priceEUR }),
      },
      depth: 0,
      overrideAccess: access.overrideAccess,
      req,
    }

    if (!access.overrideAccess) {
      const updated = await req.payload.update({ ...options, id: current.id })
      await assertTreatmentWriteTarget(req, clinicId, access)
      return { current, treatment, updated }
    }

    const result = await req.payload.update({
      ...options,
      where: {
        and: [
          { id: { equals: current.id } },
          { clinic: { equals: clinicId } },
          { updatedAt: { equals: input.expectedRevision } },
        ],
      },
    })
    const updated = result.docs[0]
    if (!updated || result.docs.length !== 1) {
      throw new ClinicTreatmentServiceError('conflict', 'The clinic treatment changed.')
    }

    await assertTreatmentWriteTarget(req, clinicId, access)
    return { current, treatment, updated }
  }
  const result = await runSerializableTransaction(req, update)

  await dispatchClinicTreatmentChangeRevalidation({
    doc: result.updated,
    previousDoc: result.current,
    req,
  })

  return offeringDTO(result.updated, clinicId, result.treatment)
}
