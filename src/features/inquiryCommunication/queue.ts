import type { PayloadRequest, SelectType, TransformCollectionWithSelect, TypedCollectionSelect, Where } from 'payload'

import { isClinicParticipationApproved } from '@/auth/utilities/clinicParticipation'
import {
  clinicAssignmentRelationId,
  isClinicPersonalIdentityReady,
  readClinicStaffAssignment,
} from '@/auth/utilities/clinicStaffAssignment'
import { inquiryPackageTombstoneKey } from '@/features/inquiryAggregate/tombstones'
import { readInquiryQueueModeration } from '@/features/inquiryModeration/service'
import type { InquiryClinicDTO } from './contracts'

type Id = number | string
type QueueCollection =
  | 'patientClinicInquiries'
  | 'clinics'
  | 'clinicGroups'
  | 'clinicStaff'
  | 'doctors'
  | 'treatments'
  | 'inquiryAttachments'
  | 'inquiryAuditEvents'
  | 'inquiryConversations'
  | 'inquiryDeletionProofs'
  | 'inquiryInternalNotes'
  | 'inquiryMessages'
  | 'inquiryReadPositions'

export const QUEUE_BATCH_SIZE = 100

export const readQueueRows = async <
  Slug extends QueueCollection,
  Select extends TypedCollectionSelect[Slug] & SelectType,
>(
  req: PayloadRequest,
  collection: Slug,
  where: Where,
  select: Select,
  options?: { localization?: { locale: 'all'; fallbackLocale: false }; sort?: string[] },
) => {
  const rows: TransformCollectionWithSelect<Slug, Select>[] = []
  for (let page = 1; ; page++) {
    const result = await req.payload.find({
      collection,
      depth: 0,
      limit: QUEUE_BATCH_SIZE,
      overrideAccess: true,
      page,
      req: options?.localization ? { ...req, query: { ...req.query } } : req,
      select,
      sort: options?.sort ?? 'id',
      where,
      ...options?.localization,
    })
    rows.push(...result.docs)
    if (!result.hasNextPage) return rows
  }
}

export const readQueueBatches = async <Row>(ids: Id[], read: (batch: Id[]) => Promise<Row[]>): Promise<Row[]> => {
  const rows: Row[] = []
  for (let offset = 0; offset < ids.length; offset += QUEUE_BATCH_SIZE) {
    for (const row of await read(ids.slice(offset, offset + QUEUE_BATCH_SIZE))) rows.push(row)
  }
  return rows
}

export const loadInquiryQueueEvidence = async (req: PayloadRequest, ids: Id[], patientId?: Id) => {
  const [conversations, proofs] = await Promise.all([
    readQueueBatches(ids, (batch) =>
      readQueueRows(
        req,
        'inquiryConversations',
        patientId === undefined
          ? { inquiry: { in: batch } }
          : { and: [{ inquiry: { in: batch } }, { patient: { equals: patientId } }] },
        { inquiry: true },
      ),
    ),
    readQueueBatches(ids, (batch) => {
      const keys = batch.flatMap((id) => [
        inquiryPackageTombstoneKey(id, 'anonymized'),
        inquiryPackageTombstoneKey(id, 'hard-deleted'),
      ])
      return readQueueRows(
        req,
        'inquiryDeletionProofs',
        { or: [{ inquiryId: { in: batch.map(String) } }, { tombstoneKey: { in: keys } }] },
        { inquiryId: true, operation: true, performedAt: true, tombstoneKey: true, updatedAt: true },
      )
    }),
  ])
  const conversationIdsByInquiry = new Map(
    conversations.map((conversation) => [queueId(conversation.inquiry), String(conversation.id)]),
  )
  const hardDeleteTombstones = new Set<string>()
  const proofKeys = new Set<string>()
  const deletionProofVersionsByInquiry = new Map<string, string[]>()
  for (const proof of proofs) {
    if (proof.operation === 'hard-delete-pending' || proof.operation === 'hard-deleted') {
      hardDeleteTombstones.add(proof.tombstoneKey)
    }
    proofKeys.add(proof.tombstoneKey)
    const versions = deletionProofVersionsByInquiry.get(proof.inquiryId) ?? []
    versions.push([proof.tombstoneKey, proof.operation, proof.performedAt, proof.updatedAt].join(':'))
    deletionProofVersionsByInquiry.set(proof.inquiryId, versions)
  }
  for (const versions of deletionProofVersionsByInquiry.values()) versions.sort()
  return { conversationIdsByInquiry, deletionProofVersionsByInquiry, hardDeleteTombstones, proofKeys }
}

const groupBy = <Item, Key>(items: readonly Item[], key: (item: Item) => Key) => {
  const groups = new Map<Key, Item[]>()
  for (const item of items) {
    const id = key(item)
    const group = groups.get(id)
    if (group) group.push(item)
    else groups.set(id, [item])
  }
  return groups
}

const queueId = (value: Id | { id: Id }): string => String(typeof value === 'object' ? value.id : value)
const byInquiry = (row: { inquiry: Id | { id: Id } }) => queueId(row.inquiry)

type ClinicQueueCandidate = { id: string; activitySequence: number; packageDeleted: boolean }

const clinicActivityScope = (batch: ClinicQueueCandidate[], search: boolean): Where => {
  if (search) return { inquiry: { in: batch.map(({ id }) => id) } }
  const bySequence = groupBy(batch, (item) => item.activitySequence)
  return {
    or: Array.from(bySequence, ([sequence, entries]): Where => ({
      and: [{ inquiry: { in: entries.map(({ id }) => id) } }, { sequence: { equals: sequence } }],
    })),
  }
}

export const clinicTimelineEvents = [
  'handling-status-changed',
  'closed',
  'reopened',
  'marked-spam',
  'spam-removed',
  'moderation-restricted',
  'moderation-restored',
  'legacy-closed-migrated',
] as const

const activityFields = { contentState: true, createdAt: true, inquiry: true, sequence: true, text: true } as const

const readClinicActivityRows = async (
  req: PayloadRequest,
  clinicId: Id,
  batch: ClinicQueueCandidate[],
  search: boolean,
) => {
  const scope = { and: [{ clinic: { equals: clinicId } }, clinicActivityScope(batch, search)] }
  const [messages, notes, events] = await Promise.all([
    readQueueRows(req, 'inquiryMessages', scope, { ...activityFields, attachment: true }),
    readQueueRows(req, 'inquiryInternalNotes', scope, activityFields),
    readQueueRows(
      req,
      'inquiryAuditEvents',
      { and: [scope, { eventType: { in: [...clinicTimelineEvents] } }] },
      { createdAt: true, eventType: true, inquiry: true, sequence: true },
    ),
  ])
  return { messages, notes, events }
}

export const readClinicQueueActivities = async (
  req: PayloadRequest,
  actor: { clinicId: Id; id: Id; kind: 'clinic' },
  batch: ClinicQueueCandidate[],
  search: boolean,
) => {
  const [rows, moderation] = await Promise.all([
    readClinicActivityRows(req, actor.clinicId, batch, search),
    readInquiryQueueModeration(
      req,
      batch.map(({ id }) => id),
      actor,
    ),
  ])
  const { messages, notes, events } = rows
  const deletedPackages = new Set(batch.filter((item) => item.packageDeleted).map((item) => item.id))
  if (!search) {
    const found = new Set([...messages, ...notes].map((row) => queueId(row.inquiry)))
    for (const event of events) {
      const id = queueId(event.inquiry)
      if (!deletedPackages.has(id) && event.eventType !== 'legacy-closed-migrated') found.add(id)
    }
    const missing = batch.filter((item) => item.activitySequence > 1 && !found.has(item.id))
    if (missing.length) {
      const earlier = await readClinicActivityRows(req, actor.clinicId, missing, true)
      for (const message of earlier.messages) messages.push(message)
      for (const note of earlier.notes) notes.push(note)
      for (const event of earlier.events) events.push(event)
    }
  }
  const attachmentsByMessage = await readQueueAttachments(
    req,
    { clinic: { equals: actor.clinicId } },
    messages,
    deletedPackages,
  )
  return {
    attachmentsByMessage,
    events: groupBy(events, byInquiry),
    messages: groupBy(messages, byInquiry),
    moderation,
    notes: groupBy(notes, byInquiry),
  }
}

const readQueueAttachments = async (
  req: PayloadRequest,
  scope: Where,
  messages: { id: number; attachment?: Id | { id: Id } | null; inquiry: Id | { id: Id } }[],
  deletedPackages?: ReadonlySet<string>,
) => {
  const attachmentIds = messages.flatMap(({ attachment, inquiry }) =>
    attachment && !deletedPackages?.has(queueId(inquiry)) ? [queueId(attachment)] : [],
  )
  const attachments = await readQueueBatches(attachmentIds, (ids) =>
    readQueueRows(
      req,
      'inquiryAttachments',
      { and: [scope, { id: { in: ids } }, { state: { equals: 'bound' } }] },
      { boundMessage: true, contentState: true, fileName: true, inquiry: true, verifiedMimeType: true },
    ),
  )
  const filesById = new Map(attachments.map((file) => [String(file.id), file]))
  const attachmentsByMessage = new Map<number, (typeof attachments)[number]>()
  for (const message of messages) {
    if (!message.attachment) continue
    const file = filesById.get(queueId(message.attachment))
    if (!file || queueId(file.inquiry) !== queueId(message.inquiry)) continue
    if (!file.boundMessage || queueId(file.boundMessage) !== String(message.id)) continue
    attachmentsByMessage.set(message.id, file)
  }
  return attachmentsByMessage
}

export const readPatientQueueClinics = async (req: PayloadRequest, clinicIds: Id[]) => {
  const clinics = await readQueueBatches(clinicIds, (ids) =>
    readQueueRows(
      req,
      'clinics',
      { id: { in: ids } },
      {
        deletedAt: true,
        group: true,
        name: true,
        participationStatus: true,
        status: true,
      },
    ),
  )
  const approved = clinics.filter(isClinicParticipationApproved)
  const groupIds = [...new Set(approved.flatMap((clinic) => (clinic.group ? [queueId(clinic.group)] : [])))]
  const authorityReq = { ...req, user: null, headers: new Headers() }
  const groups = await readQueueBatches(groupIds, (ids) =>
    readQueueRows(authorityReq, 'clinicGroups', { id: { in: ids } }, { name: true }),
  )
  const readStaff = (scope: Where) =>
    readQueueRows(
      authorityReq,
      'clinicStaff',
      { and: [scope, { status: { equals: 'approved' } }, { 'authSync.status': { equals: 'synced' } }] },
      {
        activationReadiness: true,
        assignmentScope: true,
        authSync: { status: true },
        clinic: true,
        createdAt: true,
        group: true,
        status: true,
        supabaseUserId: true,
        updatedAt: true,
      },
    )
  const [localStaff, groupStaff] = await Promise.all([
    readQueueBatches(
      approved.map((clinic) => clinic.id),
      (ids) => readStaff({ and: [{ assignmentScope: { equals: 'local' } }, { clinic: { in: ids } }] }),
    ),
    readQueueBatches(
      groups.map((group) => group.id),
      (ids) => readStaff({ and: [{ assignmentScope: { equals: 'group' } }, { group: { in: ids } }] }),
    ),
  ])
  const readyClinics = new Set<number>()
  const readyGroups = new Set<number>()
  for (const row of [...localStaff, ...groupStaff]) {
    const staff = { ...row, collection: 'clinicStaff' as const }
    if (!isClinicPersonalIdentityReady(staff)) continue
    const assignment = readClinicStaffAssignment(staff)
    if (assignment?.scope === 'local') readyClinics.add(assignment.clinicId)
    if (assignment?.scope === 'group') readyGroups.add(assignment.groupId)
  }
  const descriptors = new Map<string, InquiryClinicDTO>()
  for (const clinic of clinics) {
    const displayName = clinic.name?.trim()
    if (!displayName) continue
    const group = clinicAssignmentRelationId(clinic.group)
    const messagingAvailable =
      isClinicParticipationApproved(clinic) &&
      (readyClinics.has(clinic.id) || (group !== null && readyGroups.has(group)))
    descriptors.set(String(clinic.id), { displayName, id: String(clinic.id), messagingAvailable })
  }
  return descriptors
}

type PatientQueueCandidate = { id: string; externalSequence: number }

const readPatientQueueMessages = async (req: PayloadRequest, patient: Where, page: PatientQueueCandidate[]) => {
  const withMessages = page.filter(({ externalSequence }) => externalSequence > 0)
  if (!withMessages.length) return []
  const bySequence = groupBy(withMessages, (item) => item.externalSequence)
  const latestPerInquiry = Array.from(bySequence, ([sequence, entries]): Where => ({
    and: [{ inquiry: { in: entries.map(({ id }) => id) } }, { externalSequence: { equals: sequence } }],
  }))
  const fields = { ...activityFields, attachment: true } as const
  const messages = await readQueueRows(req, 'inquiryMessages', { and: [patient, { or: latestPerInquiry }] }, fields)
  const found = new Set(messages.map(byInquiry))
  const missing = withMessages.filter((item) => item.externalSequence > 1 && !found.has(item.id))
  if (!missing.length) return messages
  const scope = { and: [patient, { inquiry: { in: missing.map(({ id }) => id) } }] }
  const remaining = await readQueueRows(req, 'inquiryMessages', scope, { inquiry: true, sequence: true })
  const latest = new Map<string, (typeof remaining)[number]>()
  for (const row of remaining) {
    const id = byInquiry(row)
    const previous = latest.get(id)
    if (!previous || row.sequence > previous.sequence) latest.set(id, row)
  }
  if (!latest.size) return messages
  const earlier = await readQueueRows(
    req,
    'inquiryMessages',
    { and: [scope, { id: { in: Array.from(latest.values(), ({ id }) => id) } }] },
    fields,
  )
  return [...messages, ...earlier]
}

export const patientTimelineEvents = ['moderation-restricted', 'moderation-restored'] as const

export const readPatientQueueActivities = async (
  req: PayloadRequest,
  actor: { id: Id; kind: 'patient' },
  page: PatientQueueCandidate[],
) => {
  const ids = page.map(({ id }) => id)
  const patient = { patient: { equals: actor.id } }
  const [messages, events, moderation] = await Promise.all([
    readPatientQueueMessages(req, patient, page),
    readQueueRows(
      req,
      'inquiryAuditEvents',
      { and: [{ inquiry: { in: ids } }, { eventType: { in: [...patientTimelineEvents] } }] },
      { createdAt: true, eventType: true, inquiry: true, sequence: true },
    ),
    readInquiryQueueModeration(req, ids, actor),
  ])
  const attachmentsByMessage = await readQueueAttachments(req, patient, messages)
  return {
    attachmentsByMessage,
    events: groupBy(events, byInquiry),
    messages: groupBy(messages, byInquiry),
    moderation,
  }
}
