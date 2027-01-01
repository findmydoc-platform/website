import { createHash } from 'node:crypto'
import type { PayloadRequest, Where } from 'payload'
import type { ClinicNotificationOccurrence } from '@/payload-types'
import { readClinicPrincipalAccess } from '@/auth/utilities/clinicPrincipalAccess'
import { createNotificationSourceProjector } from './projection'
import {
  CLINIC_NOTIFICATIONS_CONTRACT_VERSION,
  NOTIFICATION_PAGE_MAX_BYTES,
  NOTIFICATION_PAGE_MAX_ENTRIES,
  notificationMemberSchema,
  notificationsResponseSchema,
  type NotificationItem,
  type NotificationMember,
  type NotificationReadQuery,
  type NotificationsResponse,
} from './contracts'

import { ClinicNotificationError } from './errors'
import { createNotificationCursor, readNotificationCursor, type NotificationSortKey } from './cursor'
export { activateClinicNotificationsForTest } from './capture'
export { ClinicNotificationError } from './errors'

const batchSize = 100

async function upperBound(
  req: PayloadRequest,
  collection: 'clinicNotificationOccurrences' | 'clinicNotificationReadReceipts',
  where: Where,
) {
  const result = await req.payload.find({
    collection,
    where,
    depth: 0,
    limit: 1,
    sort: '-id',
    pagination: false,
    select: { createdAt: true },
    overrideAccess: true,
    req,
  })
  return result.docs[0]?.id
}

async function readOccurrences(req: PayloadRequest, where: Where) {
  const upperId = await upperBound(req, 'clinicNotificationOccurrences', where)
  const occurrences: ClinicNotificationOccurrence[] = []
  if (upperId === undefined) return occurrences
  let lastId: number | undefined
  for (;;) {
    const { docs }: { docs: ClinicNotificationOccurrence[] } = await req.payload.find({
      collection: 'clinicNotificationOccurrences',
      where: {
        and: [
          where,
          { id: { less_than_equal: upperId } },
          ...(lastId === undefined ? [] : [{ id: { greater_than: lastId } }]),
        ],
      },
      depth: 0,
      limit: batchSize,
      sort: 'id',
      pagination: false,
      overrideAccess: true,
      req,
    })
    occurrences.push(...docs)
    lastId = docs.at(-1)?.id
    if (docs.length < batchSize || lastId === upperId) return occurrences
  }
}

async function readPersonalReadTimes(
  req: PayloadRequest,
  staffId: number,
  occurrences: ClinicNotificationOccurrence[],
) {
  const readTimes = new Map<number, string>()
  if (!occurrences.length) return readTimes
  const reader = { clinicStaff: { equals: staffId } }
  const upperId = await upperBound(req, 'clinicNotificationReadReceipts', reader)
  if (upperId === undefined) return readTimes
  for (let offset = 0; offset < occurrences.length; offset += batchSize) {
    const ids = occurrences.slice(offset, offset + batchSize).map(({ id }) => id)
    const result = await req.payload.find({
      collection: 'clinicNotificationReadReceipts',
      where: { and: [reader, { id: { less_than_equal: upperId } }, { occurrence: { in: ids } }] },
      select: { occurrence: true, readAt: true },
      depth: 0,
      limit: ids.length,
      pagination: false,
      overrideAccess: true,
      req,
    })
    for (const { occurrence, readAt } of result.docs) {
      readTimes.set(typeof occurrence === 'object' ? occurrence.id : occurrence, readAt)
    }
  }
  return readTimes
}

const messageDestination = (member: NotificationMember): NotificationItem['destination'] => {
  const anchorId = `message:${member.sourceOccurrence.id}`
  return {
    kind: 'inquiry',
    inquiryId: member.sourceRecord.id,
    ...(anchorId.length <= 200 ? { anchor: { kind: 'message' as const, id: anchorId } } : {}),
  }
}

const labels: Record<NotificationMember['eventType'], string> = {
  inquiry_created: 'New inquiry',
  patient_message_received: 'New patient message',
  review_published: 'New review',
  clinic_response_decided: 'Review response decision',
  review_appeal_decided: 'Review appeal decision',
  inquiry_restricted: 'Inquiry restricted',
  inquiry_restored: 'Inquiry restored',
  inquiry_appeal_decided: 'Inquiry appeal decision',
  review_withdrawn: 'Review withdrawn',
  review_removed: 'Review removed',
}

export async function readClinicNotifications(
  req: PayloadRequest,
  input: NotificationReadQuery,
): Promise<NotificationsResponse> {
  if (!req.user || req.user.collection !== 'clinicStaff') throw new ClinicNotificationError('UNAUTHENTICATED')
  const access = await readClinicPrincipalAccess(req.payload, req.user.id, req)
  if (!access) throw new ClinicNotificationError('CLINIC_ACCESS_DENIED')
  const scanTime = new Date().toISOString()
  const cursorScope = {
    contractVersion: CLINIC_NOTIFICATIONS_CONTRACT_VERSION,
    principal: String(access.staff.id),
    view: input.mode === 'page' ? input.view : 'unread',
  } as const
  const cursor =
    input.mode === 'page' && input.cursor ? readNotificationCursor(input.cursor, cursorScope, req.payload.secret) : null
  const occurrences = access.clinics.length
    ? await readOccurrences(req, {
        and: [
          { clinicScopeId: { in: access.clinics.map(({ id }) => String(id)) } },
          { expiresAt: { greater_than: scanTime } },
        ],
      })
    : []
  const readTimes = await readPersonalReadTimes(req, access.staff.id, occurrences)
  const candidates: Array<{ member: NotificationMember; clinicId: string }> = []
  for (const occurrence of occurrences) {
    if (!occurrence.clinicScopeId) continue
    const parsed = notificationMemberSchema.safeParse({
      notificationId: occurrence.notificationId,
      schemaVersion: occurrence.schemaVersion,
      eventType: occurrence.eventType,
      sourceRecord: { kind: occurrence.sourceRecordKind, id: occurrence.sourceRecordId },
      sourceOccurrence: { kind: occurrence.sourceOccurrenceKind, id: occurrence.sourceOccurrenceId },
      occurredAt: occurrence.occurredAt,
      expiresAt: occurrence.expiresAt,
      readAt: readTimes.get(occurrence.id) ?? null,
      ...(occurrence.outcome ? { outcome: occurrence.outcome } : {}),
    })
    if (!parsed.success) throw new ClinicNotificationError('CONTRACT_INCOMPATIBLE')
    const member = parsed.data
    if (member.readAt !== null && (input.mode === 'summary' || input.view === 'unread')) continue
    candidates.push({ member, clinicId: occurrence.clinicScopeId })
  }
  const project = createNotificationSourceProjector(req, input.mode === 'page')
  await project.preload(candidates)
  const current = candidates.length ? await readClinicPrincipalAccess(req.payload, req.user.id, req) : access
  if (!current) throw new ClinicNotificationError('CLINIC_ACCESS_DENIED')
  const clinics = new Map(current.clinics.map((clinic) => [String(clinic.id), clinic]))
  const items: NotificationItem[] = []
  for (const { member, clinicId } of candidates) {
    const clinic = clinics.get(clinicId)
    if (!clinic) continue
    const projection = await project(member, clinicId)
    if (!projection.visible) continue
    items.push({
      kind: 'occurrence',
      clinic: { id: clinicId, name: clinic.name },
      presentationId: member.notificationId,
      display: {
        eventLabel: labels[member.eventType],
        ...('displayName' in projection && projection.displayName ? { displayName: projection.displayName } : {}),
        ...('outcome' in member ? { outcome: member.outcome } : {}),
        ...('rating' in projection && typeof projection.rating === 'number' ? { rating: projection.rating } : {}),
      },
      destination:
        member.sourceRecord.kind === 'inquiry'
          ? { kind: 'inquiry', inquiryId: member.sourceRecord.id }
          : { kind: 'review', reviewId: member.sourceRecord.id },
      members: [member],
    })
  }
  const serverTime = new Date().toISOString()
  const activeItems = items.filter((item) => item.members[0]!.expiresAt > serverTime)
  const compareMembers = (left: NotificationMember, right: NotificationMember) =>
    left.occurredAt.localeCompare(right.occurredAt) ||
    left.sourceOccurrence.id.localeCompare(right.sourceOccurrence.id, 'en', { numeric: true }) ||
    left.notificationId.localeCompare(right.notificationId)
  const groups = new Map<string, NotificationItem>()
  const grouped: NotificationItem[] = []
  for (const item of activeItems) {
    const member = item.members[0]!
    if (member.eventType !== 'patient_message_received' || member.readAt !== null) {
      if (member.eventType === 'patient_message_received') item.destination = messageDestination(member)
      grouped.push(item)
      continue
    }
    const inquiryId = member.sourceRecord.id
    const groupKey = JSON.stringify([item.clinic.id, inquiryId])
    let group = groups.get(groupKey)
    if (!group) {
      group = {
        ...item,
        kind: 'patient_message_group',
        presentationId: `patient-messages:${createHash('sha256').update(groupKey).digest('hex')}`,
        members: [],
      }
      groups.set(groupKey, group)
      grouped.push(group)
    }
    group.members.push(member)
  }
  for (const group of groups.values()) {
    group.members.sort(compareMembers)
    const oldest = group.members[0]!
    group.destination = messageDestination(oldest)
    group.display = {
      ...group.display,
      eventLabel: group.members.length === 1 ? '1 new message' : `${group.members.length} new messages`,
    }
  }
  const sortKey = (item: NotificationItem): NotificationSortKey => {
    const newest = item.members.at(-1)!
    return {
      occurredAt: newest.occurredAt,
      sourceOccurrenceId: newest.sourceOccurrence.id,
      notificationId: newest.notificationId,
      presentationId: item.presentationId,
    }
  }
  const compareKeys = (left: NotificationSortKey, right: NotificationSortKey) =>
    left.occurredAt.localeCompare(right.occurredAt) ||
    left.sourceOccurrenceId.localeCompare(right.sourceOccurrenceId, 'en', { numeric: true }) ||
    left.notificationId.localeCompare(right.notificationId) ||
    left.presentationId.localeCompare(right.presentationId)
  grouped.sort((left, right) => compareKeys(sortKey(right), sortKey(left)))
  const unread = grouped.filter((item) => item.members[0]!.readAt === null)
  const summary = {
    unreadCount: unread.length,
    nextUnreadCountChangeAt:
      unread
        .map((item) =>
          item.members
            .map((member) => member.expiresAt)
            .sort()
            .at(-1)!,
        )
        .sort()[0] ?? null,
  }
  const envelope = { contractVersion: CLINIC_NOTIFICATIONS_CONTRACT_VERSION, serverTime }
  if (input.mode === 'summary') return notificationsResponseSchema.parse({ ...envelope, mode: 'summary', ...summary })
  const eligible = (input.view === 'unread' ? unread : grouped).filter(
    (item) => !cursor || compareKeys(sortKey(item), cursor) < 0,
  )
  const selected: NotificationItem[] = []
  const body = (nextCursor: string | null) => ({
    ...envelope,
    mode: 'page' as const,
    view: input.view,
    ...(!input.cursor ? summary : {}),
    items: selected,
    nextCursor,
  })
  let nextCursor: string | null = null
  for (const [index, item] of eligible.entries()) {
    if (selected.length === NOTIFICATION_PAGE_MAX_ENTRIES) break
    selected.push(item)
    const candidateCursor =
      index + 1 < eligible.length ? createNotificationCursor(cursorScope, sortKey(item), req.payload.secret) : null
    if (Buffer.byteLength(JSON.stringify(body(candidateCursor))) > NOTIFICATION_PAGE_MAX_BYTES) {
      selected.pop()
      if (!selected.length) throw new ClinicNotificationError('PAYLOAD_TOO_LARGE')
      break
    }
    nextCursor = candidateCursor
  }
  return notificationsResponseSchema.parse(body(nextCursor))
}

export { markClinicNotificationsRead } from './markRead'
