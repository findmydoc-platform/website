import { describe, expect, it } from 'vitest'

import { inquiryPackageTombstoneKey } from '@/features/inquiryAggregate/tombstones'
import { readClinicInquiryQueue } from '@/features/inquiryCommunication/service'
import { mockUsers } from '../helpers/mockUsers'
import { createMockPayload, createMockReq } from '../helpers/testHelpers'

const input = { lifecycle: 'all', limit: 25, unreadOnly: false } as const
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

function clinicRequest(rows: Record<string, unknown[]>) {
  const staff = mockUsers.clinic(5, 8)
  const payload = createMockPayload()
  const records: Record<string, unknown[]> = {
    clinicStaff: [staff],
    clinics: [{ id: 8, name: 'Synthetic Clinic', status: 'approved' }],
    patientClinicInquiries: [inquiry],
    inquiryConversations: [{ inquiry: inquiry.id, id: 51 }],
    ...rows,
  }
  payload.find.mockImplementation(async ({ collection }: { collection: string }) => ({
    docs: records[collection] ?? [],
    hasNextPage: false,
  }))
  return createMockReq(staff, payload)
}

describe('clinic inquiry queue visibility', () => {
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
        { decisionOutcome: 'content-restricted', inquiry: 42, targetAttachment: file.id, targetType: 'attachment' },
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
