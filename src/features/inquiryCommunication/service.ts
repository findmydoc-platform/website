import { resolveTransactionalEmailEnvironment } from '@/features/transactionalEmail/environment'
import { createClient } from '@/auth/utilities/supaBaseServer'
import { PREPARATION_LIFETIME, withPreparationStorage } from '@/features/inquiryPreparations/context'
import { preparationInputSchema } from '@/features/inquiryPreparations/contracts'
import { readClinicPairs } from '@/features/clinicPairs/eligibility'
import {
  lockNotificationAuthorization,
  notificationClinicAuthorizationKey,
} from '@/features/clinicNotifications/authorizationBarrier'
import {
  PREPARATION_PAGE_SIZE,
  type InquirySelectionField,
  type PreparationReceipt,
} from '@/features/inquiryPreparations/responses'
import { readClinicTargetAccess } from '@/auth/utilities/clinicPrincipalAccess'
import { isClinicParticipationApproved } from '@/auth/utilities/clinicParticipation'
import { isClinicPersonalIdentityReady } from '@/auth/utilities/clinicStaffAssignment'
import { readInquiryClinicAccess } from '@/features/inquiryAggregate/clinicAccess'
import { createHash, randomUUID } from 'node:crypto'
import { getTaxonomyDisplayName } from '@/features/listingComparison/taxonomy'
import type { PayloadRequest, Where } from 'payload'

import type {
  AttachmentDraftCreateInput,
  AttachmentDraftDTO,
  AttachmentDraftMutationInput,
  AttachmentFinalizeDTO,
  ClinicInquiryQueueInput,
  ExternalMessageInput,
  GuestInquiryCreateInput,
  InquiryDetailDTO,
  InquiryDetailInput,
  InquiryDetailResultDTO,
  InquiryContactRevealDTO,
  InquiryListItemDTO,
  LegacyInquiryStatus,
  LegacyPatientClinicInquiryDTO,
  InquiryMutationResultDTO,
  InquiryQueueDTO,
  InquiryReadPositionInput,
  InquiryStateInput,
  InternalNoteInput,
  PatientInquiryClinicDTO,
  PatientInquiryDetailDTO,
  PatientInquiryListItemDTO,
  PatientInquiryQueueDTO,
  PatientInquiryQueueInput,
  VerifiedInquiryCreateInput,
} from './contracts'
import {
  attachmentDraftCreateInputSchema,
  attachmentDraftMutationInputSchema,
  clinicInquiryQueueInputSchema,
  externalMessageInputSchema,
  guestInquiryCreateInputSchema,
  INQUIRY_ATTACHMENT_MAX_BYTES,
  INQUIRY_ATTACHMENT_MIME_TYPES,
  inquiryReadPositionInputSchema,
  inquiryDetailInputSchema,
  inquiryStateInputSchema,
  isAllowedClinicHandlingStatusTransition,
  internalNoteInputSchema,
  patientInquiryQueueInputSchema,
  verifiedInquiryCreateInputSchema,
} from './contracts'
import {
  clinicTimelineEvents,
  loadInquiryQueueEvidence,
  patientTimelineEvents,
  QUEUE_BATCH_SIZE,
  readClinicQueueActivities,
  readPatientQueueActivities,
  readPatientQueueClinics,
  readQueueBatches,
  readQueueRows,
  readQueueTrashByInquiry,
} from './queue'
import { legacyInquiryConsentText, readInquiryConsentEvidence } from './consent'
import {
  createS3InquiryAttachmentStorage,
  INQUIRY_ATTACHMENT_UPLOAD_LIFETIME_MS,
  type InquiryAttachmentMimeType,
  type InquiryAttachmentStorageGateway,
} from './storage'
import { acquireInquiryCommandLock } from '@/features/inquiryAggregate/commandLock'
import { readInquiryModerationState, type InquiryModerationState } from '@/features/inquiryModeration/service'
import {
  hasInquiryPackageHardDeleteBarrier,
  inquiryPackageTombstoneKey,
  isInquiryContentHardDeleted,
  readInquiryHardDeleteTombstones,
} from '@/features/inquiryAggregate/tombstones'
import {
  resolveActiveInquiryRetentionPolicy,
  resolveInquiryRetentionPolicyVersion,
} from '@/features/inquiryRetention/service'
import { communicationReviewDueAt } from '@/features/inquiryRetention/policy'
import { selectTransactionalEmailCommandAcceptance } from '@/features/transactionalEmail/payloadIntegration'
import { TransactionalEmailError } from '@/features/transactionalEmail'
import {
  captureClinicNotificationOccurrence,
  prepareClinicNotificationCapture,
} from '@/features/clinicNotifications/capture'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { recordNotificationDiagnostic } from '@/features/clinicNotifications/diagnostics'
import { ClinicNotificationCaptureConflict } from '@/features/clinicNotifications/errors'

export type InquiryCommunicationServiceErrorKind =
  | 'access-denied'
  | 'conflict'
  | 'invalid-input'
  | 'invalid-state'
  | 'not-found'
  | 'payload-too-large'
  | 'rate-limited'
  | 'reauthentication-required'
  | 'service-timeout'
  | 'unavailable'
  | 'unsupported-media-type'
  | 'unauthorized'

export class InquiryCommunicationServiceError extends Error {
  constructor(
    readonly kind: InquiryCommunicationServiceErrorKind,
    message: string,
    readonly current?: PatientInquiryDetailDTO,
    readonly field?: InquirySelectionField,
  ) {
    super(message)
    this.name = 'InquiryCommunicationServiceError'
  }
}

type RelationId = number | string
type StoredRecord = Record<string, unknown> & { id: RelationId; createdAt?: string; updatedAt?: string }

type InquiryActor =
  | { displayName: string; id: RelationId; key: string; kind: 'patient' }
  | {
      clinicDisplayName: string
      clinicId: RelationId
      displayName: string
      id: RelationId
      key: string
      kind: 'clinic'
    }

const relationId = (value: unknown): RelationId | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (value && typeof value === 'object' && 'id' in value) return relationId((value as { id?: unknown }).id)
  return null
}

const payloadId = (value: string | number): RelationId => {
  if (typeof value === 'number') return value
  if (!/^[1-9]\d*$/u.test(value)) return value
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) ? numeric : value
}

const asRecord = (value: unknown): StoredRecord => value as StoredRecord

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const numberValue = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const actorKey = (req: PayloadRequest): string => {
  const user = req.user
  if (!user) {
    throw new InquiryCommunicationServiceError('unauthorized', 'An authenticated inquiry participant is required.')
  }
  if (user.collection !== 'patients' && user.collection !== 'clinicStaff') {
    throw new InquiryCommunicationServiceError('access-denied', 'An inquiry participant is required.')
  }
  return `${user.collection}:${String(user.id)}`
}

const patientId = (req: PayloadRequest): RelationId => {
  if (!req.user) {
    throw new InquiryCommunicationServiceError('unauthorized', 'A patient session is required.')
  }
  if (req.user.collection !== 'patients') {
    throw new InquiryCommunicationServiceError('access-denied', 'A patient session is required.')
  }
  return req.user.id
}

const requestHash = (input: unknown): string => createHash('sha256').update(JSON.stringify(input)).digest('hex')

const verifiedInquiryRequestHash = (input: VerifiedInquiryCreateInput) => {
  const { journeyLocale: _locale, consentEvidence: _evidence, ...request } = input
  return requestHash(request)
}

const messageRequestHash = (input: ExternalMessageInput): string =>
  requestHash({
    attachmentDraftId: input.attachmentDraftId ?? null,
    inquiryId: input.inquiryId,
    text: input.text ?? null,
  })

const noteRequestHash = (input: InternalNoteInput): string =>
  requestHash({ inquiryId: input.inquiryId, text: input.text })

const duplicateConstraint = (error: unknown): boolean => {
  const pending: unknown[] = [error]
  const visited = new Set<unknown>()
  while (pending.length > 0) {
    const current = pending.pop()
    if (!current || typeof current !== 'object' || visited.has(current)) continue
    visited.add(current)
    const record = current as Record<string, unknown>
    if (record.code === '23505') return true
    if (typeof record.message === 'string' && /duplicate|unique/iu.test(record.message)) return true
    for (const nested of [record.cause, record.data, record.errors]) {
      if (Array.isArray(nested)) pending.push(...nested)
      else if (nested) pending.push(nested)
    }
  }
  return false
}

const isSerializationFailure = (error: unknown): boolean => {
  if (error instanceof ClinicNotificationCaptureConflict) return true
  const visited = new Set<unknown>()
  let current = error
  while (current !== null && typeof current !== 'undefined' && !visited.has(current)) {
    visited.add(current)
    if (typeof current !== 'object' && typeof current !== 'function') return false
    if (current instanceof TransactionalEmailError && current.code === 'transaction-conflict') return true
    const record = current as Record<string, unknown>
    if ([record.code, record.sqlState, record.sqlstate].some((code) => code === '40001' || code === '40P01'))
      return true
    current = record.cause
  }
  return false
}

const runCommandTransaction = async <Result>(
  req: PayloadRequest,
  command: () => Promise<Result>,
  attemptCount = 1,
  isolationLevel: 'read committed' | 'serializable' = 'serializable',
): Promise<Result> => {
  if (typeof req.transactionID !== 'undefined') {
    throw new InquiryCommunicationServiceError('unavailable', 'Inquiry commands cannot join another transaction.')
  }

  let transactionID: null | number | string = null
  let commitAttempted = false
  const started = performance.now()
  const previousCommandContext = req.context?.inquiryCommunicationCommand
  const previousCaptureContext = req.context?.clinicNotificationCaptureAttempt
  try {
    req.context = { ...(req.context ?? {}), inquiryCommunicationCommand: true }
    transactionID = await req.payload.db.beginTransaction({ accessMode: 'read write', isolationLevel })
    if (transactionID === null) {
      throw new InquiryCommunicationServiceError('unavailable', 'An inquiry transaction could not be started.')
    }
    req.transactionID = transactionID
    requireNotificationTransaction(req, transactionID)
    const result = await command()
    requireNotificationTransaction(req, transactionID)
    commitAttempted = true
    await req.payload.db.commitTransaction(transactionID)
    if (req.context?.clinicNotificationCaptureAttempt === true) {
      await recordNotificationDiagnostic(req, {
        operation: 'source_capture',
        result: 'success',
        transactionOutcome: 'committed',
        attemptCount,
        elapsedMs: Math.round(performance.now() - started),
      })
    }
    return result
  } catch (error: unknown) {
    if (transactionID !== null) {
      try {
        await req.payload.db.rollbackTransaction(transactionID)
      } catch (rollbackError: unknown) {
        if (req.context?.clinicNotificationCaptureAttempt === true) {
          await recordNotificationDiagnostic(req, {
            operation: 'source_capture',
            result: 'failure',
            attemptCount,
            transactionOutcome: 'unknown',
            errorCode: 'SERVICE_UNAVAILABLE',
            elapsedMs: Math.round(performance.now() - started),
          })
          throw new InquiryCommunicationServiceError('unavailable', 'The inquiry outcome could not be confirmed.')
        }
        throw new AggregateError([error, rollbackError], 'Inquiry command and rollback both failed.')
      }
    }
    if (req.context?.clinicNotificationCaptureAttempt === true) {
      await recordNotificationDiagnostic(req, {
        operation: 'source_capture',
        result: 'failure',
        attemptCount,
        transactionOutcome: !commitAttempted || isSerializationFailure(error) ? 'not_committed' : 'unknown',
        errorCode: 'SERVICE_UNAVAILABLE',
        elapsedMs: Math.round(performance.now() - started),
      })
    }
    if (isSerializationFailure(error)) {
      throw new InquiryCommunicationServiceError('conflict', 'The inquiry changed concurrently.')
    }
    throw error
  } finally {
    if (typeof previousCaptureContext === 'undefined') delete req.context?.clinicNotificationCaptureAttempt
    else req.context = { ...req.context, clinicNotificationCaptureAttempt: previousCaptureContext }
    if (transactionID !== null && req.transactionID === transactionID) delete req.transactionID
    if (typeof previousCommandContext === 'undefined') {
      delete req.context?.inquiryCommunicationCommand
    } else {
      req.context = { ...(req.context ?? {}), inquiryCommunicationCommand: previousCommandContext }
    }
  }
}

const findOne = async (
  req: PayloadRequest,
  collection: string,
  where: Record<string, unknown>,
  localization?: { locale: 'all'; fallbackLocale: false },
): Promise<StoredRecord | null> => {
  const result = await req.payload.find({
    collection: collection as never,
    depth: 0,
    limit: 1,
    overrideAccess: true,
    pagination: false,
    req: localization ? { ...req, query: { ...req.query } } : req,
    where,
    ...localization,
  } as never)
  return result.docs[0] ? asRecord(result.docs[0]) : null
}

const inquiryRetentionStateFromEvidence = (
  inquiry: StoredRecord,
  hardDeleteBarrier: boolean,
  anonymizationProof: boolean,
): 'available' | 'anonymized' | 'hard-deleted' => {
  if (hardDeleteBarrier) return 'hard-deleted'
  if (anonymizationProof) return 'anonymized'
  const stored = text(inquiry.retentionState)
  return stored === 'anonymized' || stored === 'hard-deleted' ? stored : 'available'
}

const effectiveInquiryRetentionState = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
): Promise<'available' | 'anonymized' | 'hard-deleted'> => {
  if (await hasInquiryPackageHardDeleteBarrier(req, inquiry.id))
    return inquiryRetentionStateFromEvidence(inquiry, true, false)
  const anonymizationProof = await findOne(req, 'inquiryDeletionProofs', {
    tombstoneKey: { equals: inquiryPackageTombstoneKey(inquiry.id, 'anonymized') },
  })
  return inquiryRetentionStateFromEvidence(inquiry, false, Boolean(anonymizationProof))
}

const findMany = async (
  req: PayloadRequest,
  collection: string,
  where: Record<string, unknown>,
  options?: { limit?: number; sort?: string | string[] },
): Promise<StoredRecord[]> => {
  const docs: StoredRecord[] = []
  let page = 1
  while (docs.length < (options?.limit ?? Number.POSITIVE_INFINITY)) {
    const remaining = (options?.limit ?? Number.POSITIVE_INFINITY) - docs.length
    const result = await req.payload.find({
      collection: collection as never,
      depth: 0,
      limit: Math.min(100, remaining),
      overrideAccess: true,
      page,
      pagination: true,
      req,
      sort: options?.sort ?? ['createdAt', 'id'],
      where,
    } as never)
    docs.push(...result.docs.map(asRecord))
    if (!result.hasNextPage) break
    page += 1
  }
  return docs
}

const updateInquiry = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  data: Record<string, unknown>,
): Promise<StoredRecord> =>
  asRecord(
    await req.payload.update({
      collection: 'patientClinicInquiries',
      context: { inquiryCommunicationCommand: true },
      data,
      depth: 0,
      id: inquiry.id,
      overrideAccess: true,
      req,
    } as never),
  )

const createAuditEvent = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor | { id: string; kind: 'system' },
  eventType: string,
  sequence: number,
  options?: { fromValue?: string; reason?: string; targetId?: string; targetType?: string; toValue?: string },
): Promise<StoredRecord> =>
  asRecord(
    await req.payload.create({
      collection: 'inquiryAuditEvents' as never,
      data: {
        actorId: String(actor.id),
        actorKind: actor.kind,
        clinic: relationId(inquiry.clinic),
        clinicNotificationSequence: numberValue(inquiry.clinicNotificationSequence, 1),
        eventType,
        sequence,
        ...(options?.fromValue ? { fromValue: options.fromValue } : {}),
        inquiry: inquiry.id,
        ...(options?.reason ? { reason: options.reason } : {}),
        ...(options?.targetId ? { targetId: options.targetId } : {}),
        ...(options?.targetType ? { targetType: options.targetType } : {}),
        ...(options?.toValue ? { toValue: options.toValue } : {}),
      },
      depth: 0,
      overrideAccess: true,
      req,
    } as never),
  )

const activityId = (kind: 'event' | 'message' | 'note', id: RelationId): string => `${kind}:${String(id)}`

const readPosition = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
): Promise<StoredRecord | null> =>
  findOne(req, 'inquiryReadPositions', {
    and: [{ inquiry: { equals: inquiry.id } }, { readerKey: { equals: actor.key } }],
  })

const writeReadPosition = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
  values: { forcedUnread: boolean; lastReadActivityId?: string | null; lastReadSequence: number },
): Promise<StoredRecord> => {
  const existing = await readPosition(req, inquiry, actor)
  const data = {
    clinic: relationId(inquiry.clinic),
    forcedUnread: values.forcedUnread,
    forcedUnreadEpoch: actor.kind === 'clinic' ? numberValue(inquiry.clinicUnreadEpoch) : 0,
    inquiry: inquiry.id,
    lastReadActivityId: values.lastReadActivityId ?? null,
    lastReadSequence: values.lastReadSequence,
    readerClinicStaff: actor.kind === 'clinic' ? actor.id : null,
    readerKey: actor.key,
    readerKind: actor.kind,
    readerPatient: actor.kind === 'patient' ? actor.id : null,
  }
  if (existing === null) {
    return asRecord(
      await req.payload.create({
        collection: 'inquiryReadPositions' as never,
        data,
        depth: 0,
        overrideAccess: true,
        req,
      } as never),
    )
  }
  return asRecord(
    await req.payload.update({
      collection: 'inquiryReadPositions' as never,
      data,
      depth: 0,
      id: existing.id,
      overrideAccess: true,
      req,
    } as never),
  )
}

const resolveCurrentActor = async (req: PayloadRequest, targetClinicId?: string): Promise<InquiryActor> => {
  if (!req.user) throw new InquiryCommunicationServiceError('unauthorized', 'Authentication is required.')

  if (req.user.collection === 'patients') {
    const patient = await findOne(req, 'patients', { id: { equals: req.user.id } })
    if (!patient) throw new InquiryCommunicationServiceError('unauthorized', 'The patient session is unavailable.')
    const displayName = [text(patient.firstName), text(patient.lastName)].filter(Boolean).join(' ')
    return { displayName, id: patient.id, key: `patients:${String(patient.id)}`, kind: 'patient' }
  }

  if (req.user.collection === 'clinicStaff') {
    const access = await readInquiryClinicAccess(req, targetClinicId)
    if (!access)
      throw new InquiryCommunicationServiceError('access-denied', 'The clinic principal is not access-ready.')
    const { clinic, staff } = access
    const clinicId = clinic.id
    const displayName = [text(staff.firstName), text(staff.lastName)].filter(Boolean).join(' ') || text(staff.email)
    return {
      clinicDisplayName: text(clinic.name),
      clinicId,
      displayName,
      id: staff.id,
      key: `clinicStaff:${String(staff.id)}`,
      kind: 'clinic',
    }
  }

  throw new InquiryCommunicationServiceError('access-denied', 'The principal cannot access inquiry communication.')
}

const readAuthorizedInquiry = async (
  req: PayloadRequest,
  inquiryId: string,
  actor: InquiryActor,
): Promise<StoredRecord> => {
  const scope =
    actor.kind === 'patient'
      ? { and: [{ patient: { equals: actor.id } }, { retentionState: { equals: 'available' } }] }
      : { clinic: { equals: actor.clinicId } }
  const inquiry = await findOne(req, 'patientClinicInquiries', {
    and: [{ id: { equals: payloadId(inquiryId) } }, scope],
  })
  if (!inquiry) throw new InquiryCommunicationServiceError('not-found', 'The inquiry does not exist.')
  if (actor.kind === 'patient' && (await effectiveInquiryRetentionState(req, inquiry)) !== 'available') {
    throw new InquiryCommunicationServiceError('not-found', 'The inquiry does not exist.')
  }
  return inquiry
}

type InquirySelection = { doctorId?: RelationId; treatmentId?: RelationId }
type ActivePairs = Awaited<ReturnType<typeof readClinicPairs>>['active']

const invalidSelection = (pairs: ActivePairs, input: InquirySelection): InquirySelectionField | undefined => {
  const doctorId = input.doctorId && payloadId(input.doctorId)
  const treatmentId = input.treatmentId && payloadId(input.treatmentId)
  if (doctorId && !pairs.some((pair) => pair.doctorId === doctorId)) return 'doctor'
  if (treatmentId && !pairs.some((pair) => pair.treatmentId === treatmentId)) return 'treatment'
  if (!doctorId && !treatmentId) return 'pair'
  if (doctorId && treatmentId && !pairs.some((pair) => pair.doctorId === doctorId && pair.treatmentId === treatmentId))
    return 'pair'
}

const validateInquiryTarget = async (
  req: PayloadRequest,
  input: InquirySelection & { clinicId: RelationId },
): Promise<void> => {
  const clinicId = payloadId(input.clinicId)
  if (typeof clinicId !== 'number')
    throw new InquiryCommunicationServiceError('not-found', 'The clinic does not exist.')
  await lockNotificationAuthorization(req, [notificationClinicAuthorizationKey(clinicId)])
  const clinic = await findOne(req, 'clinics', {
    and: [{ id: { equals: clinicId } }, { status: { equals: 'approved' } }],
  })
  if (!clinic) throw new InquiryCommunicationServiceError('not-found', 'The clinic does not exist.')

  const { active } = await readClinicPairs({ payload: req.payload, req, clinicIds: [clinicId] })
  const field = invalidSelection(active, input)
  if (field) {
    throw new InquiryCommunicationServiceError(
      'invalid-input',
      'The selected doctor or treatment is unavailable for this inquiry.',
      undefined,
      field,
    )
  }
}

const findCreationReplay = async (
  req: PayloadRequest,
  ownerId: RelationId,
  input: VerifiedInquiryCreateInput,
): Promise<StoredRecord | null> => {
  const inquiry = await findOne(req, 'patientClinicInquiries', {
    and: [{ patient: { equals: ownerId } }, { creationIdempotencyKey: { equals: input.idempotencyKey } }],
  })
  if (!inquiry) return null
  if (text(inquiry.creationRequestHash) !== verifiedInquiryRequestHash(input)) {
    throw new InquiryCommunicationServiceError('conflict', 'The idempotency key was already used for other input.')
  }
  return inquiry
}

const readConversation = async (req: PayloadRequest, inquiryId: RelationId): Promise<StoredRecord | null> =>
  findOne(req, 'inquiryConversations', { inquiry: { equals: inquiryId } })

const readPatient = async (req: PayloadRequest, id: RelationId): Promise<StoredRecord> => {
  const patient = await findOne(req, 'patients', { id: { equals: id } })
  if (!patient) throw new InquiryCommunicationServiceError('not-found', 'The inquiry does not exist.')
  return patient
}

const buildInterest = async (req: PayloadRequest, inquiry: StoredRecord, audience: 'patient' | 'clinic') => {
  const treatmentId = relationId(inquiry.treatment)
  const doctorId = relationId(inquiry.doctor)
  const [treatment, doctor] = await Promise.all([
    treatmentId === null
      ? null
      : findOne(
          req,
          'treatments',
          { id: { equals: treatmentId } },
          audience === 'patient' ? { locale: 'all', fallbackLocale: false } : undefined,
        ),
    doctorId === null ? null : findOne(req, 'doctors', { id: { equals: doctorId } }),
  ])
  return projectInterest(inquiry, audience, treatment, doctor)
}

const projectInterest = (
  inquiry: StoredRecord,
  audience: 'patient' | 'clinic',
  treatment?: StoredRecord | null,
  doctor?: StoredRecord | null,
) => {
  const treatmentId = relationId(inquiry.treatment)
  const doctorId = relationId(inquiry.doctor)
  const doctorName = doctor
    ? text(doctor.fullName) || [text(doctor.firstName), text(doctor.lastName)].filter(Boolean).join(' ')
    : ''
  const treatmentName = text(treatment?.name)
  const label = treatmentName || (doctorName ? `Consultation with ${doctorName}` : 'General clinic inquiry')
  let interestNotice: NonNullable<InquiryDetailDTO['patientPresentation']>['interest']
  if (treatmentName) {
    if (audience === 'patient' && treatment) {
      const taxonomy = { name: treatmentName, displayName: treatment.displayName }
      interestNotice = {
        kind: 'treatment',
        labels: { de: getTaxonomyDisplayName(taxonomy, 'de'), en: getTaxonomyDisplayName(taxonomy, 'en') },
      }
    }
  } else {
    interestNotice = doctorName ? { kind: 'consultation', doctorName } : { kind: 'general' }
  }

  return {
    interestNotice,
    ...(doctorId === null ? {} : { doctorId: String(doctorId) }),
    label,
    ...(text(inquiry.preferredContactWindow) ? { preferredContactWindow: text(inquiry.preferredContactWindow) } : {}),
    ...(treatmentId === null ? {} : { treatmentId: String(treatmentId) }),
    ...(text(inquiry.treatmentTimeline) ? { treatmentTimeline: text(inquiry.treatmentTimeline) } : {}),
  }
}

const findClinicDescriptor = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
): Promise<InquiryDetailDTO['clinic'] | null> => {
  const clinicId = relationId(inquiry.clinic)
  if (clinicId === null) return null
  const clinic = await findOne(req, 'clinics', { id: { equals: clinicId } })
  const displayName = text(clinic?.name).trim()
  if (!clinic || !displayName) return null
  let messagingAvailable = false
  if (
    isClinicParticipationApproved({
      deletedAt: clinic.deletedAt,
      participationStatus: clinic.participationStatus,
      status: clinic.status,
    })
  ) {
    const scopes: Where[] = [{ and: [{ assignmentScope: { equals: 'local' } }, { clinic: { equals: clinicId } }] }]
    const groupId = relationId(clinic.group)
    if (groupId !== null)
      scopes.push({ and: [{ assignmentScope: { equals: 'group' } }, { group: { equals: groupId } }] })
    const authorityReq = { ...req, user: null, headers: new Headers() }
    for (let page = 1; ; page++) {
      const candidates = await req.payload.find({
        collection: 'clinicStaff',
        depth: 0,
        limit: 25,
        page,
        sort: 'id',
        overrideAccess: true,
        req: authorityReq,
        where: {
          and: [{ or: scopes }, { status: { equals: 'approved' } }, { 'authSync.status': { equals: 'synced' } }],
        },
      })
      for (const staff of candidates.docs) {
        if (
          isClinicPersonalIdentityReady(staff) &&
          (await readClinicTargetAccess(req.payload, staff.id, clinicId, authorityReq))
        ) {
          messagingAvailable = true
          break
        }
      }
      if (messagingAvailable || !candidates.hasNextPage) break
    }
  }
  return {
    displayName,
    id: String(clinic.id),
    messagingAvailable,
  }
}

const buildClinicDescriptor = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
): Promise<InquiryDetailDTO['clinic']> => {
  const clinic = await findClinicDescriptor(req, inquiry)
  if (!clinic) throw new InquiryCommunicationServiceError('invalid-state', 'The clinic is unavailable.')
  return clinic
}

class UnprojectablePatientInquiryError extends InquiryCommunicationServiceError {}

const legacyStatus = (inquiry: StoredRecord): LegacyInquiryStatus => {
  if (!isOperationalInquiry(inquiry)) {
    const storedStatus = text(inquiry.status)
    return ['submitted', 'in_review', 'contacted', 'closed', 'spam'].includes(storedStatus)
      ? (storedStatus as LegacyInquiryStatus)
      : 'submitted'
  }
  if (text(inquiry.handlingStatus) === 'spam') return 'spam'
  if (text(inquiry.lifecycle) === 'closed') return 'closed'
  const handlingStatus = text(inquiry.handlingStatus)
  return handlingStatus === 'in_review' || handlingStatus === 'contacted' ? handlingStatus : 'submitted'
}

const legacyEnumValue = <Value extends string>(value: unknown, allowed: readonly Value[]): Value | null => {
  const candidate = text(value)
  return allowed.includes(candidate as Value) ? (candidate as Value) : null
}

const maskEmail = (email: string): string => {
  const [localPart, domain] = email.split('@')
  if (!domain) return '••••••'
  return `${localPart?.slice(0, 1) || '•'}•••@${domain}`
}

const maskPhone = (phone: string): string => {
  const suffix = phone.replace(/\D/gu, '').slice(-4)
  return suffix ? `••••••${suffix}` : '••••••'
}

const buildLegacyInquiryDTO = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
): Promise<LegacyPatientClinicInquiryDTO> => {
  const treatmentId = relationId(inquiry.treatment)
  const treatment = treatmentId === null ? null : await findOne(req, 'treatments', { id: { equals: treatmentId } })
  const treatmentName = text(treatment?.name)
  const status = legacyStatus(inquiry)
  const contact =
    status === 'spam'
      ? { email: maskEmail(text(inquiry.email)), phoneNumber: maskPhone(text(inquiry.phoneNumber)) }
      : status === 'closed'
        ? { email: '', phoneNumber: '' }
        : { email: text(inquiry.email), phoneNumber: text(inquiry.phoneNumber) }
  return {
    createdAt: text(inquiry.createdAt),
    email: contact.email,
    fullName: text(inquiry.fullName),
    id: String(inquiry.id),
    message: text(inquiry.message),
    phoneNumber: contact.phoneNumber,
    preferredContactWindow: legacyEnumValue(inquiry.preferredContactWindow, [
      'as_soon_as_possible',
      'morning',
      'afternoon',
      'evening',
      'no_preference',
    ] as const),
    status,
    treatment:
      treatmentId === null
        ? null
        : treatmentName
          ? { id: String(treatmentId), name: treatmentName }
          : String(treatmentId),
    treatmentTimeline: legacyEnumValue(inquiry.treatmentTimeline, [
      'as_soon_as_possible',
      'within_two_weeks',
      'within_one_month',
      'flexible',
    ] as const),
    updatedAt: text(inquiry.updatedAt),
  }
}

const attachmentDTO = (attachment: StoredRecord | null) => {
  const mimeType = text(attachment?.verifiedMimeType)
  if (!attachment || !INQUIRY_ATTACHMENT_MIME_TYPES.includes(mimeType as never)) return undefined
  return {
    fileName: text(attachment.fileName),
    id: String(attachment.id),
    mimeType: mimeType as (typeof INQUIRY_ATTACHMENT_MIME_TYPES)[number],
    sizeBytes: numberValue(attachment.verifiedSizeBytes),
  }
}

type TimelineItem = InquiryDetailDTO['timeline'][number]
type PreviewActivity = {
  [Kind in TimelineItem['kind']]: Omit<Extract<TimelineItem, { kind: Kind }>, 'actor'>
}[TimelineItem['kind']]
type OrderedActivity = PreviewActivity & { internalRank: number; internalSequence: number }

const compareActivities = (left: OrderedActivity, right: OrderedActivity) => {
  const bySequence = left.internalSequence - right.internalSequence
  if (bySequence !== 0) return bySequence
  const byRank = left.internalRank - right.internalRank
  if (byRank !== 0) return byRank
  const byTime = left.createdAt.localeCompare(right.createdAt)
  if (byTime !== 0) return byTime
  return `${left.kind}:${left.id}`.localeCompare(`${right.kind}:${right.id}`)
}

const messageActivity = (
  inquiryId: RelationId,
  message: StoredRecord,
  attachment: StoredRecord | null,
  moderation: Pick<InquiryModerationState, 'restrictedMessageIds' | 'restrictedAttachmentIds'> &
    Partial<Pick<InquiryModerationState, 'restrictedMessages' | 'restrictedAttachments'>>,
  hardDeletedTombstones: ReadonlySet<string>,
  packageHardDeleted: boolean,
) => {
  const messageRestricted = moderation.restrictedMessageIds.has(String(message.id))
  const attachmentRestricted = attachment !== null && moderation.restrictedAttachmentIds.has(String(attachment.id))
  const messageHardDeleted =
    packageHardDeleted ||
    isInquiryContentHardDeleted(hardDeletedTombstones, {
      contentState: message.contentState,
      inquiryId,
      targetId: message.id,
      targetType: 'message',
    })
  const attachmentHardDeleted =
    attachment !== null &&
    (packageHardDeleted ||
      isInquiryContentHardDeleted(hardDeletedTombstones, {
        contentState: attachment.contentState,
        inquiryId,
        targetId: attachment.id,
        targetType: 'attachment',
      }))
  const messageModeration = moderation.restrictedMessages?.get(String(message.id))
  const attachmentModeration = attachment ? moderation.restrictedAttachments?.get(String(attachment.id)) : undefined
  const file = !attachmentRestricted && !attachmentHardDeleted ? attachmentDTO(attachment) : undefined
  return {
    ...(file
      ? { attachment: file, attachmentState: 'available' as const }
      : attachmentHardDeleted
        ? { attachmentState: 'hard-deleted' as const }
        : attachmentRestricted
          ? { attachmentState: 'restricted' as const }
          : {}),
    createdAt: text(message.createdAt),
    contentState: messageHardDeleted ? 'hard-deleted' : messageRestricted ? 'restricted' : 'available',
    ...(messageModeration ? { moderation: messageModeration } : {}),
    ...(attachmentModeration ? { attachmentModeration } : {}),
    id: activityId('message', message.id),
    internalRank: 2,
    internalSequence: numberValue(message.sequence),
    kind: 'external-message',
    ...(!messageHardDeleted && !messageRestricted && text(message.text) ? { text: text(message.text) } : {}),
  } satisfies OrderedActivity
}

const noteActivity = (note: StoredRecord, packageHardDeleted: boolean) => {
  const noteHardDeleted = packageHardDeleted || note.contentState === 'hard-deleted'
  return {
    contentState: noteHardDeleted ? 'hard-deleted' : 'available',
    createdAt: text(note.createdAt),
    id: activityId('note', note.id),
    internalRank: 2,
    internalSequence: numberValue(note.sequence),
    kind: 'internal-note',
    ...(!noteHardDeleted && text(note.text) ? { text: text(note.text) } : {}),
  } satisfies OrderedActivity
}

const eventActivity = (event: StoredRecord) => ({
  createdAt: text(event.createdAt),
  event: text(event.eventType) as Extract<TimelineItem, { kind: 'system-event' }>['event'],
  id: activityId('event', event.id),
  internalRank: 1,
  internalSequence: numberValue(event.sequence),
  kind: 'system-event' as const,
})

const readTimeline = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
  moderationState: InquiryModerationState,
): Promise<InquiryDetailDTO['timeline']> => {
  const packageHardDeleted = (await effectiveInquiryRetentionState(req, inquiry)) === 'hard-deleted'
  const [messages, notes, auditEvents, deletionProofs] = await Promise.all([
    findMany(req, 'inquiryMessages', { inquiry: { equals: inquiry.id } }),
    actor.kind === 'clinic'
      ? findMany(req, 'inquiryInternalNotes', { inquiry: { equals: inquiry.id } })
      : Promise.resolve([]),
    packageHardDeleted
      ? Promise.resolve([])
      : findMany(req, 'inquiryAuditEvents', {
          and: [
            { inquiry: { equals: inquiry.id } },
            {
              eventType: {
                in: actor.kind === 'clinic' ? [...clinicTimelineEvents] : [...patientTimelineEvents],
              },
            },
          ],
        }),
    readInquiryHardDeleteTombstones(req, inquiry.id),
  ])
  const hardDeletedTombstones = deletionProofs

  const items: Array<InquiryDetailDTO['timeline'][number] & { internalRank: number; internalSequence: number }> = []
  for (const message of messages) {
    const attachment = message.attachment
      ? await findOne(req, 'inquiryAttachments', { id: { equals: relationId(message.attachment) } })
      : null
    let displayName: string
    if (message.authorKind === 'patient') {
      displayName = actor.kind === 'patient' ? 'You' : text(inquiry.fullName)
    } else if (actor.kind === 'patient') {
      displayName = 'Clinic'
    } else {
      const staff = await findOne(req, 'clinicStaff', { id: { equals: relationId(message.authorClinicStaff) } })
      displayName =
        [text(staff?.firstName), text(staff?.lastName)].filter(Boolean).join(' ') || text(staff?.email) || 'Clinic'
    }

    const activity = messageActivity(
      inquiry.id,
      message,
      attachment,
      moderationState,
      hardDeletedTombstones,
      packageHardDeleted,
    )
    const messageHardDeleted = activity.contentState === 'hard-deleted'
    items.push({
      actor: {
        displayName: messageHardDeleted ? '' : displayName,
        isCurrentActor: !messageHardDeleted && message.actorKey === actor.key,
        kind: message.authorKind === 'patient' ? 'patient' : 'clinic',
      },
      ...activity,
    })
  }

  for (const note of notes) {
    const activity = noteActivity(note, packageHardDeleted)
    const noteHardDeleted = activity.contentState === 'hard-deleted'
    const staff = await findOne(req, 'clinicStaff', { id: { equals: relationId(note.authorClinicStaff) } })
    const displayName =
      [text(staff?.firstName), text(staff?.lastName)].filter(Boolean).join(' ') || text(staff?.email) || 'Clinic'
    items.push({
      actor: {
        displayName: noteHardDeleted ? '' : displayName,
        isCurrentActor: !noteHardDeleted && note.actorKey === actor.key,
        kind: 'clinic',
      },
      ...activity,
    })
  }

  for (const event of auditEvents) {
    const staff =
      event.actorKind === 'clinic'
        ? await findOne(req, 'clinicStaff', { id: { equals: payloadId(text(event.actorId)) } })
        : null
    const displayName = staff
      ? [text(staff.firstName), text(staff.lastName)].filter(Boolean).join(' ') || text(staff.email)
      : 'System'
    items.push({
      actor: {
        displayName,
        isCurrentActor: event.actorKind === 'clinic' && `clinicStaff:${text(event.actorId)}` === actor.key,
        kind: event.actorKind === 'clinic' ? 'clinic' : 'system',
      },
      ...eventActivity(event),
    })
  }

  return items
    .sort(compareActivities)
    .map(({ internalRank: _internalRank, internalSequence: _internalSequence, ...item }) => item)
}

const latestActivity = (
  inquiry: StoredRecord,
  timeline: PreviewActivity[],
): {
  kind: InquiryDetailDTO['latestActivityKind']
  preview: string
  notice?: NonNullable<InquiryDetailDTO['patientPresentation']>['previewNotice']
} => {
  let latest: PreviewActivity | undefined
  for (let index = timeline.length - 1; index >= 0; index -= 1) {
    const candidate = timeline[index]
    if (candidate && (candidate.kind !== 'system-event' || candidate.event !== 'legacy-closed-migrated')) {
      latest = candidate
      break
    }
  }
  if (!latest) return { kind: 'inquiry', preview: text(inquiry.message).slice(0, 160) }
  if (latest.kind === 'external-message') {
    if (latest.contentState === 'hard-deleted')
      return { kind: latest.kind, preview: 'Message deleted', notice: 'message-deleted' }
    if (latest.contentState === 'restricted')
      return { kind: latest.kind, preview: 'Message unavailable', notice: 'message-restricted' }
    if (latest.attachmentState === 'hard-deleted' && !latest.text) {
      return { kind: latest.kind, preview: 'Attachment deleted', notice: 'attachment-deleted' }
    }
    if (latest.attachmentState === 'restricted' && !latest.text) {
      return { kind: latest.kind, preview: 'Attachment unavailable', notice: 'attachment-restricted' }
    }
    return {
      kind: latest.kind,
      preview: (latest.text || latest.attachment?.fileName || 'Attachment').slice(0, 160),
      ...(!latest.text && !latest.attachment?.fileName ? { notice: 'attachment' as const } : {}),
    }
  }
  if (latest.kind === 'internal-note') {
    return {
      kind: latest.kind,
      preview: latest.contentState === 'hard-deleted' ? 'Internal note deleted' : (latest.text ?? '').slice(0, 160),
    }
  }
  const labels = {
    'handling-status-changed': 'Handling status changed',
    closed: 'Inquiry closed',
    reopened: 'Inquiry reopened',
    'marked-spam': 'Marked as spam',
    'spam-removed': 'Spam removed',
    'moderation-restricted': 'Communication restricted',
    'moderation-restored': 'Communication restored',
    'legacy-closed-migrated': 'Legacy closed inquiry migrated',
  } as const
  return { kind: latest.kind, preview: labels[latest.event], notice: latest.event }
}

const operationalInquiryHandlingStatuses = new Set(['submitted', 'in_review', 'contacted', 'spam'])

const nonNegativeIntegerField = (value: unknown): boolean =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const isOperationalInquiry = (inquiry: StoredRecord): boolean =>
  operationalInquiryHandlingStatuses.has(text(inquiry.handlingStatus)) &&
  (inquiry.lifecycle === 'open' || inquiry.lifecycle === 'closed') &&
  nonNegativeIntegerField(inquiry.revision) &&
  nonNegativeIntegerField(inquiry.activitySequence) &&
  nonNegativeIntegerField(inquiry.externalSequence) &&
  nonNegativeIntegerField(inquiry.clinicNotificationSequence) &&
  nonNegativeIntegerField(inquiry.clinicUnreadFloor) &&
  nonNegativeIntegerField(inquiry.clinicUnreadEpoch) &&
  Boolean(text(inquiry.lastActivityAt))

const assertOperationalInquiry = async (req: PayloadRequest, inquiry: StoredRecord): Promise<void> => {
  if (!isOperationalInquiry(inquiry)) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'This legacy inquiry is awaiting the communication cutover.',
    )
  }
  const retentionState = await effectiveInquiryRetentionState(req, inquiry)
  if (req.context?.inquiryContractMutationPolicy === 'exclude-identity-deleted' && retentionState !== 'available') {
    throw new InquiryCommunicationServiceError('not-found', 'The inquiry is unavailable under this API contract.')
  }
  if (retentionState === 'hard-deleted') {
    throw new InquiryCommunicationServiceError('invalid-state', 'This inquiry package has been hard deleted.')
  }
}

const projectedHandlingStatus = (inquiry: StoredRecord): InquiryDetailDTO['handlingStatus'] => {
  if (operationalInquiryHandlingStatuses.has(text(inquiry.handlingStatus))) {
    return text(inquiry.handlingStatus) as InquiryDetailDTO['handlingStatus']
  }
  const legacyStatus = text(inquiry.status)
  return operationalInquiryHandlingStatuses.has(legacyStatus)
    ? (legacyStatus as InquiryDetailDTO['handlingStatus'])
    : 'submitted'
}

const projectedLifecycle = (inquiry: StoredRecord): InquiryDetailDTO['lifecycle'] => {
  if (inquiry.lifecycle === 'open' || inquiry.lifecycle === 'closed') return inquiry.lifecycle
  return inquiry.status === 'closed' || inquiry.status === 'spam' ? 'closed' : 'open'
}

const clinicUnreadProjection = (
  inquiry: StoredRecord,
  position: StoredRecord | null | undefined,
): InquiryDetailDTO['unread'] => {
  if (!isOperationalInquiry(inquiry)) return { count: 0, isUnread: false }
  const clinicNotificationSequence = numberValue(inquiry.clinicNotificationSequence, 1)
  const effectiveReadSequence = Math.max(
    numberValue(position?.lastReadSequence),
    numberValue(inquiry.clinicUnreadFloor),
  )
  const hasActiveForcedUnread =
    Boolean(position?.forcedUnread) &&
    numberValue(position?.forcedUnreadEpoch) >= numberValue(inquiry.clinicUnreadEpoch)
  const isUnread = hasActiveForcedUnread || clinicNotificationSequence > effectiveReadSequence

  return {
    count: Math.max(hasActiveForcedUnread ? 1 : 0, clinicNotificationSequence - effectiveReadSequence),
    isUnread,
    ...(text(position?.lastReadActivityId) ? { lastReadActivityId: text(position?.lastReadActivityId) } : {}),
  }
}

const patientUnreadProjection = (
  inquiry: StoredRecord,
  position: StoredRecord | null | undefined,
): InquiryDetailDTO['unread'] => {
  const externalSequence = numberValue(inquiry.externalSequence)
  const lastReadSequence = numberValue(position?.lastReadSequence)
  return {
    count: Math.max(0, externalSequence - lastReadSequence),
    isUnread: externalSequence > lastReadSequence,
    ...(text(position?.lastReadActivityId) ? { lastReadActivityId: text(position?.lastReadActivityId) } : {}),
  }
}

const patientHandlingStatus = (inquiry: StoredRecord): InquiryDetailDTO['handlingStatus'] => {
  const status = text(inquiry.handlingStatus) || 'submitted'
  return (
    status === 'spam' ? text(inquiry.previousHandlingStatus) || 'submitted' : status
  ) as InquiryDetailDTO['handlingStatus']
}

const patientClinic = (clinic: InquiryDetailDTO['clinic'] | null | undefined): PatientInquiryClinicDTO =>
  clinic ?? { displayName: null, id: null, messagingAvailable: false }

const patientCanReply = (
  inquiry: StoredRecord,
  clinic: PatientInquiryClinicDTO,
  conversationRestricted: boolean,
  identitySuspended: boolean,
): boolean =>
  inquiry.lifecycle === 'open' &&
  inquiry.handlingStatus !== 'spam' &&
  !conversationRestricted &&
  !identitySuspended &&
  clinic.messagingAvailable

const buildPatientDetail = async (req: PayloadRequest, inquiry: StoredRecord): Promise<PatientInquiryDetailDTO> => {
  if ((await effectiveInquiryRetentionState(req, inquiry)) !== 'available') {
    throw new UnprojectablePatientInquiryError('not-found', 'The inquiry does not exist.')
  }
  const ownerId = relationId(inquiry.patient)
  if (ownerId === null) throw new UnprojectablePatientInquiryError('not-found', 'The inquiry does not exist.')
  const conversation = await readConversation(req, inquiry.id)
  if (!conversation) throw new UnprojectablePatientInquiryError('not-found', 'The inquiry does not exist.')
  const patient = await readPatient(req, ownerId)
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'patient' || String(actor.id) !== String(ownerId)) {
    throw new InquiryCommunicationServiceError('not-found', 'The inquiry does not exist.')
  }
  if (!isOperationalInquiry(inquiry)) {
    throw new UnprojectablePatientInquiryError(
      'invalid-state',
      'This legacy inquiry is awaiting the communication cutover.',
    )
  }
  await assertOperationalInquiry(req, inquiry)
  const moderationState = await readInquiryModerationState(req, inquiry.id, actor)
  const [descriptor, { interestNotice, ...interest }, timeline] = await Promise.all([
    findClinicDescriptor(req, inquiry),
    buildInterest(req, inquiry, 'patient'),
    readTimeline(req, inquiry, actor, moderationState),
  ])
  const clinic = patientClinic(descriptor)
  const displayName =
    [text(patient.firstName), text(patient.lastName)].filter(Boolean).join(' ') || text(inquiry.fullName)
  const createdAt = text(inquiry.createdAt)
  const lastActivityAt = text(inquiry.lastExternalActivityAt) || createdAt
  const unread = patientUnreadProjection(inquiry, await readPosition(req, inquiry, actor))
  const latest = latestActivity(inquiry, timeline)
  const canReply = patientCanReply(
    inquiry,
    clinic,
    moderationState.moderation.conversation.state !== 'available',
    moderationState.moderation.identity.state !== 'available',
  )

  return {
    actions: {
      canAddInternalNote: false,
      canChangeHandlingStatus: false,
      canChangeLifecycle: false,
      canMarkRead: unread.isUnread,
      canMarkUnread: false,
      canReply,
      canRevealContact: false,
      canView: true,
    },
    attachmentConstraints: {
      acceptedMimeTypes: INQUIRY_ATTACHMENT_MIME_TYPES,
      maxFileBytes: INQUIRY_ATTACHMENT_MAX_BYTES,
      maxFilesPerMessage: 1,
    },
    binding: {
      canReply,
      conversationId: String(conversation.id),
      kind: 'patient',
      patient: { displayName, id: String(ownerId) },
    },
    clinic,
    contact: {
      email: text(inquiry.email),
      mode: 'full',
      phoneNumber: text(inquiry.phoneNumber),
    },
    createdAt,
    handlingStatus: patientHandlingStatus(inquiry),
    id: String(inquiry.id),
    interest,
    lastActivityAt,
    latestActivityKind: latest.kind,
    lifecycle: (text(inquiry.lifecycle) || 'open') as InquiryDetailDTO['lifecycle'],
    moderation: moderationState.moderation,
    originalRequest: {
      message: text(inquiry.message),
      ...(text(inquiry.preferredContactWindow) ? { preferredContactWindow: text(inquiry.preferredContactWindow) } : {}),
      ...(text(inquiry.treatmentTimeline) ? { treatmentTimeline: text(inquiry.treatmentTimeline) } : {}),
    },
    patientName: displayName,
    patientPresentation: { interest: interestNotice, previewNotice: latest.notice },
    preview: latest.preview,
    revision: numberValue(inquiry.revision),
    timeline,
    unread,
  }
}

const clinicBinding = (
  inquiry: StoredRecord,
  identityDeleted: boolean,
  conversationId: string | undefined,
  canReply: boolean,
): InquiryDetailDTO['binding'] => {
  const ownerId = relationId(inquiry.patient)
  if (identityDeleted && conversationId) return { canReply: false, conversationId, kind: 'deleted-patient' }
  if (ownerId === null || !conversationId) return { canReply: false, kind: 'guest' }
  return {
    canReply,
    conversationId,
    kind: 'patient',
    patient: { displayName: text(inquiry.fullName), id: String(ownerId) },
  }
}

const buildClinicDetail = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: Extract<InquiryActor, { kind: 'clinic' }>,
): Promise<InquiryDetailDTO> => {
  const ownerId = relationId(inquiry.patient)
  const retentionState = await effectiveInquiryRetentionState(req, inquiry)
  const identityDeleted = retentionState === 'anonymized' || retentionState === 'hard-deleted'
  const packageDeleted = retentionState === 'hard-deleted'
  const operational = isOperationalInquiry(inquiry) && !packageDeleted
  const moderationState = await readInquiryModerationState(req, inquiry.id, actor)
  const [clinic, conversation, { interestNotice: _interestNotice, ...interest }, timeline, position] =
    await Promise.all([
      buildClinicDescriptor(req, inquiry),
      ownerId === null && !identityDeleted ? Promise.resolve(null) : readConversation(req, inquiry.id),
      buildInterest(req, inquiry, 'clinic'),
      readTimeline(req, inquiry, actor, moderationState),
      operational ? readPosition(req, inquiry, actor) : Promise.resolve(null),
    ])
  const createdAt = text(inquiry.createdAt)
  const lastActivityAt = text(inquiry.lastActivityAt) || createdAt
  const unread = clinicUnreadProjection(inquiry, position)
  const handlingStatus = projectedHandlingStatus(inquiry)
  const lifecycle = projectedLifecycle(inquiry)
  const canReply =
    operational &&
    ownerId !== null &&
    Boolean(conversation) &&
    lifecycle === 'open' &&
    handlingStatus !== 'spam' &&
    moderationState.moderation.conversation.state === 'available' &&
    moderationState.moderation.identity.state === 'available'
  const binding = clinicBinding(inquiry, identityDeleted, conversation ? String(conversation.id) : undefined, canReply)
  const latest = latestActivity(inquiry, timeline)
  const contact: InquiryDetailDTO['contact'] = identityDeleted
    ? { mode: 'unavailable' }
    : handlingStatus === 'spam'
      ? {
          email: maskEmail(text(inquiry.email)),
          mode: 'masked',
          phoneNumber: maskPhone(text(inquiry.phoneNumber)),
        }
      : lifecycle === 'closed'
        ? { mode: 'collapsed' }
        : { email: text(inquiry.email), mode: 'full', phoneNumber: text(inquiry.phoneNumber) }

  return {
    actions: {
      canAddInternalNote: operational,
      canChangeHandlingStatus: operational,
      canChangeLifecycle: operational && handlingStatus !== 'spam',
      canMarkRead: operational && unread.isUnread,
      canMarkUnread: operational && !unread.isUnread,
      canReply,
      canRevealContact: operational && !identityDeleted && handlingStatus === 'spam',
      canView: true,
    },
    attachmentConstraints: {
      acceptedMimeTypes: INQUIRY_ATTACHMENT_MIME_TYPES,
      maxFileBytes: INQUIRY_ATTACHMENT_MAX_BYTES,
      maxFilesPerMessage: 1,
    },
    binding,
    clinic,
    contact,
    createdAt,
    handlingStatus,
    id: String(inquiry.id),
    interest: packageDeleted ? { label: 'Deleted inquiry' } : interest,
    lastActivityAt,
    latestActivityKind: latest.kind,
    lifecycle,
    moderation: moderationState.moderation,
    originalRequest: packageDeleted
      ? { contentState: 'hard-deleted' }
      : {
          contentState: 'available',
          message: text(inquiry.message),
          ...(text(inquiry.preferredContactWindow)
            ? { preferredContactWindow: text(inquiry.preferredContactWindow) }
            : {}),
          ...(text(inquiry.treatmentTimeline) ? { treatmentTimeline: text(inquiry.treatmentTimeline) } : {}),
        },
    patientName: identityDeleted ? 'Deleted patient' : text(inquiry.fullName),
    preview: latest.preview,
    revision: numberValue(inquiry.revision),
    timeline,
    unread,
  }
}

type QueueCursor = { id: string; lastActivityAt: string }

const encodeQueueCursor = (value: QueueCursor): string => Buffer.from(JSON.stringify(value)).toString('base64url')

const decodeQueueCursor = (value: string | undefined): QueueCursor | null => {
  if (!value) return null
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Partial<QueueCursor>
    return typeof parsed.id === 'string' && typeof parsed.lastActivityAt === 'string'
      ? { id: parsed.id, lastActivityAt: parsed.lastActivityAt }
      : null
  } catch {
    return null
  }
}

const afterQueueCursor = (item: QueueCursor, cursor: QueueCursor | null): boolean => {
  if (!cursor) return true
  if (item.lastActivityAt < cursor.lastActivityAt) return true
  if (item.lastActivityAt > cursor.lastActivityAt) return false
  return item.id.localeCompare(cursor.id, undefined, { numeric: true }) < 0
}

const compareQueueItems = (left: QueueCursor, right: QueueCursor): number => {
  const byActivity = right.lastActivityAt.localeCompare(left.lastActivityAt)
  if (byActivity !== 0) return byActivity
  return right.id.localeCompare(left.id, undefined, { numeric: true })
}

const queueChangeCursor = (
  items: readonly Pick<PatientInquiryListItemDTO, 'id' | 'revision' | 'lastActivityAt' | 'unread' | 'clinic'>[],
  trashedMessages: ReadonlyMap<string, number[]>,
): string =>
  requestHash(
    items.map((item) => [
      item.id,
      item.revision,
      item.lastActivityAt,
      item.unread,
      item.clinic,
      ...(trashedMessages.get(item.id) ?? []),
    ]),
  )

const queueRelationIds = (inquiries: readonly StoredRecord[], key: 'clinic' | 'doctor' | 'treatment') => [
  ...new Set(inquiries.map((inquiry) => relationId(inquiry[key])).filter((id): id is RelationId => id !== null)),
]

const loadQueueInterest = async (
  req: PayloadRequest,
  inquiries: readonly StoredRecord[],
  audience: 'clinic' | 'patient',
) => {
  const [doctors, treatments] = await Promise.all([
    readQueueBatches(queueRelationIds(inquiries, 'doctor'), (ids) =>
      readQueueRows(req, 'doctors', { id: { in: ids } }, { firstName: true, fullName: true, lastName: true }),
    ),
    readQueueBatches(queueRelationIds(inquiries, 'treatment'), (ids) =>
      audience === 'patient'
        ? readQueueRows(
            req,
            'treatments',
            { id: { in: ids } },
            { name: true, displayName: true },
            { localization: { locale: 'all', fallbackLocale: false } },
          )
        : readQueueRows(req, 'treatments', { id: { in: ids } }, { name: true }),
    ),
  ])
  const doctorsById = new Map(doctors.map((doctor) => [String(doctor.id), doctor]))
  const treatmentsById = new Map(treatments.map((treatment) => [String(treatment.id), treatment]))
  return (inquiry: StoredRecord) =>
    projectInterest(
      inquiry,
      audience,
      treatmentsById.get(String(relationId(inquiry.treatment))),
      doctorsById.get(String(relationId(inquiry.doctor))),
    )
}

const queueRetentionState = (inquiry: StoredRecord, evidence: Awaited<ReturnType<typeof loadInquiryQueueEvidence>>) =>
  inquiryRetentionStateFromEvidence(
    inquiry,
    evidence.hardDeleteTombstones.has(inquiryPackageTombstoneKey(inquiry.id, 'hard-deleted')),
    evidence.proofKeys.has(inquiryPackageTombstoneKey(inquiry.id, 'anonymized')),
  )

type ClinicQueueProbeMetadata = Awaited<ReturnType<typeof loadClinicQueueProbeMetadata>>

const loadClinicQueueProbeMetadata = async (
  req: PayloadRequest,
  inquiries: readonly StoredRecord[],
  clinicId: RelationId,
) => {
  const ids = inquiries.map((inquiry) => inquiry.id)
  const scope = { clinic: { equals: clinicId } }
  const [interestFor, evidence, hiddenMessages, hiddenNotes] = await Promise.all([
    loadQueueInterest(req, inquiries, 'clinic'),
    loadInquiryQueueEvidence(req, ids),
    readQueueTrashByInquiry(req, 'inquiryMessages', ids, scope),
    readQueueTrashByInquiry(req, 'inquiryInternalNotes', ids, scope),
  ])
  const interestByInquiry = new Map(
    inquiries.map((inquiry) => {
      const { interestNotice: _interestNotice, ...interest } = interestFor(inquiry)
      return [String(inquiry.id), interest] as const
    }),
  )
  const retentionByInquiry = new Map(
    inquiries.map((inquiry) => [String(inquiry.id), queueRetentionState(inquiry, evidence)]),
  )
  return { ...evidence, interestByInquiry, retentionByInquiry, hiddenMessages, hiddenNotes }
}

const clinicQueueProbeCursor = (
  actor: Extract<InquiryActor, { kind: 'clinic' }>,
  inquiries: readonly StoredRecord[],
  positionsByInquiry: ReadonlyMap<string, StoredRecord>,
  metadata: ClinicQueueProbeMetadata,
  input: ClinicInquiryQueueInput,
): string =>
  requestHash({
    actor: actor.key,
    clinic: { displayName: actor.clinicDisplayName, id: String(actor.clinicId) },
    filters: {
      cursor: input.cursor ?? null,
      handlingStatus: input.handlingStatus ? [...input.handlingStatus].sort() : null,
      lifecycle: input.lifecycle,
      limit: input.limit,
      query: input.query?.toLocaleLowerCase('en') ?? null,
      unreadOnly: input.unreadOnly,
    },
    inquiries: inquiries
      .map((inquiry) => [
        String(inquiry.id),
        text(inquiry.createdAt),
        text(inquiry.lastActivityAt),
        text(inquiry.handlingStatus),
        text(inquiry.lifecycle),
        numberValue(inquiry.revision),
        numberValue(inquiry.activitySequence),
        numberValue(inquiry.clinicNotificationSequence, 1),
        numberValue(inquiry.clinicUnreadFloor),
        numberValue(inquiry.clinicUnreadEpoch),
        relationId(inquiry.patient),
        text(inquiry.fullName),
        text(inquiry.message),
        relationId(inquiry.doctor),
        relationId(inquiry.treatment),
        text(inquiry.preferredContactWindow),
        text(inquiry.treatmentTimeline),
        metadata.interestByInquiry.get(String(inquiry.id))?.label ?? 'General clinic inquiry',
        metadata.conversationIdsByInquiry.get(String(inquiry.id)) ?? null,
        metadata.deletionProofVersionsByInquiry.get(String(inquiry.id)) ?? [],
        ...(metadata.hiddenMessages.has(String(inquiry.id)) || metadata.hiddenNotes.has(String(inquiry.id))
          ? [metadata.hiddenMessages.get(String(inquiry.id)) ?? [], metadata.hiddenNotes.get(String(inquiry.id)) ?? []]
          : []),
        clinicUnreadProjection(inquiry, positionsByInquiry.get(String(inquiry.id))),
      ])
      .sort((left, right) => String(left[0]).localeCompare(String(right[0]), undefined, { numeric: true })),
  })

const detailChangeCursor = (detail: PatientInquiryDetailDTO): string => requestHash(detail)

export const readClinicInquiryDetail = async (
  req: PayloadRequest,
  rawInput: InquiryDetailInput,
): Promise<InquiryDetailResultDTO> => {
  const parsed = inquiryDetailInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The detail input is invalid.')
  const input = parsed.data
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
  const detail = await buildClinicDetail(req, inquiry, actor)
  const changeCursor = detailChangeCursor(detail)
  return {
    changeCursor,
    inquiry: detail,
    unchanged: input.knownChangeCursor === changeCursor,
  }
}

export const readClinicOpenInquiryInventory = async (req: PayloadRequest): Promise<{ count: number }> => {
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  const where: Where = {
    and: [
      { clinic: { equals: actor.clinicId } },
      {
        or: [
          { lifecycle: { equals: 'open' } },
          { and: [{ lifecycle: { exists: false } }, { status: { in: ['submitted', 'in_review', 'contacted'] } }] },
        ],
      },
      {
        or: [
          { handlingStatus: { in: ['submitted', 'in_review', 'contacted'] } },
          {
            and: [{ handlingStatus: { exists: false } }, { status: { in: ['submitted', 'in_review', 'contacted'] } }],
          },
        ],
      },
    ],
  }
  const result = await req.payload.count({
    collection: 'patientClinicInquiries',
    overrideAccess: true,
    req,
    where,
  })
  if (!Number.isSafeInteger(result.totalDocs) || result.totalDocs < 0) {
    throw new InquiryCommunicationServiceError('unavailable', 'The inventory could not be established.')
  }
  const inquiries = await findMany(req, 'patientClinicInquiries', where)
  const ids = new Set(inquiries.map((inquiry) => String(inquiry.id)))
  if (inquiries.length !== result.totalDocs || ids.size !== inquiries.length) {
    throw new InquiryCommunicationServiceError('unavailable', 'The inventory could not be established.')
  }
  let count = 0
  for (let offset = 0; offset < inquiries.length; offset += 50) {
    const batch = inquiries.slice(offset, offset + 50)
    const keys = batch.flatMap((inquiry) => [
      inquiryPackageTombstoneKey(inquiry.id, 'anonymized'),
      inquiryPackageTombstoneKey(inquiry.id, 'hard-deleted'),
    ])
    const proofWhere: Where = { tombstoneKey: { in: keys } }
    const expected = await req.payload.count({
      collection: 'inquiryDeletionProofs',
      overrideAccess: true,
      req,
      where: proofWhere,
    })
    const proofs = await findMany(req, 'inquiryDeletionProofs', proofWhere)
    const proofIds = new Set(proofs.map((proof) => String(proof.id)))
    if (
      !Number.isSafeInteger(expected.totalDocs) ||
      expected.totalDocs < 0 ||
      proofs.length !== expected.totalDocs ||
      proofIds.size !== proofs.length
    ) {
      throw new InquiryCommunicationServiceError('unavailable', 'The inventory could not be established.')
    }
    const operationsByKey = new Map(proofs.map((proof) => [text(proof.tombstoneKey), text(proof.operation)]))
    for (const inquiry of batch) {
      const hardDeleteOperation = operationsByKey.get(inquiryPackageTombstoneKey(inquiry.id, 'hard-deleted'))
      const hardDeleteBarrier = hardDeleteOperation === 'hard-delete-pending' || hardDeleteOperation === 'hard-deleted'
      const anonymizationProof = operationsByKey.has(inquiryPackageTombstoneKey(inquiry.id, 'anonymized'))
      if (inquiryRetentionStateFromEvidence(inquiry, hardDeleteBarrier, anonymizationProof) === 'available') count += 1
    }
  }
  const current = await resolveCurrentActor(req)
  if (current.kind !== 'clinic' || current.key !== actor.key || current.clinicId !== actor.clinicId) {
    throw new InquiryCommunicationServiceError('access-denied', 'The clinic participant changed.')
  }
  return { count }
}

const clinicQueueCandidate = (inquiry: StoredRecord, metadata: ClinicQueueProbeMetadata, position?: StoredRecord) => {
  const id = String(inquiry.id)
  const retention = metadata.retentionByInquiry.get(id)
  const packageDeleted = retention === 'hard-deleted'
  const identityDeleted = retention !== 'available'
  const createdAt = text(inquiry.createdAt)
  return {
    activitySequence: numberValue(inquiry.activitySequence),
    createdAt,
    handlingStatus: projectedHandlingStatus(inquiry),
    id,
    identityDeleted,
    inquiry,
    lastActivityAt: text(inquiry.lastActivityAt) || createdAt,
    lifecycle: projectedLifecycle(inquiry),
    originalMessage: packageDeleted ? '' : text(inquiry.message),
    packageDeleted,
    patientName: identityDeleted ? 'Deleted patient' : text(inquiry.fullName),
    unread: clinicUnreadProjection(inquiry, packageDeleted ? null : position),
  }
}

type ClinicQueueCandidate = ReturnType<typeof clinicQueueCandidate>
type ClinicQueueActivities = Awaited<ReturnType<typeof readClinicQueueActivities>>

const clinicQueueActivity = (
  { id, packageDeleted }: ClinicQueueCandidate,
  rows: ClinicQueueActivities,
  hardDeleteTombstones: ReadonlySet<string>,
): OrderedActivity[] => {
  const activities: OrderedActivity[] = []
  for (const message of rows.messages.get(id) ?? []) {
    const attachment = rows.attachmentsByMessage.get(message.id) ?? null
    activities.push(messageActivity(id, message, attachment, rows.moderation, hardDeleteTombstones, packageDeleted))
  }
  for (const note of rows.notes.get(id) ?? []) activities.push(noteActivity(note, packageDeleted))
  if (!packageDeleted) {
    for (const event of rows.events.get(id) ?? []) activities.push(eventActivity(event))
  }
  return activities.sort(compareActivities)
}

const matchesClinicQuery = (candidate: ClinicQueueCandidate, activities: OrderedActivity[], query: string): boolean => {
  const searchableActivity = activities
    .map((activity) => {
      if (activity.kind === 'external-message') return `${activity.text ?? ''} ${activity.attachment?.fileName ?? ''}`
      if (activity.kind === 'internal-note') return activity.text
      return ''
    })
    .join(' ')
  return [candidate.id, candidate.patientName, candidate.originalMessage, searchableActivity]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase('en')
    .includes(query)
}

const clinicQueueItem = (
  candidate: ClinicQueueCandidate,
  clinic: InquiryListItemDTO['clinic'],
  metadata: ClinicQueueProbeMetadata,
  activities: OrderedActivity[],
  moderation: ClinicQueueActivities['moderation'],
): InquiryListItemDTO => {
  const {
    createdAt,
    handlingStatus,
    id,
    identityDeleted,
    inquiry,
    lastActivityAt,
    lifecycle,
    packageDeleted,
    patientName,
    unread,
  } = candidate
  const restricted = moderation.restrictedConversations.has(id)
  const canReply =
    isOperationalInquiry(inquiry) &&
    lifecycle === 'open' &&
    handlingStatus !== 'spam' &&
    !restricted &&
    !moderation.identitySuspended
  const latest = latestActivity({ id, message: candidate.originalMessage }, activities)
  return {
    binding: clinicBinding(inquiry, identityDeleted, metadata.conversationIdsByInquiry.get(id), canReply),
    clinic,
    createdAt,
    handlingStatus,
    id,
    interest: packageDeleted
      ? { label: 'Deleted inquiry' }
      : (metadata.interestByInquiry.get(id) ?? { label: 'General clinic inquiry' }),
    lastActivityAt,
    latestActivityKind: latest.kind,
    lifecycle,
    ...(restricted ? { moderationBadge: { conversationRestricted: true } } : {}),
    patientName,
    preview: latest.preview,
    revision: numberValue(inquiry.revision),
    unread,
  }
}

const queueInquiryFields = {
  activitySequence: true,
  clinic: true,
  clinicNotificationSequence: true,
  clinicUnreadEpoch: true,
  clinicUnreadFloor: true,
  createdAt: true,
  doctor: true,
  externalSequence: true,
  fullName: true,
  handlingStatus: true,
  lastActivityAt: true,
  lifecycle: true,
  message: true,
  patient: true,
  preferredContactWindow: true,
  retentionState: true,
  revision: true,
  treatment: true,
  treatmentTimeline: true,
} as const

export const readClinicInquiryQueue = async (
  req: PayloadRequest,
  rawInput: ClinicInquiryQueueInput,
  options: { excludeIdentityDeleted?: boolean } = {},
): Promise<InquiryQueueDTO> => {
  const parsed = clinicInquiryQueueInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The queue input is invalid.')
  const input = parsed.data
  const cursor = decodeQueueCursor(input.cursor)
  if (input.cursor && !cursor)
    throw new InquiryCommunicationServiceError('invalid-input', 'The queue cursor is invalid.')
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')

  const matchingInquiries = await readQueueRows(
    req,
    'patientClinicInquiries',
    { clinic: { equals: actor.clinicId } },
    { ...queueInquiryFields, status: true },
  )
  const [metadata, positions] = await Promise.all([
    loadClinicQueueProbeMetadata(req, matchingInquiries, actor.clinicId),
    readQueueRows(
      req,
      'inquiryReadPositions',
      { and: [{ clinic: { equals: actor.clinicId } }, { readerKey: { equals: actor.key } }] },
      { forcedUnread: true, forcedUnreadEpoch: true, inquiry: true, lastReadActivityId: true, lastReadSequence: true },
    ),
  ])
  const inquiries = options.excludeIdentityDeleted
    ? matchingInquiries.filter(({ id }) => metadata.retentionByInquiry.get(String(id)) === 'available')
    : matchingInquiries
  const positionsByInquiry = new Map(
    positions.flatMap((position) => {
      const inquiryId = relationId(position.inquiry)
      return inquiryId === null ? [] : [[String(inquiryId), position] as const]
    }),
  )
  const unreadCount = inquiries.filter(
    (inquiry) => clinicUnreadProjection(inquiry, positionsByInquiry.get(String(inquiry.id))).isUnread,
  ).length
  const changeCursor = clinicQueueProbeCursor(actor, inquiries, positionsByInquiry, metadata, input)
  if (input.knownChangeCursor === changeCursor) {
    return {
      changeCursor,
      items: [],
      unchanged: true,
      unreadCount,
    }
  }

  const query = input.query?.toLocaleLowerCase('en')
  const candidates = inquiries
    .map((inquiry) => clinicQueueCandidate(inquiry, metadata, positionsByInquiry.get(String(inquiry.id))))
    .filter((item) => input.lifecycle === 'all' || item.lifecycle === input.lifecycle)
    .filter((item) => !input.handlingStatus?.length || input.handlingStatus.includes(item.handlingStatus))
    .filter((item) => !input.unreadOnly || item.unread.isUnread)
    .filter((item) => afterQueueCursor(item, cursor))
    .sort(compareQueueItems)
  const items: InquiryListItemDTO[] = []
  const first = candidates[0]
  if (!first) return { changeCursor, items, unchanged: false, unreadCount }
  const clinic = await buildClinicDescriptor(req, first.inquiry)
  const batchSize = query ? QUEUE_BATCH_SIZE : input.limit
  let hasNextPage = !query && candidates.length > input.limit
  for (let offset = 0; offset < candidates.length; offset += batchSize) {
    const batch = candidates.slice(offset, offset + batchSize)
    const rows = await readClinicQueueActivities(req, actor, batch, Boolean(query))
    for (const candidate of batch) {
      const activities = clinicQueueActivity(candidate, rows, metadata.hardDeleteTombstones)
      if (query && !matchesClinicQuery(candidate, activities, query)) continue
      if (items.length === input.limit) {
        hasNextPage = true
        break
      }
      items.push(clinicQueueItem(candidate, clinic, metadata, activities, rows.moderation))
    }
    if (!query || hasNextPage) break
  }
  const last = items.at(-1)
  return {
    changeCursor,
    items,
    ...(last && hasNextPage
      ? { nextCursor: encodeQueueCursor({ id: last.id, lastActivityAt: last.lastActivityAt }) }
      : {}),
    unchanged: false,
    unreadCount,
  }
}

export const readLegacyClinicInquiryQueue = async (
  req: PayloadRequest,
): Promise<{ docs: LegacyPatientClinicInquiryDTO[] }> => {
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  const inquiries = await findMany(
    req,
    'patientClinicInquiries',
    { clinic: { equals: actor.clinicId } },
    { limit: 100, sort: '-createdAt' },
  )
  return { docs: await Promise.all(inquiries.map((inquiry) => buildLegacyInquiryDTO(req, inquiry))) }
}

export const readLegacyClinicInquiryDetail = async (
  req: PayloadRequest,
  input: { inquiryId: string },
): Promise<LegacyPatientClinicInquiryDTO> => {
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  return buildLegacyInquiryDTO(req, await readAuthorizedInquiry(req, input.inquiryId, actor))
}

type PatientQueueActor = Extract<InquiryActor, { kind: 'patient' }>

const readPatientQueueCandidates = async (req: PayloadRequest, actor: PatientQueueActor) => {
  const inquiries = await readQueueRows(
    req,
    'patientClinicInquiries',
    { and: [{ patient: { equals: actor.id } }, { retentionState: { equals: 'available' } }] },
    { ...queueInquiryFields, lastExternalActivityAt: true, previousHandlingStatus: true },
    { sort: ['-lastActivityAt', 'id'] },
  )
  const owned = inquiries.filter((inquiry) => String(relationId(inquiry.patient)) === String(actor.id))
  const evidence = await loadInquiryQueueEvidence(
    req,
    owned.map(({ id }) => id),
    actor.id,
  )
  const visible = owned.filter((inquiry) => queueRetentionState(inquiry, evidence) === 'available')
  const projectable = visible.flatMap((inquiry) => {
    const conversationId = evidence.conversationIdsByInquiry.get(String(inquiry.id))
    return conversationId && isOperationalInquiry(inquiry) ? [{ inquiry, conversationId }] : []
  })
  const first = visible[0]
  if (!projectable.length && first) {
    if (!evidence.conversationIdsByInquiry.has(String(first.id)))
      throw new UnprojectablePatientInquiryError('not-found', 'The inquiry does not exist.')
    throw new UnprojectablePatientInquiryError(
      'invalid-state',
      'This legacy inquiry is awaiting the communication cutover.',
    )
  }
  const [clinics, positions, trashedMessages] = await Promise.all([
    readPatientQueueClinics(
      req,
      queueRelationIds(
        projectable.map(({ inquiry }) => inquiry),
        'clinic',
      ),
    ),
    readQueueBatches(
      projectable.map(({ inquiry }) => inquiry.id),
      (ids) =>
        readQueueRows(
          req,
          'inquiryReadPositions',
          { and: [{ inquiry: { in: ids } }, { readerKey: { equals: actor.key } }] },
          { inquiry: true, lastReadActivityId: true, lastReadSequence: true },
        ),
    ),
    readQueueTrashByInquiry(
      req,
      'inquiryMessages',
      projectable.flatMap(({ inquiry }) => (numberValue(inquiry.externalSequence) > 0 ? [inquiry.id] : [])),
      { patient: { equals: actor.id } },
    ),
  ])
  const positionsByInquiry = new Map(positions.map((position) => [String(relationId(position.inquiry)), position]))
  const candidates = projectable
    .map(({ inquiry, conversationId }) => {
      const id = String(inquiry.id)
      const createdAt = text(inquiry.createdAt)
      return {
        clinic: patientClinic(clinics.get(String(relationId(inquiry.clinic)))),
        conversationId,
        createdAt,
        externalSequence: numberValue(inquiry.externalSequence),
        id,
        inquiry,
        lastActivityAt: text(inquiry.lastExternalActivityAt) || createdAt,
        lifecycle: projectedLifecycle(inquiry),
        revision: numberValue(inquiry.revision),
        unread: patientUnreadProjection(inquiry, positionsByInquiry.get(id)),
      }
    })
    .sort(compareQueueItems)
  return { candidates, hardDeleteTombstones: evidence.hardDeleteTombstones, trashedMessages }
}

const readPatientQueuePage = async (
  req: PayloadRequest,
  actor: PatientQueueActor,
  page: Awaited<ReturnType<typeof readPatientQueueCandidates>>['candidates'],
  hardDeleteTombstones: ReadonlySet<string>,
): Promise<PatientInquiryListItemDTO[]> => {
  if (!page.length) return []
  const [interestFor, rows] = await Promise.all([
    loadQueueInterest(
      req,
      page.map(({ inquiry }) => inquiry),
      'patient',
    ),
    readPatientQueueActivities(req, actor, page),
  ])
  return page.map(({ clinic, conversationId, createdAt, id, inquiry, lastActivityAt, lifecycle, revision, unread }) => {
    const activities: OrderedActivity[] = []
    for (const message of rows.messages.get(id) ?? []) {
      const attachment = rows.attachmentsByMessage.get(message.id) ?? null
      activities.push(messageActivity(id, message, attachment, rows.moderation, hardDeleteTombstones, false))
    }
    for (const event of rows.events.get(id) ?? []) activities.push(eventActivity(event))
    const latest = latestActivity(inquiry, activities.sort(compareActivities))
    const restricted = rows.moderation.restrictedConversations.has(id)
    const { interestNotice, ...interest } = interestFor(inquiry)
    const displayName = actor.displayName || text(inquiry.fullName)
    return {
      binding: {
        canReply: patientCanReply(inquiry, clinic, restricted, rows.moderation.identitySuspended),
        conversationId,
        kind: 'patient',
        patient: { displayName, id: String(actor.id) },
      },
      clinic,
      createdAt,
      handlingStatus: patientHandlingStatus(inquiry),
      id,
      interest,
      lastActivityAt,
      latestActivityKind: latest.kind,
      lifecycle,
      ...(restricted ? { moderationBadge: { conversationRestricted: true } } : {}),
      patientName: displayName,
      preview: latest.preview,
      patientPresentation: { interest: interestNotice, previewNotice: latest.notice },
      revision,
      unread,
    }
  })
}

export const readPatientInquiryQueue = async (
  req: PayloadRequest,
  rawInput: PatientInquiryQueueInput = {},
): Promise<PatientInquiryQueueDTO> => {
  const parsed = patientInquiryQueueInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The queue input is invalid.')
  const input = parsed.data
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'patient')
    throw new InquiryCommunicationServiceError('access-denied', 'Patient access is required.')
  const cursor = decodeQueueCursor(input.cursor)
  if (input.cursor && !cursor)
    throw new InquiryCommunicationServiceError('invalid-input', 'The queue cursor is invalid.')
  const { candidates: allItems, hardDeleteTombstones, trashedMessages } = await readPatientQueueCandidates(req, actor)
  const counts = {
    all: allItems.length,
    closed: allItems.filter((item) => item.lifecycle === 'closed').length,
    open: allItems.filter((item) => item.lifecycle === 'open').length,
  }
  const unreadCount = allItems.filter((item) => item.unread.isUnread).length
  const items = allItems
    .filter((item) => input.lifecycle === 'all' || item.lifecycle === input.lifecycle)
    .filter((item) => afterQueueCursor(item, cursor))
  const page = items.slice(0, input.limit)
  const last = page.at(-1)
  return {
    changeCursor: queueChangeCursor(allItems, trashedMessages),
    counts,
    items: await readPatientQueuePage(req, actor, page, hardDeleteTombstones),
    ...(last && items.length > page.length
      ? { nextCursor: encodeQueueCursor({ id: last.id, lastActivityAt: last.lastActivityAt }) }
      : {}),
    unchanged: false,
    unreadCount,
  }
}

const buildDetailForActor = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
): Promise<PatientInquiryDetailDTO> =>
  actor.kind === 'clinic' ? buildClinicDetail(req, inquiry, actor) : buildPatientDetail(req, inquiry)

const withActorSafeCurrent = async (
  req: PayloadRequest,
  inquiryId: string,
  actor: InquiryActor,
  error: unknown,
): Promise<unknown> => {
  if (
    !(error instanceof InquiryCommunicationServiceError) ||
    error.current ||
    (error.kind !== 'conflict' && error.kind !== 'invalid-state')
  ) {
    return error
  }
  try {
    const inquiry = await readAuthorizedInquiry(req, inquiryId, actor)
    return new InquiryCommunicationServiceError(
      error.kind,
      error.message,
      await buildDetailForActor(req, inquiry, actor),
    )
  } catch {
    return error
  }
}

const runActorInquiryCommand = async <Result>(
  req: PayloadRequest,
  inquiryId: string,
  actor: InquiryActor,
  command: () => Promise<Result>,
): Promise<Result> => {
  try {
    return await runCommandTransaction(req, command)
  } catch (error: unknown) {
    throw await withActorSafeCurrent(req, inquiryId, actor, error)
  }
}

const runRetryableActorInquiryCommand = async <Result>(
  req: PayloadRequest,
  inquiryId: string,
  actor: InquiryActor,
  command: () => Promise<Result>,
  beforeAttempt?: () => Promise<void>,
): Promise<Result> => {
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await beforeAttempt?.()
      return await runCommandTransaction(req, command, attempt + 1)
    } catch (error: unknown) {
      lastError = error
      if (
        !(
          error instanceof InquiryCommunicationServiceError &&
          error.kind === 'conflict' &&
          error.message === 'The inquiry changed concurrently.'
        ) ||
        attempt === 2
      ) {
        break
      }
    }
  }
  throw await withActorSafeCurrent(req, inquiryId, actor, lastError)
}

const assertExternalCommunicationOpen = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
): Promise<StoredRecord> => {
  if (!isOperationalInquiry(inquiry)) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'This legacy inquiry is awaiting the communication cutover.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
  await assertOperationalInquiry(req, inquiry)
  if (text(inquiry.lifecycle) !== 'open' || text(inquiry.handlingStatus) === 'spam') {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'External communication is not available.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
  if (!inquiry.patient) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'Guest inquiries do not support external replies.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
  const clinic = await findClinicDescriptor(req, inquiry)
  if (!clinic?.messagingAvailable) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'External communication is not available after clinic offboarding.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
  const conversation = await readConversation(req, inquiry.id)
  if (!conversation) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'The inquiry conversation is unavailable.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
  const moderationState = await readInquiryModerationState(req, inquiry.id, actor)
  if (
    moderationState.moderation.conversation.state === 'restricted' ||
    moderationState.moderation.identity.state === 'messaging-suspended'
  ) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'External communication is restricted.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
  return conversation
}

const assertExpectedRevision = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
  expectedRevision: number,
): Promise<void> => {
  if (numberValue(inquiry.revision) !== expectedRevision) {
    throw new InquiryCommunicationServiceError(
      'conflict',
      'The inquiry changed concurrently.',
      await buildDetailForActor(req, inquiry, actor),
    )
  }
}

const readMessageReplay = async (
  req: PayloadRequest,
  actor: InquiryActor,
  input: ExternalMessageInput,
): Promise<StoredRecord | null> => {
  const message = await findOne(req, 'inquiryMessages', {
    and: [
      { inquiry: { equals: payloadId(input.inquiryId) } },
      { actorKey: { equals: actor.key } },
      { idempotencyKey: { equals: input.idempotencyKey } },
    ],
  })
  if (message && text(message.requestHash) !== messageRequestHash(input)) {
    throw new InquiryCommunicationServiceError('conflict', 'The idempotency key was already used for other input.')
  }
  return message
}

const readNoteReplay = async (
  req: PayloadRequest,
  actor: Extract<InquiryActor, { kind: 'clinic' }>,
  input: InternalNoteInput,
): Promise<StoredRecord | null> => {
  const note = await findOne(req, 'inquiryInternalNotes', {
    and: [
      { inquiry: { equals: payloadId(input.inquiryId) } },
      { actorKey: { equals: actor.key } },
      { idempotencyKey: { equals: input.idempotencyKey } },
    ],
  })
  if (note && text(note.requestHash) !== noteRequestHash(input)) {
    throw new InquiryCommunicationServiceError('conflict', 'The idempotency key was already used for other input.')
  }
  return note
}

const verifiedAttachmentForActor = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
  attachmentId: string,
): Promise<StoredRecord> => {
  const attachment = await findOne(req, 'inquiryAttachments', {
    and: [
      { id: { equals: payloadId(attachmentId) } },
      { inquiry: { equals: inquiry.id } },
      { clinic: { equals: relationId(inquiry.clinic) } },
      { actorKey: { equals: actor.key } },
      { state: { equals: 'verified' } },
    ],
  })
  if (!attachment) throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  return attachment
}

const sealedAttachmentArgs = (attachment: StoredRecord) => {
  const mimeType = text(attachment.verifiedMimeType)
  const readyObjectKey = text(attachment.readyObjectKey)
  const sizeBytes = numberValue(attachment.verifiedSizeBytes)
  if (!INQUIRY_ATTACHMENT_MIME_TYPES.includes(mimeType as never) || !readyObjectKey || sizeBytes <= 0) {
    throw new InquiryCommunicationServiceError('invalid-state', 'The attachment is not verified.')
  }
  return {
    expectedMimeType: mimeType as InquiryAttachmentMimeType,
    expectedSizeBytes: sizeBytes,
    readyObjectKey,
  }
}

const sealedAttachmentIdentity = (attachment: StoredRecord): string =>
  requestHash({
    id: attachment.id,
    inquiry: relationId(attachment.inquiry),
    clinic: relationId(attachment.clinic),
    patient: relationId(attachment.patient),
    actorKey: attachment.actorKey,
    ownerKind: attachment.ownerKind,
    ownerPatient: relationId(attachment.ownerPatient),
    ownerClinicStaff: relationId(attachment.ownerClinicStaff),
    objectCreatedAt: attachment.objectCreatedAt,
    updatedAt: attachment.updatedAt,
    ...sealedAttachmentArgs(attachment),
  })

const mapStorageError = (error: unknown): InquiryCommunicationServiceError => {
  const message = error instanceof Error ? error.message : ''
  if (/too large|size.*limit/iu.test(message)) {
    return new InquiryCommunicationServiceError('payload-too-large', 'The attachment is too large.')
  }
  if (/content type|media type|file name|invalid/iu.test(message)) {
    return new InquiryCommunicationServiceError('unsupported-media-type', 'The attachment is not supported.')
  }
  if (/does not match|changed|not verified/iu.test(message)) {
    return new InquiryCommunicationServiceError('invalid-state', 'The attachment could not be verified.')
  }
  return new InquiryCommunicationServiceError('unavailable', 'Attachment storage is temporarily unavailable.')
}

type InquiryDetailProjection<Clinic extends PatientInquiryClinicDTO> = (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
) => Promise<InquiryDetailDTO<Clinic>>

const buildClinicMutationDetail: InquiryDetailProjection<InquiryDetailDTO['clinic']> = (req, inquiry, actor) => {
  if (actor.kind !== 'clinic') {
    throw new InquiryCommunicationServiceError('access-denied', 'A clinic participant is required.')
  }
  return buildClinicDetail(req, inquiry, actor)
}

const sendInquiryMessage = async <Clinic extends PatientInquiryClinicDTO>(
  req: PayloadRequest,
  rawInput: ExternalMessageInput,
  requiredActor: InquiryActor['kind'],
  projectDetail: InquiryDetailProjection<Clinic>,
  storage?: InquiryAttachmentStorageGateway,
): Promise<InquiryMutationResultDTO<Clinic>> => {
  const parsed = externalMessageInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The message input is invalid.')
  if (requiredActor === 'clinic' && req.transactionID !== undefined) {
    throw new InquiryCommunicationServiceError('unavailable', 'Inquiry commands cannot join another transaction.')
  }
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  if (initialActor.kind !== requiredActor) {
    throw new InquiryCommunicationServiceError('access-denied', `A ${requiredActor} participant is required.`)
  }

  let initialReplay: StoredRecord | null
  try {
    initialReplay = await readMessageReplay(req, initialActor, input)
  } catch (error: unknown) {
    throw await withActorSafeCurrent(req, input.inquiryId, initialActor, error)
  }
  if (initialReplay) {
    const inquiry = await readAuthorizedInquiry(req, input.inquiryId, initialActor)
    return { inquiry: await projectDetail(req, inquiry, initialActor), replayed: true }
  }

  const initialInquiry = await readAuthorizedInquiry(req, input.inquiryId, initialActor)
  await assertExternalCommunicationOpen(req, initialInquiry, initialActor)
  const emailAcceptance =
    requiredActor === 'clinic'
      ? selectTransactionalEmailCommandAcceptance('conversation.external-message-received')
      : null
  const attachmentStorage = input.attachmentDraftId ? (storage ?? createS3InquiryAttachmentStorage()) : null
  let initialAttachment: StoredRecord | null = null
  if (input.attachmentDraftId) {
    initialAttachment = await verifiedAttachmentForActor(req, initialInquiry, initialActor, input.attachmentDraftId)
    if (requiredActor === 'patient') {
      try {
        await attachmentStorage?.verifySealed(sealedAttachmentArgs(initialAttachment))
      } catch (error: unknown) {
        throw mapStorageError(error)
      }
    }
  }

  const verifyClinicAttachment =
    requiredActor === 'clinic' && input.attachmentDraftId && attachmentStorage
      ? async () => {
          initialAttachment = await verifiedAttachmentForActor(
            req,
            initialInquiry,
            initialActor,
            input.attachmentDraftId!,
          )
          try {
            await attachmentStorage.verifySealed(sealedAttachmentArgs(initialAttachment))
          } catch (error: unknown) {
            throw mapStorageError(error)
          }
        }
      : undefined

  try {
    const updatedInquiry = await runRetryableActorInquiryCommand(
      req,
      input.inquiryId,
      initialActor,
      async () => {
        if (requiredActor === 'patient') await prepareClinicNotificationCapture(req)
        const actor = await resolveCurrentActor(req)
        if (actor.kind !== requiredActor || actor.key !== initialActor.key) {
          throw new InquiryCommunicationServiceError('access-denied', 'The inquiry participant changed.')
        }
        const replay = await readMessageReplay(req, actor, input)
        if (replay) return readAuthorizedInquiry(req, input.inquiryId, actor)

        const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
        const conversation = await assertExternalCommunicationOpen(req, inquiry, actor)
        await assertExpectedRevision(req, inquiry, actor, input.expectedRevision)
        const ownerId = relationId(inquiry.patient)
        const clinicId = relationId(inquiry.clinic)
        if (ownerId === null || clinicId === null) {
          throw new InquiryCommunicationServiceError('invalid-state', 'The inquiry participants are unavailable.')
        }
        const attachment = input.attachmentDraftId
          ? await verifiedAttachmentForActor(req, inquiry, actor, input.attachmentDraftId)
          : null
        if (attachment && initialAttachment && String(attachment.id) !== String(initialAttachment.id)) {
          throw new InquiryCommunicationServiceError('conflict', 'The attachment changed concurrently.')
        }
        if (
          actor.kind === 'clinic' &&
          attachment &&
          initialAttachment &&
          sealedAttachmentIdentity(attachment) !== sealedAttachmentIdentity(initialAttachment)
        ) {
          throw new InquiryCommunicationServiceError('conflict', 'The sealed attachment changed concurrently.')
        }
        if (actor.kind === 'patient' && attachment && attachmentStorage) {
          try {
            await attachmentStorage.verifySealed(sealedAttachmentArgs(attachment))
          } catch (error: unknown) {
            throw mapStorageError(error)
          }
        }

        const now = new Date().toISOString()
        const policy = await resolveInquiryRetentionPolicyVersion(req, text(inquiry.retentionPolicyVersion))
        const nextSequence = numberValue(inquiry.activitySequence, 1) + 1
        const nextExternalSequence = numberValue(inquiry.externalSequence) + 1
        const nextClinicNotificationSequence =
          numberValue(inquiry.clinicNotificationSequence, 1) + (actor.kind === 'patient' ? 1 : 0)
        const previousHandlingStatus = text(inquiry.handlingStatus) || 'submitted'
        const nextHandlingStatus =
          actor.kind === 'clinic' && (previousHandlingStatus === 'submitted' || previousHandlingStatus === 'in_review')
            ? 'contacted'
            : previousHandlingStatus

        const message = asRecord(
          await req.payload.create({
            collection: 'inquiryMessages' as never,
            data: {
              actorKey: actor.key,
              attachment: attachment?.id ?? null,
              authorClinicStaff: actor.kind === 'clinic' ? actor.id : null,
              authorKind: actor.kind,
              authorPatient: actor.kind === 'patient' ? actor.id : null,
              clinic: clinicId,
              clinicNotificationSequence: nextClinicNotificationSequence,
              conversation: conversation.id,
              externalSequence: nextExternalSequence,
              idempotencyKey: input.idempotencyKey,
              inquiry: inquiry.id,
              patient: ownerId,
              requestHash: messageRequestHash(input),
              sequence: nextSequence,
              text: input.text ?? null,
            },
            depth: 0,
            overrideAccess: true,
            req,
          } as never),
        )

        if (actor.kind === 'patient') {
          await captureClinicNotificationOccurrence(req, {
            clinicId,
            occurredAt: text(message.createdAt),
            member: {
              schemaVersion: 1,
              eventType: 'patient_message_received',
              sourceRecord: { kind: 'inquiry', id: String(inquiry.id) },
              sourceOccurrence: { kind: 'patient_message', id: String(message.id) },
            },
          })
        }

        const current = await updateInquiry(req, inquiry, {
          activitySequence: nextSequence,
          clinicNotificationSequence: nextClinicNotificationSequence,
          externalSequence: nextExternalSequence,
          handlingStatus: nextHandlingStatus,
          lastActivityAt: now,
          lastExternalActivityAt: now,
          retentionReviewBasisAt: now,
          retentionReviewDueAt: communicationReviewDueAt(now, policy.communicationReviewMonths),
          revision: numberValue(inquiry.revision) + 1,
        })
        if (attachment) {
          await req.payload.update({
            collection: 'inquiryAttachments' as never,
            data: { boundMessage: message.id, state: 'bound' },
            depth: 0,
            id: attachment.id,
            overrideAccess: true,
            req,
          } as never)
        }
        if (nextHandlingStatus !== previousHandlingStatus) {
          await createAuditEvent(req, current, actor, 'handling-status-changed', nextSequence, {
            fromValue: previousHandlingStatus,
            targetId: String(current.id),
            targetType: 'inquiry',
            toValue: nextHandlingStatus,
          })
        }
        await createAuditEvent(req, current, actor, 'message-sent', nextSequence, {
          targetId: String(message.id),
          targetType: 'message',
        })
        await writeReadPosition(req, current, actor, {
          forcedUnread: false,
          lastReadActivityId: activityId('message', message.id),
          lastReadSequence: actor.kind === 'patient' ? nextExternalSequence : nextClinicNotificationSequence,
        })
        if (actor.kind === 'clinic' && emailAcceptance?.kind === 'active') {
          const messageId = Number(message.id)
          if (!Number.isSafeInteger(messageId) || messageId <= 0) {
            throw new InquiryCommunicationServiceError('unavailable', 'The clinic message could not be accepted.')
          }
          await emailAcceptance.bind(req).accept({ type: 'conversation.external-message-received', messageId })
        }
        return current
      },
      verifyClinicAttachment,
    )
    const actor = await resolveCurrentActor(req)
    return { inquiry: await projectDetail(req, updatedInquiry, actor), replayed: false }
  } catch (error: unknown) {
    if (!duplicateConstraint(error)) throw error
    const actor = await resolveCurrentActor(req)
    const replay = await readMessageReplay(req, actor, input)
    if (!replay) {
      throw await withActorSafeCurrent(
        req,
        input.inquiryId,
        actor,
        new InquiryCommunicationServiceError('conflict', 'The message could not be sent safely.'),
      )
    }
    const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
    return { inquiry: await projectDetail(req, inquiry, actor), replayed: true }
  }
}

export const sendClinicInquiryMessage = (
  req: PayloadRequest,
  input: ExternalMessageInput,
  storage?: InquiryAttachmentStorageGateway,
): Promise<InquiryMutationResultDTO> => sendInquiryMessage(req, input, 'clinic', buildClinicMutationDetail, storage)

export const sendPatientInquiryMessage = (
  req: PayloadRequest,
  input: ExternalMessageInput,
  storage?: InquiryAttachmentStorageGateway,
) => sendInquiryMessage(req, input, 'patient', buildPatientDetail, storage)

export const addClinicInquiryNote = async (
  req: PayloadRequest,
  rawInput: InternalNoteInput,
): Promise<InquiryMutationResultDTO> => {
  const parsed = internalNoteInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The note input is invalid.')
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  if (initialActor.kind !== 'clinic') {
    throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  }
  let initialReplay: StoredRecord | null
  try {
    initialReplay = await readNoteReplay(req, initialActor, input)
  } catch (error: unknown) {
    throw await withActorSafeCurrent(req, input.inquiryId, initialActor, error)
  }
  if (initialReplay) {
    const inquiry = await readAuthorizedInquiry(req, input.inquiryId, initialActor)
    return { inquiry: await buildClinicDetail(req, inquiry, initialActor), replayed: true }
  }

  try {
    const updatedInquiry = await runRetryableActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
      const actor = await resolveCurrentActor(req)
      if (actor.kind !== 'clinic' || actor.key !== initialActor.key) {
        throw new InquiryCommunicationServiceError('access-denied', 'The clinic participant changed.')
      }
      const replay = await readNoteReplay(req, actor, input)
      if (replay) return readAuthorizedInquiry(req, input.inquiryId, actor)
      const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
      await assertOperationalInquiry(req, inquiry)
      const clinicId = relationId(inquiry.clinic)
      if (clinicId === null) throw new InquiryCommunicationServiceError('invalid-state', 'The clinic is unavailable.')
      const now = new Date().toISOString()
      const nextSequence = numberValue(inquiry.activitySequence, 1) + 1
      const nextClinicNotificationSequence = numberValue(inquiry.clinicNotificationSequence, 1) + 1
      const note = asRecord(
        await req.payload.create({
          collection: 'inquiryInternalNotes' as never,
          data: {
            actorKey: actor.key,
            authorClinicStaff: actor.id,
            clinic: clinicId,
            clinicNotificationSequence: nextClinicNotificationSequence,
            idempotencyKey: input.idempotencyKey,
            inquiry: inquiry.id,
            requestHash: noteRequestHash(input),
            sequence: nextSequence,
            text: input.text,
          },
          depth: 0,
          overrideAccess: true,
          req,
        } as never),
      )
      const current = await updateInquiry(req, inquiry, {
        activitySequence: nextSequence,
        clinicNotificationSequence: nextClinicNotificationSequence,
        lastActivityAt: now,
      })
      await createAuditEvent(req, current, actor, 'internal-note-added', nextSequence, {
        targetId: String(note.id),
        targetType: 'note',
      })
      await writeReadPosition(req, current, actor, {
        forcedUnread: false,
        lastReadActivityId: activityId('note', note.id),
        lastReadSequence: nextClinicNotificationSequence,
      })
      return current
    })
    const actor = await resolveCurrentActor(req)
    if (actor.kind !== 'clinic')
      throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
    return { inquiry: await buildClinicDetail(req, updatedInquiry, actor), replayed: false }
  } catch (error: unknown) {
    if (!duplicateConstraint(error)) throw error
    const actor = await resolveCurrentActor(req)
    if (actor.kind !== 'clinic')
      throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
    const replay = await readNoteReplay(req, actor, input)
    if (!replay) {
      throw await withActorSafeCurrent(
        req,
        input.inquiryId,
        actor,
        new InquiryCommunicationServiceError('conflict', 'The note could not be added safely.'),
      )
    }
    const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
    return { inquiry: await buildClinicDetail(req, inquiry, actor), replayed: true }
  }
}

export const updateClinicInquiryState = async (
  req: PayloadRequest,
  rawInput: InquiryStateInput,
): Promise<InquiryMutationResultDTO> => {
  const parsed = inquiryStateInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The state input is invalid.')
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  if (initialActor.kind !== 'clinic') {
    throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  }

  let updatedInquiry: StoredRecord
  try {
    updatedInquiry = await runRetryableActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
      const actor = await resolveCurrentActor(req)
      if (actor.kind !== 'clinic' || actor.key !== initialActor.key) {
        throw new InquiryCommunicationServiceError('access-denied', 'The clinic participant changed.')
      }
      const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
      await assertOperationalInquiry(req, inquiry)
      await assertExpectedRevision(req, inquiry, actor, input.expectedRevision)
      const previousHandlingStatus = text(inquiry.handlingStatus) || 'submitted'
      const previousLifecycle = text(inquiry.lifecycle) || 'open'
      let nextHandlingStatus = previousHandlingStatus
      let nextLifecycle = previousLifecycle
      let nextPreviousHandlingStatus = text(inquiry.previousHandlingStatus) || null
      let eventType: 'closed' | 'handling-status-changed' | 'marked-spam' | 'reopened' | 'spam-removed'
      let fromValue: string
      let toValue: string
      let reason: string | undefined

      switch (input.action) {
        case 'set-handling-status':
          if (
            !isAllowedClinicHandlingStatusTransition(
              previousHandlingStatus as 'contacted' | 'in_review' | 'spam' | 'submitted',
              input.handlingStatus,
            )
          ) {
            throw new InquiryCommunicationServiceError('invalid-state', 'The handling status cannot be changed.')
          }
          nextHandlingStatus = input.handlingStatus
          eventType = 'handling-status-changed'
          fromValue = previousHandlingStatus
          toValue = nextHandlingStatus
          break
        case 'close':
          if (previousLifecycle !== 'open' || previousHandlingStatus === 'spam') {
            throw new InquiryCommunicationServiceError('invalid-state', 'The inquiry cannot be closed.')
          }
          nextLifecycle = 'closed'
          eventType = 'closed'
          fromValue = previousLifecycle
          toValue = nextLifecycle
          reason = input.reason
          break
        case 'reopen':
          if (previousLifecycle !== 'closed' || previousHandlingStatus === 'spam') {
            throw new InquiryCommunicationServiceError('invalid-state', 'The inquiry cannot be reopened.')
          }
          nextLifecycle = 'open'
          eventType = 'reopened'
          fromValue = previousLifecycle
          toValue = nextLifecycle
          break
        case 'mark-spam':
          if (previousHandlingStatus === 'spam') {
            throw new InquiryCommunicationServiceError('invalid-state', 'The inquiry is already marked as spam.')
          }
          nextPreviousHandlingStatus = previousHandlingStatus
          nextHandlingStatus = 'spam'
          nextLifecycle = 'closed'
          eventType = 'marked-spam'
          fromValue = `${previousHandlingStatus}:${previousLifecycle}`
          toValue = 'spam:closed'
          reason = input.reason
          break
        case 'remove-spam':
          if (previousHandlingStatus !== 'spam') {
            throw new InquiryCommunicationServiceError('invalid-state', 'The inquiry is not marked as spam.')
          }
          nextHandlingStatus = nextPreviousHandlingStatus || 'submitted'
          nextPreviousHandlingStatus = null
          nextLifecycle = 'closed'
          eventType = 'spam-removed'
          fromValue = 'spam:closed'
          toValue = `${nextHandlingStatus}:closed`
          break
      }

      const nextSequence = numberValue(inquiry.activitySequence, 1) + 1
      const current = await updateInquiry(req, inquiry, {
        activitySequence: nextSequence,
        ...(eventType === 'marked-spam'
          ? {
              clinicUnreadEpoch: numberValue(inquiry.clinicUnreadEpoch) + 1,
              clinicUnreadFloor: numberValue(inquiry.clinicNotificationSequence, 1),
            }
          : {}),
        handlingStatus: nextHandlingStatus,
        lastActivityAt: new Date().toISOString(),
        lifecycle: nextLifecycle,
        previousHandlingStatus: nextPreviousHandlingStatus,
        revision: numberValue(inquiry.revision) + 1,
      })
      await createAuditEvent(req, current, actor, eventType, nextSequence, {
        fromValue,
        ...(reason ? { reason } : {}),
        targetId: String(current.id),
        targetType: 'inquiry',
        toValue,
      })
      return current
    })
  } catch (error: unknown) {
    throw await withActorSafeCurrent(req, input.inquiryId, initialActor, error)
  }

  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  return { inquiry: await buildClinicDetail(req, updatedInquiry, actor), replayed: false }
}

const parsedActivityId = (value: string): { id: RelationId; kind: 'event' | 'message' | 'note' } | null => {
  const match = /^(event|message|note):(.+)$/u.exec(value)
  if (!match?.[1] || !match[2]) return null
  return { id: payloadId(match[2]), kind: match[1] as 'event' | 'message' | 'note' }
}

const visibleActivitySequence = async (
  req: PayloadRequest,
  inquiry: StoredRecord,
  actor: InquiryActor,
  value: string,
): Promise<number> => {
  const parsed = parsedActivityId(value)
  if (!parsed || (actor.kind === 'patient' && parsed.kind !== 'message')) {
    throw new InquiryCommunicationServiceError('invalid-input', 'The read activity is not visible.')
  }
  const collection =
    parsed.kind === 'message'
      ? 'inquiryMessages'
      : parsed.kind === 'note'
        ? 'inquiryInternalNotes'
        : 'inquiryAuditEvents'
  const record = await findOne(req, collection, {
    and: [{ id: { equals: parsed.id } }, { inquiry: { equals: inquiry.id } }],
  })
  if (!record) throw new InquiryCommunicationServiceError('invalid-input', 'The read activity is not visible.')
  if (
    parsed.kind === 'event' &&
    !['handling-status-changed', 'closed', 'reopened', 'marked-spam', 'spam-removed'].includes(text(record.eventType))
  ) {
    throw new InquiryCommunicationServiceError('invalid-input', 'The read activity is not visible.')
  }
  const sequence = numberValue(
    actor.kind === 'patient' ? record.externalSequence : record.clinicNotificationSequence,
    -1,
  )
  const maximum = numberValue(actor.kind === 'patient' ? inquiry.externalSequence : inquiry.clinicNotificationSequence)
  if (sequence < 0 || sequence > maximum) {
    throw new InquiryCommunicationServiceError('invalid-input', 'The read activity is not visible.')
  }
  return sequence
}

const updateInquiryReadPosition = async <Clinic extends PatientInquiryClinicDTO>(
  req: PayloadRequest,
  rawInput: InquiryReadPositionInput,
  requiredActor: InquiryActor['kind'],
  projectDetail: InquiryDetailProjection<Clinic>,
): Promise<InquiryMutationResultDTO<Clinic>> => {
  const parsed = inquiryReadPositionInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The read input is invalid.')
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  if (initialActor.kind !== requiredActor) {
    throw new InquiryCommunicationServiceError('access-denied', `A ${requiredActor} participant is required.`)
  }
  if (input.mode === 'unread' && (requiredActor !== 'clinic' || input.activityId)) {
    throw new InquiryCommunicationServiceError('invalid-input', 'This inquiry cannot be marked unread.')
  }
  if (input.mode === 'read' && requiredActor === 'patient' && !input.activityId) {
    throw new InquiryCommunicationServiceError(
      'invalid-input',
      'Patients can only mark a visibly loaded external activity as read.',
    )
  }

  const inquiry = await runRetryableActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
    const actor = await resolveCurrentActor(req)
    if (actor.kind !== requiredActor || actor.key !== initialActor.key) {
      throw new InquiryCommunicationServiceError('access-denied', 'The inquiry participant changed.')
    }
    const current = await readAuthorizedInquiry(req, input.inquiryId, actor)
    await assertOperationalInquiry(req, current)
    const existing = await readPosition(req, current, actor)
    if (input.mode === 'unread') {
      await writeReadPosition(req, current, actor, {
        forcedUnread: true,
        lastReadActivityId: text(existing?.lastReadActivityId) || null,
        lastReadSequence: numberValue(existing?.lastReadSequence),
      })
      return current
    }

    const maximum = numberValue(
      actor.kind === 'patient' ? current.externalSequence : current.clinicNotificationSequence,
    )
    const target = input.activityId ? await visibleActivitySequence(req, current, actor, input.activityId) : maximum
    const existingSequence = numberValue(existing?.lastReadSequence)
    await writeReadPosition(req, current, actor, {
      forcedUnread: false,
      lastReadActivityId:
        target < existingSequence
          ? text(existing?.lastReadActivityId) || null
          : (input.activityId ?? (target === existingSequence ? text(existing?.lastReadActivityId) || null : null)),
      lastReadSequence: Math.max(existingSequence, target),
    })
    return current
  })
  const actor = await resolveCurrentActor(req)
  return { inquiry: await projectDetail(req, inquiry, actor), replayed: false }
}

export const updateClinicInquiryReadPosition = (
  req: PayloadRequest,
  input: InquiryReadPositionInput,
): Promise<InquiryMutationResultDTO> => updateInquiryReadPosition(req, input, 'clinic', buildClinicMutationDetail)

export const updatePatientInquiryReadPosition = (req: PayloadRequest, input: InquiryReadPositionInput) =>
  updateInquiryReadPosition(req, input, 'patient', buildPatientDetail)

const assertAttachmentOwner = (attachment: StoredRecord, actor: InquiryActor): void => {
  if (text(attachment.actorKey) !== actor.key || text(attachment.ownerKind) !== actor.kind) {
    throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  }
}

const attachmentRecordDTO = (attachment: StoredRecord) => {
  const result = attachmentDTO(attachment)
  if (!result) throw new InquiryCommunicationServiceError('invalid-state', 'The attachment is not verified.')
  return result
}

const attachmentObjectPrefix = (inquiry: StoredRecord, actor: InquiryActor): string =>
  `inquiry-communication/${String(relationId(inquiry.clinic))}/${String(inquiry.id)}/${requestHash(actor.key).slice(0, 24)}`

export const INQUIRY_ATTACHMENT_DRAFT_LIMITS = {
  activePerActor: 10,
  activePerClinic: 100,
  reservationWindowMs: 15 * 60 * 1_000,
  reservationsPerActor: 20,
  reservationsPerClinic: 200,
} as const

const countAttachments = async (req: PayloadRequest, where: Record<string, unknown>): Promise<number> => {
  const result = await req.payload.count({
    collection: 'inquiryAttachments' as never,
    overrideAccess: true,
    req,
    where,
  } as never)
  return result.totalDocs
}

const assertAttachmentDraftCapacity = async (
  req: PayloadRequest,
  actor: InquiryActor,
  clinicId: RelationId,
  nowMs: number,
): Promise<void> => {
  const activeStates = { state: { in: ['draft', 'verified'] } }
  const activeForActor = await countAttachments(req, {
    and: [{ actorKey: { equals: actor.key } }, activeStates],
  })
  if (activeForActor >= INQUIRY_ATTACHMENT_DRAFT_LIMITS.activePerActor) {
    throw new InquiryCommunicationServiceError('rate-limited', 'Too many active attachment drafts.')
  }
  const activeForClinic = await countAttachments(req, {
    and: [{ clinic: { equals: clinicId } }, activeStates],
  })
  if (activeForClinic >= INQUIRY_ATTACHMENT_DRAFT_LIMITS.activePerClinic) {
    throw new InquiryCommunicationServiceError('rate-limited', 'Too many active attachment drafts.')
  }

  const windowStart = new Date(nowMs - INQUIRY_ATTACHMENT_DRAFT_LIMITS.reservationWindowMs).toISOString()
  const recentForActor = await countAttachments(req, {
    and: [{ actorKey: { equals: actor.key } }, { objectCreatedAt: { greater_than_equal: windowStart } }],
  })
  if (recentForActor >= INQUIRY_ATTACHMENT_DRAFT_LIMITS.reservationsPerActor) {
    throw new InquiryCommunicationServiceError('rate-limited', 'Attachment draft rate limit reached.')
  }
  const recentForClinic = await countAttachments(req, {
    and: [{ clinic: { equals: clinicId } }, { objectCreatedAt: { greater_than_equal: windowStart } }],
  })
  if (recentForClinic >= INQUIRY_ATTACHMENT_DRAFT_LIMITS.reservationsPerClinic) {
    throw new InquiryCommunicationServiceError('rate-limited', 'Attachment draft rate limit reached.')
  }
}

export const createAttachmentDraft = async (
  req: PayloadRequest,
  rawInput: AttachmentDraftCreateInput,
  storage: InquiryAttachmentStorageGateway = createS3InquiryAttachmentStorage(),
): Promise<AttachmentDraftDTO> => {
  const parsed = attachmentDraftCreateInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The attachment input is invalid.')
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  const initialInquiry = await readAuthorizedInquiry(req, input.inquiryId, initialActor)
  await assertExternalCommunicationOpen(req, initialInquiry, initialActor)
  const token = randomUUID()
  const draftObjectKey = `${attachmentObjectPrefix(initialInquiry, initialActor)}/draft/${token}`
  const nowMs = Date.now()
  const expiresAt = new Date(nowMs + INQUIRY_ATTACHMENT_UPLOAD_LIFETIME_MS).toISOString()

  let attachment: StoredRecord
  try {
    attachment = await runRetryableActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
      const actor = await resolveCurrentActor(req)
      if (actor.key !== initialActor.key || actor.kind !== initialActor.kind) {
        throw new InquiryCommunicationServiceError('access-denied', 'The inquiry participant changed.')
      }
      const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
      await assertExternalCommunicationOpen(req, inquiry, actor)
      const clinicId = relationId(inquiry.clinic)
      const ownerId = relationId(inquiry.patient)
      if (clinicId === null || ownerId === null) {
        throw new InquiryCommunicationServiceError('invalid-state', 'The inquiry participants are unavailable.')
      }
      const releaseActorCapacityLock = await acquireInquiryCommandLock(
        req,
        `inquiry-attachment-draft-capacity:actor:${actor.key}`,
      )
      const releaseClinicCapacityLock = await acquireInquiryCommandLock(
        req,
        `inquiry-attachment-draft-capacity:clinic:${clinicId}`,
      )
      await assertAttachmentDraftCapacity(req, actor, clinicId, nowMs)
      const created = asRecord(
        await req.payload.create({
          collection: 'inquiryAttachments' as never,
          data: {
            actorKey: actor.key,
            clinic: clinicId,
            declaredMimeType: input.mimeType,
            declaredSizeBytes: input.sizeBytes,
            draftObjectKey,
            expiresAt,
            fileName: input.fileName,
            inquiry: inquiry.id,
            ownerClinicStaff: actor.kind === 'clinic' ? actor.id : null,
            ownerKind: actor.kind,
            ownerPatient: actor.kind === 'patient' ? actor.id : null,
            objectCreatedAt: new Date(nowMs).toISOString(),
            patient: ownerId,
            state: 'draft',
          },
          depth: 0,
          overrideAccess: true,
          req,
        } as never),
      )
      await createAuditEvent(
        req,
        inquiry,
        actor,
        'attachment-draft-created',
        numberValue(inquiry.activitySequence, 1),
        {
          targetId: String(created.id),
          targetType: 'attachment',
        },
      )
      await releaseClinicCapacityLock()
      await releaseActorCapacityLock()
      return created
    })
  } catch (error: unknown) {
    if (
      error instanceof InquiryCommunicationServiceError &&
      error.kind === 'conflict' &&
      error.message === 'The inquiry changed concurrently.'
    ) {
      throw new InquiryCommunicationServiceError('rate-limited', 'Attachment draft capacity is temporarily busy.')
    }
    throw error
  }

  let upload: AttachmentDraftDTO['upload']
  try {
    upload = await storage.createUpload({
      draftObjectKey,
      expiresAt,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
    })
    if (Object.keys(upload.headers).some((key) => key.toLowerCase() === 'content-length')) {
      throw new InquiryCommunicationServiceError(
        'unavailable',
        'Attachment storage returned a forbidden browser header.',
      )
    }
  } catch (error: unknown) {
    try {
      await discardAttachmentDraft(req, { draftId: String(attachment.id), inquiryId: input.inquiryId })
      await cleanupDiscardedAttachment(req, { attachmentId: String(attachment.id) }, storage)
    } catch {
      req.payload.logger.error(
        { attachmentId: String(attachment.id), event: 'inquiry_attachment_reservation_cleanup_failed' },
        'Failed attachment upload reservation could not be released',
      )
    }
    throw error instanceof InquiryCommunicationServiceError ? error : mapStorageError(error)
  }

  return { draftId: String(attachment.id), expiresAt, upload }
}

const readOwnedAttachment = async (
  req: PayloadRequest,
  input: AttachmentDraftMutationInput,
  actor: InquiryActor,
): Promise<{ attachment: StoredRecord; inquiry: StoredRecord }> => {
  const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
  const attachment = await findOne(req, 'inquiryAttachments', {
    and: [
      { id: { equals: payloadId(input.draftId) } },
      { inquiry: { equals: inquiry.id } },
      { clinic: { equals: relationId(inquiry.clinic) } },
    ],
  })
  if (!attachment) throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  assertAttachmentOwner(attachment, actor)
  return { attachment, inquiry }
}

const ATTACHMENT_SWEEP_AGE_MS = 24 * 60 * 60 * 1_000

const cleanupAvailableAttachment = async (
  req: PayloadRequest,
  input: { attachmentId: string },
  storage: InquiryAttachmentStorageGateway,
  state: 'discarded' | 'finalized',
): Promise<boolean> => {
  const clinicActor = req.user?.collection === 'clinicStaff' ? await resolveCurrentActor(req) : null
  const where: Where = {
    and: [
      { id: { equals: payloadId(input.attachmentId) } },
      ...(clinicActor?.kind === 'clinic' ? [{ clinic: { equals: clinicActor.clinicId } }] : []),
      { contentState: { equals: 'available' } },
      ...(state === 'discarded'
        ? [{ state: { equals: 'discarded' } }, { cleanupCompletedAt: { exists: false } }]
        : [{ state: { in: ['verified', 'bound'] } }, { draftCleanupCompletedAt: { exists: false } }]),
    ],
  }
  const attachment = await findOne(req, 'inquiryAttachments', where)
  if (!attachment) return true
  const inquiryId = relationId(attachment.inquiry)
  if (inquiryId === null) return false

  try {
    return await runCommandTransaction(
      req,
      async () => {
        const releaseLock = await acquireInquiryCommandLock(req, `retention:${inquiryId}`)
        try {
          const current = await findOne(req, 'inquiryAttachments', where)
          if (!current) return true
          const draftObjectKey = text(current.draftObjectKey)
          if (!draftObjectKey) return false
          const keys = [draftObjectKey]
          const readyObjectKey = text(current.readyObjectKey)
          if (state === 'discarded' && readyObjectKey) keys.push(readyObjectKey)

          const now = Date.now()
          await storage.deleteObjects(keys)
          const finalCleanup =
            Date.parse(text(current.expiresAt)) <= now &&
            Date.parse(text(current.objectCreatedAt)) <= now - ATTACHMENT_SWEEP_AGE_MS
          if (!finalCleanup) return false

          const cleanedAt = new Date(now).toISOString()
          await req.payload.update({
            collection: 'inquiryAttachments' as never,
            data: {
              ...(state === 'discarded' ? { cleanupCompletedAt: cleanedAt } : {}),
              draftCleanupCompletedAt: current.draftCleanupCompletedAt ?? cleanedAt,
            },
            depth: 0,
            id: current.id,
            overrideAccess: true,
            req,
          } as never)
          return true
        } finally {
          await releaseLock()
        }
      },
      1,
      'read committed',
    )
  } catch {
    req.payload.logger.error(
      {
        attachmentId: String(attachment.id),
        event: state === 'discarded' ? 'inquiry_attachment.cleanup_failed' : 'inquiry_attachment.draft_cleanup_failed',
      },
      'Inquiry attachment cleanup failed',
    )
    return false
  }
}

const cleanupFinalizedAttachmentDraft = (
  req: PayloadRequest,
  input: { attachmentId: string },
  storage: InquiryAttachmentStorageGateway,
): Promise<boolean> => cleanupAvailableAttachment(req, input, storage, 'finalized')

export const finalizeAttachmentDraft = async (
  req: PayloadRequest,
  rawInput: AttachmentDraftMutationInput,
  storage: InquiryAttachmentStorageGateway = createS3InquiryAttachmentStorage(),
): Promise<AttachmentFinalizeDTO> => {
  const parsed = attachmentDraftMutationInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The attachment input is invalid.')
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  const reserved = await runActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
    const actor = await resolveCurrentActor(req)
    if (actor.key !== initialActor.key || actor.kind !== initialActor.kind) {
      throw new InquiryCommunicationServiceError('access-denied', 'The inquiry participant changed.')
    }
    const current = await readOwnedAttachment(req, input, actor)
    await assertExternalCommunicationOpen(req, current.inquiry, actor)
    if (current.attachment.state === 'verified' || current.attachment.state === 'bound') {
      return { attachment: current.attachment, readyObjectKey: text(current.attachment.readyObjectKey) }
    }
    const expiresAtMs = Date.parse(text(current.attachment.expiresAt))
    if (current.attachment.state !== 'draft' || !Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
      throw new InquiryCommunicationServiceError('invalid-state', 'The attachment draft is not available.')
    }
    const existingReadyObjectKey = text(current.attachment.readyObjectKey)
    if (existingReadyObjectKey) {
      return { attachment: current.attachment, readyObjectKey: existingReadyObjectKey }
    }
    const readyObjectKey = `${attachmentObjectPrefix(current.inquiry, actor)}/ready/${randomUUID()}`
    const attachment = asRecord(
      await req.payload.update({
        collection: 'inquiryAttachments' as never,
        data: { readyObjectKey },
        depth: 0,
        id: current.attachment.id,
        overrideAccess: true,
        req,
      } as never),
    )
    return { attachment, readyObjectKey }
  })
  if (reserved.attachment.state === 'verified' || reserved.attachment.state === 'bound') {
    await cleanupFinalizedAttachmentDraft(req, { attachmentId: String(reserved.attachment.id) }, storage)
    return { attachment: attachmentRecordDTO(reserved.attachment) }
  }

  let sealed
  try {
    sealed = await storage.sealDraft({
      declaredMimeType: text(reserved.attachment.declaredMimeType) as InquiryAttachmentMimeType,
      declaredSizeBytes: numberValue(reserved.attachment.declaredSizeBytes),
      draftObjectKey: text(reserved.attachment.draftObjectKey),
      readyObjectKey: reserved.readyObjectKey,
    })
  } catch (error: unknown) {
    const replay = await readOwnedAttachment(req, input, initialActor).catch(() => null)
    if (replay?.attachment.state === 'verified' || replay?.attachment.state === 'bound') {
      await cleanupFinalizedAttachmentDraft(req, { attachmentId: String(replay.attachment.id) }, storage)
      return { attachment: attachmentRecordDTO(replay.attachment) }
    }
    throw mapStorageError(error)
  }

  try {
    const attachment = await runActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
      const actor = await resolveCurrentActor(req)
      if (actor.key !== initialActor.key || actor.kind !== initialActor.kind) {
        throw new InquiryCommunicationServiceError('access-denied', 'The inquiry participant changed.')
      }
      const current = await readOwnedAttachment(req, input, actor)
      await assertExternalCommunicationOpen(req, current.inquiry, actor)
      if (current.attachment.state === 'verified' || current.attachment.state === 'bound') {
        if (text(current.attachment.readyObjectKey) !== sealed.readyObjectKey) {
          throw new InquiryCommunicationServiceError('invalid-state', 'The sealed attachment identity changed.')
        }
        return current.attachment
      }
      if (current.attachment.state !== 'draft') {
        throw new InquiryCommunicationServiceError('invalid-state', 'The attachment draft is not available.')
      }
      if (text(current.attachment.readyObjectKey) !== sealed.readyObjectKey) {
        throw new InquiryCommunicationServiceError('invalid-state', 'The sealed attachment identity changed.')
      }
      const verified = asRecord(
        await req.payload.update({
          collection: 'inquiryAttachments' as never,
          data: {
            state: 'verified',
            verifiedMimeType: sealed.mimeType,
            verifiedSizeBytes: sealed.sizeBytes,
          },
          depth: 0,
          id: current.attachment.id,
          overrideAccess: true,
          req,
        } as never),
      )
      await createAuditEvent(
        req,
        current.inquiry,
        actor,
        'attachment-finalized',
        numberValue(current.inquiry.activitySequence, 1),
        { targetId: String(verified.id), targetType: 'attachment' },
      )
      return verified
    })
    await cleanupFinalizedAttachmentDraft(req, { attachmentId: String(attachment.id) }, storage)
    return { attachment: attachmentRecordDTO(attachment) }
  } catch (error: unknown) {
    const recovery = await readOwnedAttachment(req, input, initialActor).catch(() => null)
    if (
      recovery &&
      (recovery.attachment.state === 'verified' || recovery.attachment.state === 'bound') &&
      text(recovery.attachment.readyObjectKey) === sealed.readyObjectKey
    ) {
      await cleanupFinalizedAttachmentDraft(req, { attachmentId: String(recovery.attachment.id) }, storage)
      return { attachment: attachmentRecordDTO(recovery.attachment) }
    }
    try {
      await storage.deleteObjects([sealed.readyObjectKey])
    } catch {
      req.payload.logger.error(
        { attachmentId: String(reserved.attachment.id), event: 'inquiry_attachment.ready_cleanup_failed' },
        'Uncommitted inquiry attachment ready cleanup failed',
      )
    }
    throw error
  }
}

export type AttachmentDiscardResult = { attachmentId: string; discarded: true }

export const discardAttachmentDraft = async (
  req: PayloadRequest,
  rawInput: AttachmentDraftMutationInput,
): Promise<AttachmentDiscardResult> => {
  const parsed = attachmentDraftMutationInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The attachment input is invalid.')
  const input = parsed.data
  const initialActor = await resolveCurrentActor(req)
  const attachment = await runActorInquiryCommand(req, input.inquiryId, initialActor, async () => {
    const actor = await resolveCurrentActor(req)
    if (actor.key !== initialActor.key || actor.kind !== initialActor.kind) {
      throw new InquiryCommunicationServiceError('access-denied', 'The inquiry participant changed.')
    }
    const current = await readOwnedAttachment(req, input, actor)
    await assertOperationalInquiry(req, current.inquiry)
    if (current.attachment.state === 'discarded') return current.attachment
    if (current.attachment.state === 'bound') {
      throw new InquiryCommunicationServiceError('invalid-state', 'A message attachment cannot be discarded.')
    }
    const discarded = asRecord(
      await req.payload.update({
        collection: 'inquiryAttachments' as never,
        data: { state: 'discarded' },
        depth: 0,
        id: current.attachment.id,
        overrideAccess: true,
        req,
      } as never),
    )
    await createAuditEvent(
      req,
      current.inquiry,
      actor,
      'attachment-discarded',
      numberValue(current.inquiry.activitySequence, 1),
      { targetId: String(discarded.id), targetType: 'attachment' },
    )
    return discarded
  })
  return { attachmentId: String(attachment.id), discarded: true }
}

export const cleanupDiscardedAttachment = (
  req: PayloadRequest,
  input: { attachmentId: string },
  storage: InquiryAttachmentStorageGateway = createS3InquiryAttachmentStorage(),
): Promise<boolean> => cleanupAvailableAttachment(req, input, storage, 'discarded')

export const sweepExpiredAttachmentDrafts = async (
  req: PayloadRequest,
  storage: InquiryAttachmentStorageGateway = createS3InquiryAttachmentStorage(),
): Promise<{ cleaned: number; examined: number }> => {
  const clinicActor = req.user?.collection === 'clinicStaff' ? await resolveCurrentActor(req) : null
  const cutoff = new Date(Date.now() - ATTACHMENT_SWEEP_AGE_MS).toISOString()
  const candidates = await findMany(
    req,
    'inquiryAttachments',
    {
      and: [
        ...(clinicActor?.kind === 'clinic' ? [{ clinic: { equals: clinicActor.clinicId } }] : []),
        { contentState: { equals: 'available' } },
        { objectCreatedAt: { less_than: cutoff } },
        {
          or: [
            {
              and: [{ state: { in: ['draft', 'verified', 'discarded'] } }, { cleanupCompletedAt: { exists: false } }],
            },
            {
              and: [{ state: { equals: 'bound' } }, { draftCleanupCompletedAt: { exists: false } }],
            },
          ],
        },
      ],
    },
    { limit: 50, sort: 'createdAt' },
  )
  let cleaned = 0
  for (const candidate of candidates) {
    if (candidate.state === 'bound') {
      if (await cleanupFinalizedAttachmentDraft(req, { attachmentId: String(candidate.id) }, storage)) cleaned += 1
      continue
    }
    let attachment = candidate
    if (candidate.state === 'draft' || candidate.state === 'verified') {
      const claimed = await runCommandTransaction(req, async () => {
        const current = await findOne(req, 'inquiryAttachments', { id: { equals: candidate.id } })
        if (
          !current ||
          current.contentState !== 'available' ||
          (current.state !== 'draft' && current.state !== 'verified')
        )
          return null
        const inquiryId = relationId(current.inquiry)
        if (inquiryId === null) return null
        const inquiry = await findOne(req, 'patientClinicInquiries', { id: { equals: inquiryId } })
        if (!inquiry || !isOperationalInquiry(inquiry)) return null
        const discarded = asRecord(
          await req.payload.update({
            collection: 'inquiryAttachments' as never,
            data: { state: 'discarded' },
            depth: 0,
            id: current.id,
            overrideAccess: true,
            req,
          } as never),
        )
        await createAuditEvent(
          req,
          inquiry,
          { id: 'system', kind: 'system' },
          'attachment-discarded',
          numberValue(inquiry.activitySequence, 1),
          { reason: 'expired-unbound-attachment', targetId: String(discarded.id), targetType: 'attachment' },
        )
        return discarded
      })
      if (!claimed) continue
      attachment = claimed
    }
    if (await cleanupDiscardedAttachment(req, { attachmentId: String(attachment.id) }, storage)) cleaned += 1
  }
  return { cleaned, examined: candidates.length }
}

export const readAttachmentAccess = async (
  req: PayloadRequest,
  input: { attachmentId: string; mode: 'download' | 'preview' },
  storage: InquiryAttachmentStorageGateway = createS3InquiryAttachmentStorage(),
) => {
  const actor = await resolveCurrentActor(req)
  const attachment = await findOne(req, 'inquiryAttachments', {
    and: [
      { id: { equals: payloadId(input.attachmentId) } },
      { state: { equals: 'bound' } },
      ...(actor.kind === 'clinic' ? [{ clinic: { equals: actor.clinicId } }] : []),
    ],
  })
  if (!attachment) throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  const inquiryId = relationId(attachment.inquiry)
  if (inquiryId === null) throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  const inquiry = await readAuthorizedInquiry(req, String(inquiryId), actor)
  if (String(relationId(attachment.clinic)) !== String(relationId(inquiry.clinic))) {
    throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  }
  const tombstones = await readInquiryHardDeleteTombstones(req, inquiryId)
  if (
    isInquiryContentHardDeleted(tombstones, {
      contentState: attachment.contentState,
      inquiryId,
      targetId: attachment.id,
      targetType: 'attachment',
    })
  ) {
    throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  }
  const moderationState = await readInquiryModerationState(req, inquiryId, actor)
  const boundMessageId = relationId(attachment.boundMessage)
  const boundMessage =
    boundMessageId === null
      ? null
      : await findOne(req, 'inquiryMessages', {
          and: [
            { id: { equals: boundMessageId } },
            { inquiry: { equals: inquiryId } },
            { clinic: { equals: relationId(inquiry.clinic) } },
            { attachment: { equals: attachment.id } },
          ],
        })
  if (!boundMessage) throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  if (
    moderationState.restrictedAttachmentIds.has(String(attachment.id)) ||
    (boundMessageId !== null && moderationState.restrictedMessageIds.has(String(boundMessageId)))
  ) {
    throw new InquiryCommunicationServiceError('not-found', 'The attachment does not exist.')
  }
  const sealed = sealedAttachmentArgs(attachment)
  try {
    await storage.verifySealed(sealed)
    return await storage.createReadAccess({
      disposition: input.mode === 'preview' ? 'inline' : 'attachment',
      fileName: text(attachment.fileName),
      mimeType: sealed.expectedMimeType,
      readyObjectKey: sealed.readyObjectKey,
    })
  } catch (error: unknown) {
    throw mapStorageError(error)
  }
}

export const revealClinicInquiryContact = async (
  req: PayloadRequest,
  input: { inquiryId: string },
): Promise<InquiryContactRevealDTO> => {
  if (req.context?.inquiryContactReauthorized !== true) {
    throw new InquiryCommunicationServiceError(
      'reauthentication-required',
      'Recent reauthentication is required to reveal spam contact details.',
    )
  }
  const actor = await resolveCurrentActor(req)
  if (actor.kind !== 'clinic') throw new InquiryCommunicationServiceError('access-denied', 'Clinic access is required.')
  const inquiry = await readAuthorizedInquiry(req, input.inquiryId, actor)
  if (!isOperationalInquiry(inquiry)) {
    throw new InquiryCommunicationServiceError(
      'invalid-state',
      'This legacy inquiry is awaiting the communication cutover.',
      await buildClinicDetail(req, inquiry, actor),
    )
  }
  if (text(inquiry.handlingStatus) !== 'spam') {
    throw new InquiryCommunicationServiceError('invalid-state', 'Contact reveal is only available for spam inquiries.')
  }
  await runActorInquiryCommand(req, input.inquiryId, actor, async () => {
    const currentActor = await resolveCurrentActor(req)
    if (currentActor.kind !== 'clinic' || currentActor.key !== actor.key) {
      throw new InquiryCommunicationServiceError('access-denied', 'The clinic participant changed.')
    }
    const current = await readAuthorizedInquiry(req, input.inquiryId, currentActor)
    await assertOperationalInquiry(req, current)
    if (text(current.handlingStatus) !== 'spam') {
      throw new InquiryCommunicationServiceError(
        'invalid-state',
        'Contact reveal is only available for spam inquiries.',
      )
    }
    await createAuditEvent(req, current, currentActor, 'contact-revealed', numberValue(current.activitySequence, 1), {
      targetId: String(current.id),
      targetType: 'inquiry-contact',
    })
  })
  return {
    contact: { email: text(inquiry.email), mode: 'full', phoneNumber: text(inquiry.phoneNumber) },
    inquiryId: String(inquiry.id),
  }
}

export const readPatientInquiryDetail = async (
  req: PayloadRequest,
  input: { inquiryId: string },
): Promise<PatientInquiryDetailDTO> => {
  const ownerId = patientId(req)
  const inquiry = await findOne(req, 'patientClinicInquiries', {
    and: [
      { id: { equals: payloadId(input.inquiryId) } },
      { patient: { equals: ownerId } },
      { retentionState: { equals: 'available' } },
    ],
  })
  if (!inquiry) throw new InquiryCommunicationServiceError('not-found', 'The inquiry does not exist.')
  return buildPatientDetail(req, inquiry)
}

export const readPatientInquiryDetailResult = async (
  req: PayloadRequest,
  rawInput: InquiryDetailInput,
): Promise<InquiryDetailResultDTO<PatientInquiryClinicDTO>> => {
  const parsed = inquiryDetailInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The detail input is invalid.')
  const input = parsed.data
  const inquiry = await readPatientInquiryDetail(req, { inquiryId: input.inquiryId })
  const changeCursor = detailChangeCursor(inquiry)
  return {
    changeCursor,
    inquiry,
    unchanged: input.knownChangeCursor === changeCursor,
  }
}

function resolveCreationConsentText(input: VerifiedInquiryCreateInput, kind: 'direct' | 'preparation'): string {
  const locale = input.journeyLocale ?? 'en'
  if (input.consentEvidence === undefined) return legacyInquiryConsentText(locale)
  const displayedText = readInquiryConsentEvidence({ clinicId: input.clinicId, locale, kind }, input.consentEvidence)
  if (displayedText === null) {
    throw new InquiryCommunicationServiceError('invalid-input', 'The inquiry consent evidence is invalid.')
  }
  return displayedText
}

const createPatientInquiryInCommand = async (
  req: PayloadRequest,
  input: VerifiedInquiryCreateInput,
  consent?: { acceptedAt: string; text: string },
): Promise<StoredRecord> => {
  const ownerId = patientId(req)
  const ownerActorKey = actorKey(req)
  const now = new Date().toISOString()
  const policy = await resolveActiveInquiryRetentionPolicy(req, new Date(now))
  await prepareClinicNotificationCapture(req)
  const replay = await findCreationReplay(req, ownerId, input)
  if (replay) return replay
  const consentText = consent?.text ?? resolveCreationConsentText(input, 'direct')
  await validateInquiryTarget(req, input)

  const patient = await readPatient(req, ownerId)
  const firstName = text(patient.firstName).trim()
  const lastName = text(patient.lastName).trim()
  const email = text(patient.email).trim().toLowerCase()
  if (!firstName || !lastName || !email) {
    throw new InquiryCommunicationServiceError('invalid-state', 'The patient account identity is incomplete.')
  }

  let phoneNumber = text(patient.phoneNumber).trim()
  if (!phoneNumber) {
    if (!input.phoneNumber) {
      throw new InquiryCommunicationServiceError('invalid-input', 'A patient account phone number is required.')
    }
    const updatedPatient = asRecord(
      await req.payload.update({
        collection: 'patients',
        data: { phoneNumber: input.phoneNumber },
        depth: 0,
        id: ownerId,
        overrideAccess: true,
        req,
      } as never),
    )
    phoneNumber = text(updatedPatient.phoneNumber).trim()
  }

  const created = asRecord(
    await req.payload.create({
      collection: 'patientClinicInquiries',
      context: { inquiryCommunicationCommand: true },
      data: {
        activitySequence: 1,
        clinic: payloadId(input.clinicId),
        clinicNotificationSequence: 1,
        clinicUnreadEpoch: 0,
        clinicUnreadFloor: 0,
        consent: {
          accepted: true,
          acceptedAt: consent?.acceptedAt ?? now,
          text: consentText,
        },
        creationActorKey: ownerActorKey,
        creationIdempotencyKey: input.idempotencyKey,
        creationRequestHash: verifiedInquiryRequestHash(input),
        journeyLocale: input.journeyLocale,
        doctor: input.doctorId ? payloadId(input.doctorId) : null,
        email,
        externalSequence: 0,
        fullName: `${firstName} ${lastName}`,
        handlingStatus: 'submitted',
        lastActivityAt: now,
        lifecycle: 'open',
        message: input.message,
        patient: ownerId,
        phoneNumber,
        preferredContactWindow: input.preferredContactWindow ?? null,
        retentionPolicyVersion: policy.version,
        retentionReviewBasisAt: now,
        retentionReviewDueAt: communicationReviewDueAt(now, policy.communicationReviewMonths),
        retentionState: 'available',
        revision: 0,
        status: 'submitted',
        treatment: input.treatmentId ? payloadId(input.treatmentId) : null,
        treatmentTimeline: input.treatmentTimeline ?? null,
      },
      depth: 0,
      overrideAccess: true,
      req,
    } as never),
  )

  await req.payload.create({
    collection: 'inquiryConversations' as never,
    data: {
      actorKey: ownerActorKey,
      clinic: payloadId(input.clinicId),
      inquiry: created.id,
      patient: ownerId,
    },
    depth: 0,
    overrideAccess: true,
    req,
  } as never)
  await req.payload.create({
    collection: 'inquiryReadPositions' as never,
    data: {
      clinic: payloadId(input.clinicId),
      forcedUnread: false,
      forcedUnreadEpoch: 0,
      inquiry: created.id,
      lastReadSequence: 0,
      readerKey: ownerActorKey,
      readerKind: 'patient',
      readerPatient: ownerId,
    },
    depth: 0,
    overrideAccess: true,
    req,
  } as never)
  const originalAudit = await req.payload.create({
    collection: 'inquiryAuditEvents' as never,
    data: {
      actorId: String(ownerId),
      actorKind: 'patient',
      clinic: payloadId(input.clinicId),
      clinicNotificationSequence: 1,
      eventType: 'inquiry-created',
      inquiry: created.id,
      sequence: 1,
      targetId: String(created.id),
      targetType: 'inquiry',
    },
    depth: 0,
    overrideAccess: true,
    req,
  } as never)
  await captureClinicNotificationOccurrence(req, {
    clinicId: payloadId(input.clinicId),
    occurredAt: text(asRecord(originalAudit).createdAt),
    member: {
      schemaVersion: 1,
      eventType: 'inquiry_created',
      sourceRecord: { kind: 'inquiry', id: String(created.id) },
      sourceOccurrence: { kind: 'inquiry_audit', id: String(originalAudit.id) },
    },
  })
  return created
}

export const createVerifiedPatientInquiry = async (
  req: PayloadRequest,
  rawInput: VerifiedInquiryCreateInput,
): Promise<InquiryMutationResultDTO<PatientInquiryClinicDTO> & { replayed: boolean }> => {
  const parsed = verifiedInquiryCreateInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The inquiry input is invalid.')
  const input = parsed.data
  const ownerId = patientId(req)
  const existing = await findCreationReplay(req, ownerId, input)
  if (existing) return { inquiry: await buildPatientDetail(req, existing), replayed: true }

  try {
    const inquiry = await runRetryableCommand(req, async () => {
      return createPatientInquiryInCommand(req, input)
    })

    return { inquiry: await buildPatientDetail(req, inquiry), replayed: false }
  } catch (error: unknown) {
    if (!duplicateConstraint(error)) throw error
    const replay = await findCreationReplay(req, ownerId, input)
    if (!replay) throw new InquiryCommunicationServiceError('conflict', 'The inquiry could not be created safely.')
    return { inquiry: await buildPatientDetail(req, replay), replayed: true }
  }
}

const GUEST_INQUIRY_DUPLICATE_WINDOW_MS = 15 * 60 * 1_000
const guestInquiryRequestHash = (input: GuestInquiryCreateInput): string =>
  requestHash({
    clinicId: input.clinicId,
    doctorId: input.doctorId ?? null,
    email: input.email,
    fullName: input.fullName,
    message: input.message,
    phoneNumber: input.phoneNumber,
    preferredContactWindow: input.preferredContactWindow ?? null,
    treatmentId: input.treatmentId ?? null,
    treatmentTimeline: input.treatmentTimeline ?? null,
  })

const findGuestInquiryReplay = async (
  req: PayloadRequest,
  guestActorKey: string,
  hash: string,
  nowMs: number,
): Promise<StoredRecord | null> => {
  const [candidate] = await findMany(
    req,
    'patientClinicInquiries',
    {
      and: [
        { creationActorKey: { equals: guestActorKey } },
        { creationRequestHash: { equals: hash } },
        { patient: { exists: false } },
      ],
    },
    { limit: 1, sort: '-createdAt' },
  )
  if (!candidate) return null
  const createdAt = Date.parse(text(candidate.createdAt))
  return Number.isFinite(createdAt) && nowMs - createdAt <= GUEST_INQUIRY_DUPLICATE_WINDOW_MS ? candidate : null
}

const runRetryableCommand = async <Result>(
  req: PayloadRequest,
  command: () => Promise<Result>,
  retryPreparationLockConflict = false,
): Promise<Result> => {
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await runCommandTransaction(req, command, attempt + 1)
    } catch (error: unknown) {
      lastError = error
      if (
        !(
          (error instanceof InquiryCommunicationServiceError &&
            error.kind === 'conflict' &&
            error.message === 'The inquiry changed concurrently.') ||
          (retryPreparationLockConflict && duplicateConstraint(error))
        ) ||
        attempt === 2
      ) {
        throw error
      }
    }
  }
  throw lastError
}

export type GuestInquirySubmissionResult = {
  deduped: boolean
  id: string
  status: 'submitted'
}

export const submitGuestClinicInquiry = async (
  req: PayloadRequest,
  rawInput: GuestInquiryCreateInput,
): Promise<GuestInquirySubmissionResult> => {
  const parsed = guestInquiryCreateInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The inquiry input is invalid.')
  const input = parsed.data
  const hash = guestInquiryRequestHash(input)
  const guestActorKey = `guest:${hash}`
  const nowMs = Date.now()

  const result = await runRetryableCommand(req, async () => {
    await prepareClinicNotificationCapture(req)
    const replay = await findGuestInquiryReplay(req, guestActorKey, hash, nowMs)
    if (replay) return { deduped: true, inquiry: replay }
    await validateInquiryTarget(req, input)

    const now = new Date(nowMs).toISOString()
    const policy = await resolveActiveInquiryRetentionPolicy(req, new Date(now))
    const inquiry = asRecord(
      await req.payload.create({
        collection: 'patientClinicInquiries',
        context: { inquiryCommunicationCommand: true },
        data: {
          activitySequence: 1,
          clinic: input.clinicId,
          clinicNotificationSequence: 1,
          clinicUnreadEpoch: 0,
          clinicUnreadFloor: 0,
          consent: { accepted: true, acceptedAt: now, text: legacyInquiryConsentText() },
          creationActorKey: guestActorKey,
          creationRequestHash: hash,
          doctor: input.doctorId ?? null,
          email: input.email,
          externalSequence: 0,
          fullName: input.fullName,
          handlingStatus: 'submitted',
          lastActivityAt: now,
          lifecycle: 'open',
          message: input.message,
          phoneNumber: input.phoneNumber,
          preferredContactWindow: input.preferredContactWindow ?? null,
          retentionPolicyVersion: policy.version,
          retentionReviewBasisAt: now,
          retentionReviewDueAt: communicationReviewDueAt(now, policy.communicationReviewMonths),
          retentionState: 'available',
          revision: 0,
          status: 'submitted',
          treatment: input.treatmentId ?? null,
          treatmentTimeline: input.treatmentTimeline ?? null,
        },
        depth: 0,
        overrideAccess: true,
        req,
      } as never),
    )
    const originalAudit = await createAuditEvent(req, inquiry, { id: 'system', kind: 'system' }, 'inquiry-created', 1, {
      targetId: String(inquiry.id),
      targetType: 'inquiry',
    })
    await captureClinicNotificationOccurrence(req, {
      clinicId: input.clinicId,
      occurredAt: text(originalAudit.createdAt),
      member: {
        schemaVersion: 1,
        eventType: 'inquiry_created',
        sourceRecord: { kind: 'inquiry', id: String(inquiry.id) },
        sourceOccurrence: { kind: 'inquiry_audit', id: String(originalAudit.id) },
      },
    })
    return { deduped: false, inquiry }
  })

  return { deduped: result.deduped, id: String(result.inquiry.id), status: 'submitted' }
}

export async function readClinicInquiryNotificationProjection(
  req: PayloadRequest,
  inquiryId: string,
  clinicId?: string,
): Promise<{ visible: false } | { visible: true; displayName?: string }> {
  const actor = await resolveCurrentActor(req, clinicId).catch((error: unknown) => {
    if (error instanceof InquiryCommunicationServiceError && error.kind === 'access-denied') return null
    throw error
  })
  if (!actor || actor.kind !== 'clinic') return { visible: false }
  const inquiry = await findOne(req, 'patientClinicInquiries', { id: { equals: payloadId(inquiryId) } })
  if (!inquiry) return { visible: true }
  if (String(relationId(inquiry.clinic)) !== String(actor.clinicId)) return { visible: false }
  const retention = await effectiveInquiryRetentionState(req, inquiry)
  const moderation = await readInquiryModerationState(req, inquiry.id, actor)
  const displayName =
    retention === 'available' && moderation.moderation.identity.state === 'available'
      ? text(inquiry.fullName).trim()
      : ''
  return { visible: true, ...(displayName ? { displayName } : {}) }
}

const preparationEnvironment = () => resolveTransactionalEmailEnvironment()
const preparationWhere = (binding: string): Where => ({
  and: [{ environment: { equals: preparationEnvironment() } }, { groupBinding: { equals: binding } }],
})
const preparationRecords = (req: PayloadRequest, where: Where, options: { limit?: number; sort?: string } = {}) =>
  withPreparationStorage(req, () => findMany(req, 'inquiryPreparations', where, options))

const visitInquiryPreparations = async (
  req: PayloadRequest,
  where: Where,
  visit: (record: StoredRecord) => Promise<void>,
) => {
  const [last] = await findMany(req, 'inquiryPreparations', where, { limit: 1, sort: '-id' })
  if (!last) return
  let cursor = 0
  while (cursor < Number(last.id)) {
    const records = await findMany(
      req,
      'inquiryPreparations',
      { and: [where, { id: { greater_than: cursor, less_than_equal: Number(last.id) } }] },
      { limit: 100, sort: 'id' },
    )
    if (!records.length) break
    for (const record of records) await visit(record)
    cursor = Number(records.at(-1)!.id)
  }
}

const preparationReceipt = async (
  req: PayloadRequest,
  record: StoredRecord,
  pairsByClinic = new Map<number, ActivePairs>(),
): Promise<PreparationReceipt> => {
  const submitted = relationId(record.submittedInquiry)
  const clinicId = relationId(record.clinic)
  const clinic = clinicId ? await findOne(req, 'clinics', { id: { equals: clinicId } }) : null
  const receipt = {
    reference: text(record.reference),
    authorizedAt: text(record.authorizedAt),
    expiresAt: text(record.expiresAt),
    ...(clinic ? { clinicName: text(clinic.name) } : {}),
    ...(record.firstAttemptAt ? { firstAttemptAt: text(record.firstAttemptAt) } : {}),
    ...(record.lastAttemptKey ? { attemptKey: text(record.lastAttemptKey) } : {}),
  }
  if (submitted) return { ...receipt, status: 'submitted', inquiryId: String(submitted) }
  if (record.patient && !record.passwordEstablishedAt) return { ...receipt, status: 'sign-in-required' }
  if (record.firstAttemptAt && !(record.lastAttemptKey && record.lastAttemptSettledAt))
    return { ...receipt, status: 'outcome-unknown' }

  {
    let pairs: ActivePairs = []
    if (typeof clinicId === 'number' && clinic?.status === 'approved') {
      const current = pairsByClinic.get(clinicId)
      pairs = current ?? (await readClinicPairs({ payload: req.payload, req, clinicIds: [clinicId] })).active
      pairsByClinic.set(clinicId, pairs)
    }
    const field = invalidSelection(pairs, {
      doctorId: relationId(record.doctor) ?? undefined,
      treatmentId: relationId(record.treatment) ?? undefined,
    })
    if (field) return { ...receipt, status: 'selection-invalid', field }
  }
  return { ...receipt, status: record.firstAttemptAt ? 'try-again' : 'saved-not-sent' }
}

export async function preparePatientInquiry(
  req: PayloadRequest,
  binding: string,
  rawInput: unknown,
): Promise<PreparationReceipt> {
  const parsed = preparationInputSchema.safeParse(rawInput)
  if (!parsed.success) throw new InquiryCommunicationServiceError('invalid-input', 'The inquiry input is invalid.')
  const input = parsed.data
  const originAttemptKey = requestHash([preparationEnvironment(), binding, input.idempotencyKey])
  return withPreparationStorage(req, () =>
    runRetryableCommand(req, async () => {
      const replay = await findOne(req, 'inquiryPreparations', { originAttemptKey: { equals: originAttemptKey } })
      if (replay) return preparationReceipt(req, replay)
      const consentText = resolveCreationConsentText(input, 'preparation')
      await validateInquiryTarget(req, input)
      const authorizedAt = new Date().toISOString()
      const [accountContext] = await findMany(
        req,
        'inquiryPreparations',
        {
          and: [
            preparationWhere(binding),
            { email: { equals: input.email } },
            { expiresAt: { greater_than: authorizedAt } },
            { submittedInquiry: { exists: false } },
            { authAction: { exists: true } },
            { subject: { exists: true } },
          ],
        },
        { limit: 1, sort: '-id' },
      )
      const record = asRecord(
        await req.payload.create({
          collection: 'inquiryPreparations',
          overrideAccess: true,
          depth: 0,
          req,
          data: {
            environment: preparationEnvironment(),
            reference: randomUUID(),
            submissionKey: randomUUID(),
            originAttemptKey,
            groupBinding: binding,
            ...(accountContext
              ? {
                  authAction: relationId(accountContext.authAction),
                  subject: text(accountContext.subject),
                  ...(accountContext.passwordEstablishedAt
                    ? { passwordEstablishedAt: text(accountContext.passwordEstablishedAt) }
                    : {}),
                  ...(relationId(accountContext.patient) ? { patient: relationId(accountContext.patient) } : {}),
                }
              : {}),
            authorizedAt,
            expiresAt: new Date(Date.parse(authorizedAt) + PREPARATION_LIFETIME).toISOString(),
            clinic: payloadId(input.clinicId),
            doctor: input.doctorId ? payloadId(input.doctorId) : null,
            treatment: input.treatmentId ? payloadId(input.treatmentId) : null,
            firstName: input.firstName,
            lastName: input.lastName,
            email: input.email,
            phoneNumber: input.phoneNumber,
            message: input.message,
            preferredContactWindow: input.preferredContactWindow,
            treatmentTimeline: input.treatmentTimeline,
            journeyLocale: input.journeyLocale,
            consentText,
          },
        } as never),
      )
      return preparationReceipt(req, record)
    }),
  )
}

export async function readInquiryPreparations(req: PayloadRequest, binding: string, cursor?: number) {
  const records = await preparationRecords(
    req,
    {
      and: [
        preparationWhere(binding),
        { expiresAt: { greater_than: new Date().toISOString() } },
        ...(cursor ? [{ id: { greater_than: cursor } }] : []),
      ],
    },
    { limit: PREPARATION_PAGE_SIZE + 1, sort: 'id' },
  )
  const items = records.slice(0, PREPARATION_PAGE_SIZE)
  const authorized = req.user?.collection === 'patients'
  const preparations: PreparationReceipt[] = []
  const pairsByClinic = new Map<number, ActivePairs>()
  for (const item of items) {
    if (authorized) {
      if (
        String(relationId(item.patient)) !== String(req.user!.id) ||
        item.subject !== (req.user && 'supabaseUserId' in req.user ? req.user.supabaseUserId : null)
      )
        continue
      preparations.push(await preparationReceipt(req, item, pairsByClinic))
    } else if (!item.submittedInquiry)
      preparations.push({
        reference: text(item.reference),
        authorizedAt: text(item.authorizedAt),
        expiresAt: text(item.expiresAt),
        status: 'saved-not-sent',
      })
  }
  return { preparations, nextCursor: records.length > PREPARATION_PAGE_SIZE ? Number(items.at(-1)!.id) : null }
}

export async function bindInquiryPreparationAccountAction(
  req: PayloadRequest,
  input: { binding: string; actionId: number; subject: string; email: string; actionCreatedAt: string },
) {
  return withPreparationStorage(req, () =>
    runRetryableCommand(req, async () => {
      await visitInquiryPreparations(
        req,
        {
          and: [
            preparationWhere(input.binding),
            { email: { equals: input.email } },
            { subject: { exists: false } },
            { authorizedAt: { less_than_equal: input.actionCreatedAt } },
            { expiresAt: { greater_than: new Date().toISOString() } },
          ],
        },
        async (record) => {
          await req.payload.update({
            collection: 'inquiryPreparations',
            id: record.id as number,
            overrideAccess: true,
            req,
            data: { authAction: input.actionId, subject: input.subject },
          } as never)
        },
      )
    }),
  )
}

export async function bindInquiryPreparationPasswordSignIn(
  req: PayloadRequest,
  input: { binding: string; subject: string; patientId: number | string; email: string },
) {
  return withPreparationStorage(req, () =>
    runRetryableCommand(req, async () => {
      await visitInquiryPreparations(
        req,
        {
          and: [
            preparationWhere(input.binding),
            { email: { equals: input.email } },
            { or: [{ subject: { exists: false } }, { subject: { equals: input.subject } }] },
            { expiresAt: { greater_than: new Date().toISOString() } },
          ],
        },
        async (record) => {
          await req.payload.update({
            collection: 'inquiryPreparations',
            id: record.id as number,
            overrideAccess: true,
            req,
            data: { subject: input.subject, patient: input.patientId, passwordEstablishedAt: new Date().toISOString() },
          } as never)
        },
      )
    }),
  )
}

export async function bindInquiryPreparationRegistration(
  req: PayloadRequest,
  input: { binding: string; actionId: number; subject: string; email: string },
) {
  return withPreparationStorage(req, () =>
    runRetryableCommand(req, async () => {
      await visitInquiryPreparations(
        req,
        {
          and: [
            preparationWhere(input.binding),
            { email: { equals: input.email } },
            { expiresAt: { greater_than: new Date().toISOString() } },
            { subject: { exists: false } },
          ],
        },
        async (record) => {
          await req.payload.update({
            collection: 'inquiryPreparations',
            id: record.id as number,
            overrideAccess: true,
            req,
            data: {
              authAction: input.actionId,
              subject: input.subject,
              passwordEstablishedAt: new Date().toISOString(),
            },
          } as never)
        },
      )
    }),
  )
}

export async function completeInquiryPreparationAccount(
  req: PayloadRequest,
  input: { actionId: number; subject: string; patientId: number | string },
): Promise<string | null> {
  return withPreparationStorage(req, () =>
    runRetryableCommand(req, async () => {
      let binding: string | null = null
      await visitInquiryPreparations(
        req,
        {
          and: [
            { environment: { equals: preparationEnvironment() } },
            { authAction: { equals: input.actionId } },
            { subject: { equals: input.subject } },
            { expiresAt: { greater_than: new Date().toISOString() } },
          ],
        },
        async (record) => {
          binding ??= text(record.groupBinding)
          await req.payload.update({
            collection: 'inquiryPreparations',
            id: record.id as number,
            overrideAccess: true,
            req,
            data: { patient: input.patientId },
          } as never)
        },
      )
      return binding
    }),
  )
}

export async function readInquiryPreparationRegistration(req: PayloadRequest, binding: string, reference?: string) {
  const [record] = await preparationRecords(
    req,
    {
      and: [
        preparationWhere(binding),
        ...(reference ? [{ reference: { equals: reference } }] : []),
        { expiresAt: { greater_than: new Date().toISOString() } },
        { submittedInquiry: { exists: false } },
      ],
    },
    { limit: 1 },
  )
  return record
    ? {
        firstName: text(record.firstName),
        lastName: text(record.lastName),
        email: text(record.email),
        expiresAt: text(record.expiresAt),
      }
    : null
}

export async function replaceInquiryPreparationAction(
  req: PayloadRequest,
  input: { binding: string; actionId: number; subject: string },
) {
  return withPreparationStorage(req, () =>
    runRetryableCommand(req, async () => {
      await visitInquiryPreparations(
        req,
        {
          and: [
            preparationWhere(input.binding),
            { subject: { equals: input.subject } },
            { authAction: { exists: true } },
            { expiresAt: { greater_than: new Date().toISOString() } },
          ],
        },
        async (record) => {
          await req.payload.update({
            collection: 'inquiryPreparations',
            id: record.id as number,
            overrideAccess: true,
            req,
            data: { authAction: input.actionId },
          } as never)
        },
      )
    }),
  )
}

const authorizedPreparation = async (req: PayloadRequest, binding: string, reference: string) => {
  const owner = patientId(req)
  const record = await findOne(req, 'inquiryPreparations', {
    and: [preparationWhere(binding), { reference: { equals: reference } }],
  })
  if (
    !record ||
    String(relationId(record.patient)) !== String(owner) ||
    record.subject !== (req.user && 'supabaseUserId' in req.user ? req.user.supabaseUserId : null) ||
    !record.passwordEstablishedAt
  )
    throw new InquiryCommunicationServiceError('access-denied', 'The preparation is not authorized for this patient.')
  return record
}

export async function submitInquiryPreparation(
  req: PayloadRequest,
  binding: string,
  input: { reference: string; retry: boolean; attemptKey?: string; hold?: boolean },
): Promise<PreparationReceipt> {
  patientId(req)
  const provider = await createClient()
  const authorization = req.headers.get('authorization')
  const verified = await provider.auth.getUser(
    authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined,
  )
  const identity = verified.data.user
  if (
    verified.error ||
    !identity?.email_confirmed_at ||
    identity.app_metadata?.user_type !== 'patient' ||
    (identity.banned_until && Date.parse(identity.banned_until) > Date.now()) ||
    !req.user ||
    !('supabaseUserId' in req.user) ||
    identity.id !== req.user.supabaseUserId
  )
    throw new InquiryCommunicationServiceError('access-denied', 'Verified patient access is required.')
  return withPreparationStorage(req, async () => {
    const admission = await runRetryableCommand(
      req,
      async () => {
        const release = await acquireInquiryCommandLock(req, `preparation:${input.reference}`)
        const result = await (async () => {
          const record = await authorizedPreparation(req, binding, input.reference)
          if (Date.parse(text(record.expiresAt)) <= Date.now()) {
            await req.payload.delete({
              collection: 'inquiryPreparations',
              id: record.id as number,
              overrideAccess: true,
              req,
            } as never)
            return null
          }
          if (
            record.submittedInquiry ||
            (input.attemptKey && record.lastAttemptKey === input.attemptKey) ||
            (record.firstAttemptAt &&
              (input.hold || !input.retry || !record.lastAttemptKey || !record.lastAttemptSettledAt))
          )
            return { record, submit: false }
          const updated = asRecord(
            await req.payload.update({
              collection: 'inquiryPreparations',
              id: record.id as number,
              overrideAccess: true,
              req,
              data: {
                firstAttemptAt: record.firstAttemptAt || new Date().toISOString(),
                lastAttemptKey: input.attemptKey ?? randomUUID(),
                lastAttemptSettledAt: input.hold ? new Date().toISOString() : null,
              },
            } as never),
          )
          return { record: updated, submit: !input.hold }
        })()
        await release()
        return result
      },
      true,
    )
    if (!admission) throw new InquiryCommunicationServiceError('not-found', 'The preparation has expired.')
    if (!admission.submit) return preparationReceipt(req, admission.record)
    try {
      return await runRetryableCommand(
        req,
        async () => {
          const release = await acquireInquiryCommandLock(req, `preparation:${input.reference}`)
          const result = await (async () => {
            const record = await authorizedPreparation(req, binding, input.reference)
            if (
              record.submittedInquiry ||
              record.lastAttemptKey !== admission.record.lastAttemptKey ||
              record.lastAttemptSettledAt
            )
              return preparationReceipt(req, record)
            if (Date.parse(text(record.expiresAt)) <= Date.now())
              throw new InquiryCommunicationServiceError('not-found', 'The preparation has expired.')
            const inquiry = await createPatientInquiryInCommand(
              req,
              {
                clinicId: String(relationId(record.clinic)),
                doctorId: relationId(record.doctor) ? String(relationId(record.doctor)) : undefined,
                treatmentId: relationId(record.treatment) ? String(relationId(record.treatment)) : undefined,
                idempotencyKey: text(record.submissionKey),
                journeyLocale:
                  record.journeyLocale === 'de' || record.journeyLocale === 'en' ? record.journeyLocale : undefined,
                consent: true,
                message: text(record.message),
                phoneNumber: text(record.phoneNumber),
                preferredContactWindow: text(record.preferredContactWindow) || undefined,
                treatmentTimeline: text(record.treatmentTimeline) || undefined,
              },
              { acceptedAt: text(record.authorizedAt), text: text(record.consentText) },
            )
            const receipt = asRecord(
              await req.payload.update({
                collection: 'inquiryPreparations',
                id: record.id as number,
                overrideAccess: true,
                req,
                data: {
                  submittedInquiry: inquiry.id,
                  lastAttemptSettledAt: new Date().toISOString(),
                  clinic: null,
                  doctor: null,
                  treatment: null,
                  firstName: null,
                  lastName: null,
                  email: null,
                  phoneNumber: null,
                  message: null,
                  preferredContactWindow: null,
                  treatmentTimeline: null,
                  consentText: null,
                  journeyLocale: null,
                },
              } as never),
            )
            return preparationReceipt(req, receipt)
          })()
          await release()
          return result
        },
        true,
      )
    } catch (error) {
      try {
        await runRetryableCommand(
          req,
          async () => {
            const release = await acquireInquiryCommandLock(req, `preparation:${input.reference}`)
            const current = await authorizedPreparation(req, binding, input.reference)
            if (
              !current.submittedInquiry &&
              current.lastAttemptKey === admission.record.lastAttemptKey &&
              !current.lastAttemptSettledAt
            ) {
              await req.payload.update({
                collection: 'inquiryPreparations',
                overrideAccess: true,
                req,
                id: current.id as number,
                data: { lastAttemptSettledAt: new Date().toISOString() },
              } as never)
            }
            await release()
          },
          true,
        )
      } catch {}
      throw error
    }
  })
}

export async function sweepExpiredInquiryPreparations(
  req: PayloadRequest,
  deadline = Date.now() + 5000,
): Promise<number> {
  return withPreparationStorage(req, async () => {
    const records = await findMany(
      req,
      'inquiryPreparations',
      {
        and: [
          { environment: { equals: preparationEnvironment() } },
          { expiresAt: { less_than_equal: new Date().toISOString() } },
        ],
      },
      { limit: 100, sort: 'expiresAt' },
    )
    let deleted = 0
    for (const record of records) {
      if (Date.now() >= deadline) break
      const removed = await runRetryableCommand(
        req,
        async () => {
          const release = await acquireInquiryCommandLock(req, `preparation:${text(record.reference)}`)
          const removed = await (async () => {
            const current = await findOne(req, 'inquiryPreparations', { id: { equals: record.id } })
            if (current && Date.parse(text(current.expiresAt)) <= Date.now()) {
              await req.payload.delete({
                collection: 'inquiryPreparations',
                id: current.id as number,
                overrideAccess: true,
                req,
              } as never)
              return true
            }
            return false
          })()
          await release()
          return removed
        },
        true,
      )
      if (removed) deleted += 1
    }
    return deleted
  })
}
