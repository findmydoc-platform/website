import type { PayloadRequest, SelectType, TransformCollectionWithSelect, TypedCollectionSelect, Where } from 'payload'

import { inquiryPackageTombstoneKey, isInquiryHardDeleteOperation } from '@/features/inquiryAggregate/tombstones'
import { readInquiryQueueModeration } from '@/features/inquiryModeration/service'

type Id = number | string
type QueueCollection =
  | 'patientClinicInquiries'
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
  options?: { trash?: boolean },
) => {
  const rows: TransformCollectionWithSelect<Slug, Select>[] = []
  for (let page = 1; ; page++) {
    const result = await req.payload.find({
      collection,
      depth: 0,
      limit: QUEUE_BATCH_SIZE,
      overrideAccess: true,
      page,
      pagination: false,
      req,
      select,
      sort: 'id',
      trash: options?.trash,
      where,
    })
    rows.push(...result.docs)
    if (result.docs.length < QUEUE_BATCH_SIZE) return rows
  }
}

export const readQueueBatches = async <Row>(ids: Id[], read: (batch: Id[]) => Promise<Row[]>): Promise<Row[]> => {
  const rows: Row[] = []
  for (let offset = 0; offset < ids.length; offset += QUEUE_BATCH_SIZE) {
    for (const row of await read(ids.slice(offset, offset + QUEUE_BATCH_SIZE))) rows.push(row)
  }
  return rows
}

export const readQueueTrashByInquiry = async (
  req: PayloadRequest,
  collection: 'inquiryMessages' | 'inquiryInternalNotes',
  ids: Id[],
  scope: Where,
): Promise<Map<string, number[]>> => {
  const rows = await readQueueBatches(ids, (batch) =>
    readQueueRows(
      req,
      collection,
      { and: [scope, { inquiry: { in: batch } }, { deletedAt: { exists: true } }] },
      { inquiry: true },
      { trash: true },
    ),
  )
  const idsByInquiry = new Map<string, number[]>()
  for (const row of rows) {
    const inquiry = byInquiry(row)
    const deleted = idsByInquiry.get(inquiry)
    if (deleted) deleted.push(row.id)
    else idsByInquiry.set(inquiry, [row.id])
  }
  return idsByInquiry
}

export const loadInquiryQueueEvidence = async (req: PayloadRequest, ids: Id[]) => {
  const [conversations, proofs] = await Promise.all([
    readQueueBatches(ids, (batch) =>
      readQueueRows(req, 'inquiryConversations', { inquiry: { in: batch } }, { inquiry: true }),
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
    if (isInquiryHardDeleteOperation(proof.operation)) {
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
  const attachmentIds = messages.flatMap(({ attachment, inquiry }) =>
    attachment && !deletedPackages.has(queueId(inquiry)) ? [queueId(attachment)] : [],
  )
  const attachments = await readQueueBatches(attachmentIds, (ids) =>
    readQueueRows(
      req,
      'inquiryAttachments',
      { and: [{ clinic: { equals: actor.clinicId } }, { id: { in: ids } }, { state: { equals: 'bound' } }] },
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
  return {
    attachmentsByMessage,
    events: groupBy(events, byInquiry),
    messages: groupBy(messages, byInquiry),
    moderation,
    notes: groupBy(notes, byInquiry),
  }
}
