import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { readClinicNotifications, markClinicNotificationsRead } from '@/features/clinicNotifications/service'
import { inquiryPackageTombstoneKey } from '@/features/inquiryAggregate/tombstones'
import { createMockPayload, createMockReq } from '../helpers/testHelpers'

vi.mock('payload', async (original) => ({
  ...(await original<typeof import('payload')>()),
  createLocalReq: async (options: { user?: unknown; context?: object; req?: object }, payload: unknown) => ({
    user: options.user,
    context: options.context ?? {},
    ...options.req,
    payload,
  }),
}))

const staff = {
  id: 22,
  collection: 'clinicStaff',
  email: 'reader@example.invalid',
  supabaseUserId: 'personal-reader',
  status: 'approved',
  authSync: { status: 'synced' },
  assignmentScope: 'group',
  clinic: null,
  group: 4,
  activationReadiness: {
    version: 'identity-v1',
    principalId: '22',
    subject: 'personal-reader',
    establishedAt: '2026-01-01T00:00:00Z',
  },
}
type Row = Record<string, unknown>
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'and') return (value as Row[]).every((part) => matches(row, part))
    if (key === 'or') return (value as Row[]).some((part) => matches(row, part))
    const rules = value as Row
    return Object.entries(rules).every(([operator, expected]) => {
      const actual = row[key]
      if (operator === 'equals') return String(actual) === String(expected)
      if (operator === 'not_equals') return actual !== expected
      if (operator === 'in') return (expected as unknown[]).some((item) => String(item) === String(actual))
      if (operator === 'exists') return (actual != null) === expected
      if (operator === 'greater_than') return (actual as string) > (expected as string)
      if (operator === 'less_than') return (actual as number) < (expected as number)
      if (operator === 'less_than_equal') return (actual as string) <= (expected as string)
      throw new Error(`Unsupported test database predicate ${operator}`)
    })
  })
}

function fixture(afterRead?: (collection: string, rows: Record<string, Row[]>, docs: Row[]) => void) {
  const now = Date.now()
  const occurrence = (id: number, clinic: string) => ({
    id,
    notificationId: `notice-${id}`,
    schemaVersion: 1,
    eventType: 'review_published',
    clinicScopeId: clinic,
    sourceRecordKind: 'review',
    sourceRecordId: String(id),
    sourceOccurrenceKind: 'review_transition',
    sourceOccurrenceId: String(id),
    occurredAt: new Date(now - id * 1000).toISOString(),
    expiresAt: new Date(now - id * 1000 + 90 * 86400_000).toISOString(),
  })
  const rows: Record<string, Row[]> = {
    clinicStaff: [{ ...staff }],
    clinics: [
      { id: 8, name: 'Alpha current', group: 4, participationStatus: 'approved' },
      { id: 9, name: 'Beta current', group: 4, participationStatus: 'approved' },
      { id: 10, name: 'Foreign', group: 5, participationStatus: 'approved' },
    ],
    clinicNotificationOccurrences: [occurrence(1, '8'), occurrence(2, '9'), occurrence(3, '10')],
    clinicNotificationReadReceipts: [],
    reviews: [],
  }
  const payload = Object.assign(createMockPayload(), {
    secret: randomUUID(),
    db: {
      sessions: { 'tx-237': {} },
      beginTransaction: vi.fn().mockResolvedValue('tx-237'),
      commitTransaction: vi.fn(),
      rollbackTransaction: vi.fn(),
    },
  })
  payload.findByID.mockResolvedValue({ id: 4 })
  payload.find.mockImplementation(async (args) => {
    const selected = (rows[args.collection] ?? []).filter((row) => matches(row, args.where as Row))
    if (args.sort === '-id') selected.sort((a, b) => Number(b.id) - Number(a.id))
    else selected.sort((a, b) => Number(a.id) - Number(b.id))
    const limit = args.limit ?? 100
    const offset = ((args.page ?? 1) - 1) * limit
    const docs = selected.slice(offset, offset + limit)
    afterRead?.(args.collection, rows, docs)
    return { docs, hasNextPage: selected.length > offset + limit } as never
  })
  payload.create.mockImplementation(async (args) => {
    const row = { id: (rows[args.collection]?.length ?? 0) + 1, ...args.data }
    ;(rows[args.collection] ??= []).push(row)
    return row
  })
  payload.update.mockImplementation(async (args) => ({ id: args.id, ...args.data }))
  return { rows, payload, req: createMockReq(staff, payload) }
}

describe('current personal notification feed', () => {
  it('keeps decimal reviews in the feed without rounding their score to whole stars', async () => {
    const { req, rows } = fixture()
    rows.reviews = [
      { id: 1, clinic: 8, status: 'approved', starRating: 4.25, publicAuthorName: 'First author' },
      { id: 2, clinic: 9, status: 'approved', starRating: 5, publicAuthorName: 'Second author' },
    ]
    const page = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    if (page.mode !== 'page') throw new Error('Expected personal page')
    expect(page.items).toMatchObject([
      { destination: { reviewId: '1' }, display: { displayName: 'First author' } },
      { destination: { reviewId: '2' }, display: { displayName: 'Second author', rating: 5 } },
    ])
    expect(page.items[0]?.display).not.toHaveProperty('rating')
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({ unreadCount: page.items.length })
  })

  it('projects the union of current eligible clinics with current clinic attribution and no foreign entries', async () => {
    const { req } = fixture()
    expect(await readClinicNotifications(req, { mode: 'page', view: 'unread' })).toMatchObject({
      unreadCount: 2,
      items: [
        { clinic: { id: '8', name: 'Alpha current' }, members: [{ notificationId: 'notice-1' }] },
        { clinic: { id: '9', name: 'Beta current' }, members: [{ notificationId: 'notice-2' }] },
      ],
    })
  })

  it('reads only relevant personal receipts and skips acknowledged sources for the bell', async () => {
    const readAt = new Date().toISOString()
    let receiptRows = 0
    const { req, rows, payload } = fixture((collection, data, docs) => {
      if (collection !== 'clinicNotificationReadReceipts') return
      if (!receiptRows) data.clinicNotificationReadReceipts!.push({ id: 208, occurrence: 2, clinicStaff: 22, readAt })
      receiptRows += docs.length
    })
    rows.clinicNotificationReadReceipts = [
      { id: 1, occurrence: 1, clinicStaff: 22, readAt },
      { id: 2, occurrence: 2, clinicStaff: 23, readAt },
      ...Array.from({ length: 205 }, (_, index) => ({ id: index + 3, occurrence: index + 3, clinicStaff: 22, readAt })),
    ]
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({
      unreadCount: 1,
      nextUnreadCountChangeAt: rows.clinicNotificationOccurrences![1]!.expiresAt,
    })
    expect(receiptRows).toBe(1)

    payload.find.mockClear()
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({
      unreadCount: 0,
      nextUnreadCountChangeAt: null,
    })
    expect(payload.find.mock.calls.some(([args]) => args.collection === 'reviews')).toBe(false)
    expect(await readClinicNotifications(req, { mode: 'page', view: 'all' })).toMatchObject({
      unreadCount: 0,
      items: [{ members: [{ readAt }] }, { members: [{ readAt }] }],
    })
  })

  it('keeps new arrivals out of a bounded feed read across sparse occurrence IDs', async () => {
    let append = true
    const { req, rows, payload } = fixture((collection, data) => {
      if (collection !== 'clinicNotificationOccurrences' || !append) return
      append = false
      data.clinicNotificationOccurrences!.push({
        ...data.clinicNotificationOccurrences![0]!,
        id: 501,
        notificationId: 'new-arrival',
        sourceRecordId: '501',
        sourceOccurrenceId: '501',
      })
    })
    const original = rows.clinicNotificationOccurrences![0]!
    rows.clinicNotificationOccurrences = Array.from({ length: 101 }, (_, index) => {
      const id = index * 2 + 5
      return {
        ...original,
        id,
        notificationId: `review-${id}`,
        sourceRecordId: String(id),
        sourceOccurrenceId: String(id),
      }
    })

    const page = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    expect(page).toMatchObject({
      unreadCount: 101,
      items: expect.arrayContaining([expect.objectContaining({ destination: { kind: 'review', reviewId: '205' } })]),
    })
    expect(
      payload.find.mock.calls.filter(([args]) => args.collection === 'clinicNotificationOccurrences'),
    ).toHaveLength(2)
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({ unreadCount: 102 })
  })

  it('applies a receipt written during a multi-batch read on the next poll', async () => {
    const readAt = new Date().toISOString()
    const { req, rows } = fixture((collection, data) => {
      const receipts = data.clinicNotificationReadReceipts!
      if (collection === 'clinicNotificationReadReceipts' && receipts.length === 1) {
        receipts.push({ id: 2, occurrence: 101, clinicStaff: 22, readAt })
      }
    })
    const original = rows.clinicNotificationOccurrences![0]!
    rows.clinicNotificationOccurrences = Array.from({ length: 101 }, (_, index) => ({
      ...original,
      id: index + 1,
      notificationId: `review-${index + 1}`,
      sourceRecordId: String(index + 1),
      sourceOccurrenceId: String(index + 1),
    }))
    rows.clinicNotificationReadReceipts = [{ id: 1, occurrence: 1, clinicStaff: 22, readAt }]

    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({ unreadCount: 100 })
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({ unreadCount: 99 })
  })

  it('batches distinct reviews across the personal scope and hides nonpublic details or moved sources', async () => {
    const { req, rows, payload } = fixture()
    const original = rows.clinicNotificationOccurrences![0]!
    rows.clinicNotificationOccurrences = Array.from({ length: 101 }, (_, index) => ({
      ...original,
      id: index + 1,
      notificationId: `review-${index + 1}`,
      sourceRecordId: String(index + 1),
      sourceOccurrenceId: String(index + 1),
      clinicScopeId: index % 2 ? '9' : '8',
    }))
    rows.reviews = Array.from({ length: 101 }, (_, index) => ({
      id: index + 1,
      clinic: index === 99 ? 8 : index % 2 ? 9 : 8,
      status: 'approved',
      starRating: 4,
      publicAuthorName: `Author ${index + 1}`,
      withdrawalState: index === 98 ? 'withdrawn' : 'active',
    }))
    const page = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    if (page.mode !== 'page') throw new Error('Expected personal page')
    expect(page).toMatchObject({ unreadCount: 100 })
    expect(page.items[0]).toMatchObject({
      destination: { kind: 'review', reviewId: '101' },
      display: { rating: 4, displayName: 'Author 101' },
    })
    expect(page.items[1]?.destination).toEqual({ kind: 'review', reviewId: '99' })
    expect(page.items[1]?.display).not.toHaveProperty('displayName')
    expect(page.items[1]?.display).not.toHaveProperty('rating')
    expect(payload.find.mock.calls.filter(([args]) => args.collection === 'reviews').length).toBeLessThanOrEqual(2)
    expect(payload.find.mock.calls.filter(([args]) => args.collection === 'clinicStaff').length).toBeLessThanOrEqual(3)
  })

  it('batches distinct inquiries and protects names after deletion, anonymization or staff suspension', async () => {
    const { req, rows, payload } = fixture()
    const original = rows.clinicNotificationOccurrences![0]!
    rows.clinicNotificationOccurrences = Array.from({ length: 100 }, (_, index) => ({
      ...original,
      id: index + 1,
      notificationId: `message-${index + 1}`,
      eventType: 'patient_message_received',
      sourceRecordKind: 'inquiry',
      sourceRecordId: String(index + 1),
      sourceOccurrenceKind: 'patient_message',
      sourceOccurrenceId: String(index + 1),
      clinicScopeId: index % 2 ? '9' : '8',
    }))
    rows.patientClinicInquiries = Array.from({ length: 100 }, (_, index) => ({
      id: index + 1,
      clinic: index === 98 ? 9 : index % 2 ? 9 : 8,
      fullName: `Patient ${index + 1}`,
      retentionState: index === 97 ? 'anonymized' : 'available',
    }))
    rows.inquiryDeletionProofs = [
      { id: 1, tombstoneKey: inquiryPackageTombstoneKey(97, 'anonymized'), operation: 'anonymized' },
      { id: 2, tombstoneKey: inquiryPackageTombstoneKey(96, 'hard-deleted'), operation: 'hard-delete-pending' },
      { id: 3, tombstoneKey: inquiryPackageTombstoneKey(95, 'hard-deleted'), operation: 'hard-deleted' },
    ]
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({
      unreadCount: 99,
      nextUnreadCountChangeAt: original.expiresAt,
    })
    expect(payload.find.mock.calls.length).toBeLessThanOrEqual(12)
    payload.find.mockClear()
    const page = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    if (page.mode !== 'page') throw new Error('Expected personal page')
    expect(page).toMatchObject({ unreadCount: 99 })
    expect(page.items.slice(0, 6).map((item) => item.destination)).toMatchObject([
      { inquiryId: '100' },
      { inquiryId: '98' },
      { inquiryId: '97' },
      { inquiryId: '96' },
      { inquiryId: '95' },
      { inquiryId: '94' },
    ])
    expect(page.items.slice(0, 6).map((item) => item.display.displayName)).toEqual([
      'Patient 100',
      undefined,
      undefined,
      undefined,
      undefined,
      'Patient 94',
    ])
    expect(payload.find.mock.calls.length).toBeLessThanOrEqual(12)
    rows.inquiryModerationCases = [
      {
        id: 1,
        inquiry: 1,
        affectedActorKind: 'clinic',
        affectedClinicStaff: 22,
        decisionAt: new Date().toISOString(),
        decisionOutcome: 'identity-messaging-suspended',
      },
    ]
    const suspended = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    if (suspended.mode !== 'page') throw new Error('Expected personal page')
    expect(suspended).toMatchObject({ unreadCount: 99 })
    expect(suspended.items.every((item) => !('displayName' in item.display))).toBe(true)
  })

  it('checks each appeal outcome against its exact case and original appellant in a shared inquiry', async () => {
    const { req, rows, payload } = fixture()
    const original = rows.clinicNotificationOccurrences![0]!
    const cases = [1, 2, 3, 4, 5, 6, 7, 8]
    rows.clinicNotificationOccurrences = cases.map((id) => ({
      ...original,
      id,
      notificationId: `decision-${id}`,
      eventType: 'inquiry_appeal_decided',
      sourceRecordKind: 'inquiry',
      sourceRecordId: '81',
      sourceOccurrenceKind: 'inquiry_moderation_event',
      sourceOccurrenceId: String(900 + id),
      outcome: id === 2 || id === 7 ? 'lifted' : 'confirmed',
    }))
    rows.patientClinicInquiries = [{ id: 81, clinic: 8, fullName: 'Patient' }]
    rows.inquiryModerationCases = cases.map((id) => ({
      id,
      inquiry: 81,
      clinic: id === 6 ? 9 : 8,
      affectedActorKind: 'clinic',
      affectedClinicStaff: id === 3 ? 23 : 22,
      appealActorKind: 'clinic',
      appealClinicStaff: 22,
      appealOutcome: id === 2 ? 'overturned' : 'upheld',
    }))
    rows.inquiryModerationEvents = cases.flatMap((id) => [
      {
        id: 900 + id,
        inquiry: 81,
        clinic: 8,
        moderationCase: id === 8 ? null : id,
        eventType: 'appeal-decided',
        sequence: 3,
      },
      {
        id: 100 + id,
        inquiry: 81,
        clinic: 8,
        moderationCase: id,
        eventType: 'appeal-submitted',
        sequence: id === 5 ? 4 : 2,
        actorKind: 'clinic',
        actorId: id === 4 ? '23' : '22',
      },
    ])
    expect(await readClinicNotifications(req, { mode: 'page', view: 'unread' })).toMatchObject({
      unreadCount: 2,
      items: [
        { display: { outcome: 'lifted' }, members: [{ notificationId: 'decision-2' }] },
        { display: { outcome: 'confirmed' }, members: [{ notificationId: 'decision-1' }] },
      ],
    })
    expect(payload.find.mock.calls.length).toBeLessThanOrEqual(16)
  })

  it('drops revoked clinics and refreshes attribution when scope changes during source reads', async () => {
    const { req } = fixture((collection, rows) => {
      if (collection === 'reviews') {
        rows.clinics = [{ id: 9, name: 'Updated Beta', group: 4, participationStatus: 'approved' }]
      }
    })
    expect(await readClinicNotifications(req, { mode: 'page', view: 'unread' })).toMatchObject({
      unreadCount: 1,
      items: [{ clinic: { id: '9', name: 'Updated Beta' }, members: [{ notificationId: 'notice-2' }] }],
    })
  })

  it('continues the personal cursor under fresh clinic scope rather than a selected clinic snapshot', async () => {
    const { req, rows } = fixture()
    const original = rows.clinicNotificationOccurrences![0]!
    const now = Date.now()
    rows.clinicNotificationOccurrences = Array.from({ length: 28 }, (_, index) => ({
      ...original,
      id: index + 1,
      notificationId: `notice-${index + 1}`,
      sourceRecordId: String(index + 1),
      sourceOccurrenceId: String(index + 1),
      clinicScopeId: index % 2 ? '9' : '8',
      occurredAt: new Date(now - (index + 1) * 1000).toISOString(),
      expiresAt: new Date(now - (index + 1) * 1000 + 90 * 86400_000).toISOString(),
    }))
    const first = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    if (first.mode !== 'page' || !first.nextCursor) throw new Error('Expected personal continuation')
    expect(first.items).toHaveLength(25)
    rows.clinics![0]!.group = 5
    req.routeParams = { clinicId: '9' }
    const next = await readClinicNotifications(req, { mode: 'page', view: 'unread', cursor: first.nextCursor })
    expect(next).toMatchObject({
      items: [{ members: [{ notificationId: 'notice-26' }] }, { members: [{ notificationId: 'notice-28' }] }],
      nextCursor: null,
    })
    expect(next).not.toHaveProperty('unreadCount')
  })

  it('keeps patient-message groups separate by source clinic even when inquiry identities match', async () => {
    const { req, rows } = fixture()
    rows.clinicNotificationOccurrences = rows.clinicNotificationOccurrences!.map((row) => ({
      ...row,
      sourceRecordId: 'missing-inquiry',
      sourceRecordKind: 'inquiry',
      eventType: 'patient_message_received',
      sourceOccurrenceKind: 'patient_message',
    }))
    const page = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    expect(page).toMatchObject({
      unreadCount: 2,
      items: [
        { kind: 'patient_message_group', clinic: { id: '8' }, members: [{ notificationId: 'notice-1' }] },
        { kind: 'patient_message_group', clinic: { id: '9' }, members: [{ notificationId: 'notice-2' }] },
      ],
    })
    if (page.mode !== 'page') throw new Error('Expected page')
    expect(new Set(page.items.map((item) => item.presentationId)).size).toBe(2)
  })

  it('returns an empty approved personal feed when every clinic becomes ineligible', async () => {
    const { req, rows } = fixture()
    rows.clinics = []
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({
      unreadCount: 0,
      nextUnreadCountChangeAt: null,
    })
    expect(await readClinicNotifications(req, { mode: 'page', view: 'all' })).toMatchObject({
      items: [],
      unreadCount: 0,
      nextCursor: null,
    })
  })

  it('loads only the active authorized selection before and during acknowledgement despite unrelated history', async () => {
    const fetched: unknown[] = []
    const { req, rows } = fixture((collection, _, docs) => {
      if (collection === 'clinicNotificationOccurrences')
        fetched.push(...docs.map(({ notificationId }) => notificationId))
    })
    const notices = rows.clinicNotificationOccurrences!
    notices.push(
      {
        ...notices[0],
        id: 4,
        notificationId: 'expired',
        occurredAt: '2020-01-01T00:00:00.000Z',
        expiresAt: '2020-03-31T00:00:00.000Z',
      },
      ...Array.from({ length: 1000 }, (_, index) => ({
        ...notices[0],
        id: index + 5,
        notificationId: `unselected-${index}`,
        sourceOccurrenceId: String(index + 5),
      })),
    )
    await markClinicNotificationsRead(req, {
      notificationIds: ['notice-1', 'expired', 'notice-3', 'missing', 'notice-1'],
    })
    expect(fetched).toHaveLength(2)
    expect(fetched).toEqual(['notice-1', 'notice-1'])
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({ unreadCount: 1001 })
  })

  it('checks personal receipts and source visibility in batches without losing selections beyond one batch', async () => {
    const { req, rows, payload } = fixture()
    const original = rows.clinicNotificationOccurrences![0]!
    const notices = Array.from({ length: 101 }, (_, index) => ({
      ...original,
      id: index + 1,
      notificationId: `review-${index + 1}`,
      sourceRecordId: String(index + 1),
      sourceOccurrenceId: String(index + 1),
      clinicScopeId: index % 2 ? '9' : '8',
    }))
    rows.clinicNotificationOccurrences = notices
    const readAt = new Date(Date.now() - 500).toISOString()
    rows.clinicNotificationReadReceipts = [
      { id: 1, occurrence: 101, clinicStaff: 22, readAt },
      { id: 2, occurrence: 100, clinicStaff: 23, readAt },
    ]
    rows.reviews = [{ id: 99, clinic: 9 }]
    const selection = notices.map(({ notificationId }) => notificationId).reverse()
    await markClinicNotificationsRead(req, { notificationIds: [...selection, 'review-1'] })

    const reads = (collection: string) => payload.find.mock.calls.filter(([args]) => args.collection === collection)
    expect(reads('clinicNotificationReadReceipts').length).toBeLessThanOrEqual(3)
    expect(reads('reviews').length).toBeLessThanOrEqual(5)
    rows.reviews = [{ id: 99, clinic: 8 }]
    const page = await readClinicNotifications(req, { mode: 'page', view: 'all' })
    if (page.mode !== 'page') throw new Error('Expected personal page')
    expect(page).toMatchObject({ unreadCount: 1 })
    expect(page.items.slice(0, 3)).toMatchObject([
      { members: [{ notificationId: 'review-101', readAt }] },
      { members: [{ notificationId: 'review-100', readAt: expect.any(String) }] },
      { members: [{ notificationId: 'review-99', readAt: null }] },
    ])
  })

  it('acknowledges one fixed cross-clinic selection and preserves each first personal read time on repetition', async () => {
    const { req } = fixture()
    await expect(
      markClinicNotificationsRead(req, { notificationIds: ['notice-1', 'notice-2', 'notice-3', 'missing'] }),
    ).resolves.toMatchObject({ acknowledged: true })
    const first = await readClinicNotifications(req, { mode: 'page', view: 'all' })
    if (first.mode !== 'page') throw new Error('Expected personal page')
    expect(first.items.map((item) => item.members[0]!.readAt)).toEqual([expect.any(String), expect.any(String)])
    await markClinicNotificationsRead(req, { notificationIds: ['notice-1', 'notice-2'] })
    const repeated = await readClinicNotifications(req, { mode: 'page', view: 'all' })
    if (repeated.mode !== 'page') throw new Error('Expected personal page')
    expect(repeated.items.map((item) => item.members[0]!.readAt)).toEqual(
      first.items.map((item) => item.members[0]!.readAt),
    )
    expect(await readClinicNotifications(req, { mode: 'summary' })).toMatchObject({ unreadCount: 0 })
  })

  it('rechecks the eligible part of the fixed selection after an assignment changes before the barrier', async () => {
    const { req, rows, payload } = fixture()
    payload.db.beginTransaction.mockImplementationOnce(async () => {
      rows.clinicStaff = [{ ...staff, assignmentScope: 'local', clinic: 9, group: null }]
      return 'tx-237'
    })
    await markClinicNotificationsRead(req, { notificationIds: ['notice-1', 'notice-2', 'notice-3'] })
    rows.clinicStaff = [{ ...staff }]
    const page = await readClinicNotifications(req, { mode: 'page', view: 'all' })
    expect(page).toMatchObject({
      unreadCount: 1,
      items: [
        { members: [{ notificationId: 'notice-1', readAt: null }] },
        { members: [{ notificationId: 'notice-2', readAt: expect.any(String) }] },
      ],
    })
  })

  it('deduplicates current source reads for a complete large group without truncating its members', async () => {
    const { req, rows, payload } = fixture()
    const original = rows.clinicNotificationOccurrences![0]!
    rows.clinicNotificationOccurrences = Array.from({ length: 111 }, (_, index) => ({
      ...original,
      id: index + 1,
      notificationId: `large-${index}`,
      sourceRecordId: 'missing-inquiry',
      sourceRecordKind: 'inquiry',
      eventType: 'patient_message_received',
      sourceOccurrenceKind: 'patient_message',
      sourceOccurrenceId: String(index),
    }))
    const page = await readClinicNotifications(req, { mode: 'page', view: 'unread' })
    expect(page).toMatchObject({ unreadCount: 1, items: [{ kind: 'patient_message_group' }] })
    if (page.mode !== 'page') throw new Error('Expected personal page')
    expect(page.items[0]!.members).toHaveLength(111)
    expect(payload.find.mock.calls.filter(([args]) => args.collection === 'patientClinicInquiries')).toHaveLength(1)
  })
})
