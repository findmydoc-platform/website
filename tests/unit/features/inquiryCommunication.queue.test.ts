import type { Where } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { inquiryContentTombstoneKey, inquiryPackageTombstoneKey } from '@/features/inquiryAggregate/tombstones'
import { readClinicInquiryQueue, readPatientInquiryQueue } from '@/features/inquiryCommunication/service'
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

function queueRequest(rows: QueueRecords, audience: 'clinic' | 'patient') {
  const staff = mockUsers.clinic(5, 8)
  const patient = mockUsers.patient(inquiry.patient)
  const payload = createMockPayload()
  const records: QueueRecords = {
    clinicStaff: [staff],
    clinics: [{ id: 8, name: 'Synthetic Clinic', status: 'approved' }],
    patients: [{ ...patient, firstName: 'Ada', lastName: 'Test' }],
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
  return createMockReq(audience === 'clinic' ? staff : patient, payload)
}

const clinicRequest = (rows: QueueRecords) => queueRequest(rows, 'clinic')
const patientRequest = (rows: QueueRecords) => queueRequest(rows, 'patient')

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

describe('patient inquiry queue visibility', () => {
  it.each([
    ['remains in the group', { group: 11 }, true],
    ['leaves the group', { group: null }, false],
    ['moves to a different group', { group: 12 }, false],
    ['loses participation', { group: 11, participationStatus: 'disabled' }, false],
  ] as const)('checks current access when the clinic %s while loading staff', async (_state, next, canReply) => {
    let current: QueueRow = { group: 11 }
    const req = patientRequest({
      clinics: () => [{ id: 8, name: 'Group clinic', status: 'approved', ...current }],
      clinicGroups: [{ id: 11 }],
      clinicStaff: () => {
        current = next
        return [{ ...mockUsers.clinic(5, 8), assignmentScope: 'group', clinic: null, group: 11 }]
      },
    })
    expect((await readPatientInquiryQueue(req)).items).toMatchObject([
      { id: '42', binding: { canReply }, clinic: { messagingAvailable: canReply } },
    ])
  })

  it('counts only projectable own inquiries after a stale restore', async () => {
    const req = patientRequest({
      patientClinicInquiries: [
        { ...inquiry, id: 68, patient: 88 },
        { ...inquiry, id: 67, revision: null },
        { ...inquiry, id: 66 },
        { ...inquiry, id: 65 },
        { ...inquiry, id: 64 },
        inquiry,
      ],
      inquiryConversations: [68, 67, 66, 65, 42].map((id) => ({ id: id + 10, inquiry: id })),
      inquiryDeletionProofs: [
        {
          inquiryId: '66',
          operation: 'hard-delete-pending',
          tombstoneKey: inquiryPackageTombstoneKey(66, 'hard-deleted'),
        },
        { inquiryId: '65', operation: 'anonymized', tombstoneKey: inquiryPackageTombstoneKey(65, 'anonymized') },
      ],
      inquiryMessages: [{ id: 33, inquiry: 42, sequence: 2, text: 'Personal reply.' }],
    })
    const queue = await readPatientInquiryQueue(req, { limit: 1 })
    expect(queue).toMatchObject({
      counts: { all: 1, closed: 0, open: 1 },
      items: [
        {
          binding: {
            kind: 'patient',
            canReply: true,
            conversationId: '52',
            patient: { id: '77', displayName: 'Ada Test' },
          },
          id: '42',
          preview: 'Personal reply.',
        },
      ],
      unreadCount: 1,
    })
    expect(queue.nextCursor).toBeUndefined()
  })

  it('preserves the error when no visible inquiry has a conversation', async () => {
    await expect(readPatientInquiryQueue(patientRequest({ inquiryConversations: [] }))).rejects.toMatchObject({
      kind: 'not-found',
    })
  })

  it('preserves the error when all conversations await cutover', async () => {
    await expect(
      readPatientInquiryQueue(
        patientRequest({
          patientClinicInquiries: [{ ...inquiry, externalSequence: null }],
        }),
      ),
    ).rejects.toMatchObject({ kind: 'invalid-state' })
  })

  it.each([
    ['closed', { patientClinicInquiries: [{ ...inquiry, lifecycle: 'closed' }] }],
    ['spam', { patientClinicInquiries: [{ ...inquiry, handlingStatus: 'spam', previousHandlingStatus: 'contacted' }] }],
    ['without ready staff', { clinicStaff: [] }],
    ['without a clinic', { clinics: [] }],
    [
      'restricted',
      { inquiryModerationCases: [{ decisionAt, decisionOutcome: 'conversation-restricted', inquiry: inquiry.id }] },
    ],
    [
      'subject to suspension on another inquiry',
      {
        inquiryModerationCases: [
          {
            affectedActorKind: 'patient',
            affectedPatient: inquiry.patient,
            decisionAt,
            decisionOutcome: 'identity-messaging-suspended',
            inquiry: 85,
          },
        ],
      },
    ],
  ] as const)('disables replies when the inquiry is %s', async (_state, records) => {
    const queue = await readPatientInquiryQueue(patientRequest(records))
    expect(queue.items).toMatchObject([{ id: '42', binding: { canReply: false }, handlingStatus: 'contacted' }])
  })

  it('keeps deleted messages and restricted attachment names out of the preview', async () => {
    const req = patientRequest({
      patientClinicInquiries: [inquiry, { ...inquiry, id: 43 }],
      inquiryConversations: [
        { inquiry: 42, id: 51 },
        { inquiry: 43, id: 52 },
      ],
      inquiryMessages: [
        { id: 32, inquiry: 43, sequence: 2, text: 'Erased example.' },
        { attachment: file.id, id: 33, inquiry: 42, sequence: 2 },
      ],
      inquiryAttachments: [file],
      inquiryDeletionProofs: [
        {
          inquiryId: '43',
          operation: 'hard-deleted',
          tombstoneKey: inquiryContentTombstoneKey(43, 'message', 32),
        },
      ],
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
    const queue = await readPatientInquiryQueue(req)
    expect(queue.items).toMatchObject([
      { id: '43', patientPresentation: { previewNotice: 'message-deleted' } },
      { id: '42', patientPresentation: { previewNotice: 'attachment-restricted' } },
    ])
    expect(queue.items[0]?.preview).not.toContain('Erased example.')
    expect(queue.items[1]?.preview).not.toContain(file.fileName)
  })
})
