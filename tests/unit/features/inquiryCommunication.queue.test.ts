import type { Where } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { inquiryPackageTombstoneKey } from '@/features/inquiryAggregate/tombstones'
import { readClinicInquiryQueue } from '@/features/inquiryCommunication/service'
import { mockUsers } from '../helpers/mockUsers'
import { createMockPayload, createMockReq } from '../helpers/testHelpers'

const input = { lifecycle: 'all', limit: 25, unreadOnly: false } as const
const decisionAt = '2026-08-25T10:00:00.000Z'
const inquiry = {
  activitySequence: 2,
  clinic: 8,
  clinicNotificationSequence: 1,
  clinicUnreadEpoch: 0,
  clinicUnreadFloor: 0,
  createdAt: '2026-08-24T10:00:00.000Z',
  externalSequence: 1,
  fullName: 'Coral Patient',
  handlingStatus: 'contacted',
  id: 42,
  lastActivityAt: '2026-08-24T10:15:00.000Z',
  lifecycle: 'open',
  message: 'Synthetic original request.',
  patient: 77,
  retentionState: 'available',
  revision: 1,
}
const file = {
  boundMessage: 33,
  contentState: 'available',
  fileName: 'private-test-file.pdf',
  id: 17,
  inquiry: inquiry.id,
  verifiedMimeType: 'application/pdf',
}

type QueueRow = Record<string, unknown>
type QueueRecords = Record<string, readonly QueueRow[] | (() => readonly QueueRow[])>

const matchesWhere = (row: QueueRow, where: Where): boolean =>
  Object.entries(where).every(([field, condition]) => {
    if (Array.isArray(condition)) {
      if (field === 'and') return condition.every((clause) => matchesWhere(row, clause))
      if (field === 'or') return condition.some((clause) => matchesWhere(row, clause))
    }
    const value = field
      .split('.')
      .reduce<unknown>((item, key) => (item && typeof item === 'object' ? Reflect.get(item, key) : undefined), row)
    return Object.entries(condition).every(([operator, expected]) => {
      if (operator === 'exists') return (value != null) === expected
      if (operator === 'equals') return String(value) === String(expected)
      if (operator === 'not_equals') return String(value) !== String(expected)
      if (operator === 'in' && Array.isArray(expected)) return expected.map(String).includes(String(value))
      throw new Error(`Unsupported queue predicate: ${operator}`)
    })
  })

function clinicRequest(rows: QueueRecords) {
  const staff = mockUsers.clinic(5, 8)
  const payload = createMockPayload()
  const records: QueueRecords = {
    clinicStaff: [staff],
    clinics: [{ id: 8, name: 'Synthetic Clinic', status: 'approved' }],
    patientClinicInquiries: [inquiry],
    inquiryConversations: [{ inquiry: inquiry.id, id: 51 }],
    ...rows,
  }
  payload.find.mockImplementation(
    async ({
      collection,
      where,
      trash,
      page = 1,
      limit,
      pagination,
    }: {
      collection: string
      where: Where
      trash?: boolean
      page?: number
      limit?: number
      pagination?: boolean
    }) => {
      const source = records[collection] ?? []
      const rows = typeof source === 'function' ? source() : source
      const filter = trash || ['clinics', 'clinicGroups', 'clinicStaff', 'inquiryModerationCases'].includes(collection)
      const docs = rows.filter((row) => (trash || !row.deletedAt) && (!filter || matchesWhere(row, where)))
      return {
        docs: limit ? docs.slice((page - 1) * limit, page * limit) : docs,
        hasNextPage: pagination !== false && Boolean(limit && docs.length > page * limit),
      }
    },
  )
  return createMockReq(staff, payload)
}

describe('clinic inquiry queue visibility', () => {
  it('finds a match past a full batch without requesting counts for each page', async () => {
    const marker = 'Synthetic second batch'
    const req = clinicRequest({
      patientClinicInquiries: Array.from({ length: 101 }, (_, index) => ({
        ...inquiry,
        id: index + 1,
        message: index === 100 ? marker : inquiry.message,
      })),
    })
    const queue = await readClinicInquiryQueue(req, { ...input, query: marker })
    expect(queue.items).toMatchObject([{ id: '101', preview: marker }])
    expect(queue.nextCursor).toBeUndefined()
    const reads = vi.mocked(req.payload.find).mock.calls.map(([options]) => options)
    expect(reads.filter(({ collection }) => collection === 'patientClinicInquiries')).toMatchObject([
      { page: 1, limit: 100, pagination: false },
      { page: 2, limit: 100, pagination: false },
    ])
  })

  it.each(['hard-delete-pending', 'hard-deleted'])('keeps restored package data hidden after %s', async (operation) => {
    const req = clinicRequest({
      inquiryDeletionProofs: [
        { inquiryId: '42', operation, tombstoneKey: inquiryPackageTombstoneKey(inquiry.id, 'hard-deleted') },
      ],
    })
    const queue = await readClinicInquiryQueue(req, input)
    expect(queue.items).toMatchObject([
      { id: '42', binding: { kind: 'deleted-patient', canReply: false }, preview: '' },
    ])
    expect(queue.items[0]?.patientName).not.toBe(inquiry.fullName)
    for (const query of [inquiry.fullName, inquiry.message]) {
      expect((await readClinicInquiryQueue(req, { ...input, query })).items).toEqual([])
    }
    await expect(readClinicInquiryQueue(req, input, { excludeIdentityDeleted: true })).resolves.toMatchObject({
      items: [],
      unreadCount: 0,
    })
  })

  it('retains the original request but hides a restored identity after anonymization', async () => {
    const req = clinicRequest({
      inquiryDeletionProofs: [
        {
          inquiryId: '42',
          operation: 'anonymized',
          tombstoneKey: inquiryPackageTombstoneKey(inquiry.id, 'anonymized'),
        },
      ],
    })
    const queue = await readClinicInquiryQueue(req, { ...input, query: inquiry.message })
    expect(queue.items).toMatchObject([{ id: '42', binding: { kind: 'deleted-patient' }, preview: inquiry.message }])
    expect((await readClinicInquiryQueue(req, { ...input, query: inquiry.fullName })).items).toEqual([])
    expect((await readClinicInquiryQueue(req, input, { excludeIdentityDeleted: true })).items).toEqual([])
  })

  it('shows a bound attachment and the patient on their own inquiry', async () => {
    const req = clinicRequest({
      inquiryMessages: [{ attachment: file.id, id: 33, inquiry: 42, sequence: 2 }],
      inquiryAttachments: [file],
    })
    const queue = await readClinicInquiryQueue(req, { ...input, query: file.fileName })
    expect(queue.items).toMatchObject([
      { id: '42', patientName: inquiry.fullName, preview: file.fileName, binding: { kind: 'patient', canReply: true } },
    ])
  })

  it('keeps replies disabled for staff suspended on another inquiry', async () => {
    const req = clinicRequest({
      inquiryModerationCases: [
        {
          decisionAt,
          decisionOutcome: 'identity-messaging-suspended',
          inquiry: 54,
          affectedActorKind: 'clinic',
          affectedClinicStaff: 5,
        },
      ],
    })
    const queue = await readClinicInquiryQueue(req, input)
    expect(queue.items).toMatchObject([{ id: '42', binding: { kind: 'patient', canReply: false } }])
    expect(queue.items[0]?.moderationBadge).toBeUndefined()
  })

  it('keeps moderated attachment names out of search and preview', async () => {
    const req = clinicRequest({
      inquiryMessages: [{ attachment: file.id, id: 33, inquiry: 42, sequence: 2 }],
      inquiryAttachments: [file],
      inquiryModerationCases: [
        {
          decisionAt,
          decisionOutcome: 'content-restricted',
          inquiry: 42,
          targetAttachment: file.id,
          targetType: 'attachment',
        },
      ],
    })
    expect((await readClinicInquiryQueue(req, input)).items[0]?.preview).not.toBe(file.fileName)
    expect((await readClinicInquiryQueue(req, { ...input, query: file.fileName })).items).toEqual([])
  })

  it('keeps a visible message when its attachment is missing', async () => {
    const req = clinicRequest({
      inquiryMessages: [{ attachment: file.id, id: 33, inquiry: 42, sequence: 2, text: 'Visible reply' }],
    })
    expect((await readClinicInquiryQueue(req, input)).items).toMatchObject([{ id: '42', preview: 'Visible reply' }])
  })

  it.each([
    ['another inquiry', { ...file, inquiry: 93 }],
    ['another message', { ...file, boundMessage: 29 }],
    ['no message', { ...file, boundMessage: null }],
  ] as const)('hides an attachment linked to %s', async (_scope, attachment) => {
    const req = clinicRequest({
      inquiryMessages: [{ attachment: file.id, id: 33, inquiry: 42, sequence: 2 }],
      inquiryAttachments: [attachment],
    })
    expect((await readClinicInquiryQueue(req, input)).items[0]?.preview).not.toBe(file.fileName)
    expect((await readClinicInquiryQueue(req, { ...input, query: file.fileName })).items).toEqual([])
  })
})
