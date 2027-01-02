import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'

import config from '@payload-config'
import {
  addClinicInquiryNote,
  createVerifiedPatientInquiry,
  readClinicInquiryDetail,
  readClinicInquiryQueue,
  sendClinicInquiryMessage,
} from '@/features/inquiryCommunication/service'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import { createPublicClinicFixture } from '../fixtures/createPublicClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'
import {
  asClinicScopedPayloadUser,
  asPayloadPatientUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPatientTestUser,
} from '../fixtures/testUsers'

type TrashCollection = 'inquiryConversations' | 'inquiryInternalNotes' | 'inquiryMessages'

describe('inquiry communication native trash and restore', () => {
  let payload: Payload
  let clinicId: number
  let clinicReq: PayloadRequest
  let inquiryId: string
  let conversationId: number | string
  let messageId: number | string
  let noteId: number | string
  const createdInquiryIds: Array<number | string> = []
  const createdPatientIds: Array<number | string> = []
  const createdStaffIds: Array<number | string> = []
  const slugPrefix = testSlug('inquiryCommunication.trashRestore.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const city = (await payload.find({ collection: 'cities', depth: 0, limit: 1, overrideAccess: true })).docs[0]
    if (!city) throw new Error('Expected a baseline city for the trash and restore test.')

    const fixture = await createPublicClinicFixture(payload, city.id, { slugPrefix })
    clinicId = fixture.clinic.id

    const patient = await createPatientTestUser(payload, {
      createdPatientIds,
      emailPrefix: `${slugPrefix}-patient`,
      firstName: 'Trash',
      lastName: 'Patient',
    })
    const patientReq = await createLocalReq({}, payload)
    patientReq.user = asPayloadPatientUser(patient)

    const clinicStaff = await createClinicTestUser(payload, {
      createdStaffIds,
      emailPrefix: `${slugPrefix}-staff`,
      firstName: 'Trash',
      lastName: 'Clinician',
    })
    clinicReq = await createLocalReq({}, payload)
    clinicReq.user = await asClinicScopedPayloadUser(payload, clinicStaff, clinicId)

    const created = await createVerifiedPatientInquiry(patientReq, {
      clinicId: String(clinicId),
      consent: true,
      doctorId: String(fixture.doctor.id),
      idempotencyKey: `${slugPrefix}-create`,
      message: 'Synthetic inquiry for native trash and restore evidence.',
      phoneNumber: '+493000000033',
      treatmentTimeline: 'within_two_weeks',
    })
    inquiryId = created.inquiry.id
    createdInquiryIds.push(inquiryId)

    await sendClinicInquiryMessage(clinicReq, {
      expectedRevision: created.inquiry.revision,
      idempotencyKey: `${slugPrefix}-message`,
      inquiryId,
      text: 'Synthetic message restored through native Payload trash.',
    })
    await addClinicInquiryNote(clinicReq, {
      idempotencyKey: `${slugPrefix}-note`,
      inquiryId,
      text: 'Synthetic note restored through native Payload trash.',
    })

    const [conversations, messages, notes] = await Promise.all([
      payload.find({
        collection: 'inquiryConversations' as never,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { inquiry: { equals: inquiryId } },
      }),
      payload.find({
        collection: 'inquiryMessages' as never,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { inquiry: { equals: inquiryId } },
      }),
      payload.find({
        collection: 'inquiryInternalNotes' as never,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { inquiry: { equals: inquiryId } },
      }),
    ])
    const conversation = conversations.docs[0] as { id?: number | string } | undefined
    const message = messages.docs[0] as { id?: number | string } | undefined
    const note = notes.docs[0] as { id?: number | string } | undefined
    if (!conversation?.id || !message?.id || !note?.id) {
      throw new Error('Expected the complete synthetic conversation before testing trash behavior.')
    }
    conversationId = conversation.id
    messageId = message.id
    noteId = note.id
  }, 60_000)

  afterAll(async () => {
    for (const collection of [
      'inquiryAuditEvents',
      'inquiryReadPositions',
      'inquiryMessages',
      'inquiryInternalNotes',
      'inquiryAttachments',
      'inquiryConversations',
    ] as const) {
      await payload.delete({
        collection: collection as never,
        overrideAccess: true,
        trash: true,
        where: { inquiry: { in: createdInquiryIds } },
      })
    }
    for (const id of createdInquiryIds) {
      await payload.delete({ collection: 'patientClinicInquiries', id, overrideAccess: true, trash: true })
    }
    await cleanupTrackedUsers(payload, { patientIds: createdPatientIds, staffIds: createdStaffIds })
    await cleanupClinicFixture(payload, clinicId)
  })

  it('refreshes the queue and search after trashing and restoring only the latest note', async () => {
    const input = { lifecycle: 'all', limit: 1, unreadOnly: false } as const
    const note = 'Synthetic note restored through native Payload trash.'
    const search = { ...input, query: note }
    const before = await readClinicInquiryQueue(clinicReq, input)
    const matches = await readClinicInquiryQueue(clinicReq, search)
    expect(before.items).toMatchObject([{ id: inquiryId, preview: note }])
    expect(matches.items).toEqual(before.items)
    const target = { collection: 'inquiryInternalNotes', id: noteId, depth: 0, overrideAccess: true } as const
    await payload.update({ ...target, data: { deletedAt: new Date().toISOString() } })
    const hidden = await readClinicInquiryQueue(clinicReq, { ...input, knownChangeCursor: before.changeCursor })
    const excluded = await readClinicInquiryQueue(clinicReq, { ...search, knownChangeCursor: matches.changeCursor })
    await payload.update({ ...target, data: { deletedAt: null }, trash: true })
    expect(hidden).toMatchObject({
      unchanged: false,
      items: [{ id: inquiryId, preview: 'Synthetic message restored through native Payload trash.' }],
    })
    expect(excluded).toMatchObject({ unchanged: false, items: [] })
    await expect(
      readClinicInquiryQueue(clinicReq, { ...input, knownChangeCursor: hidden.changeCursor }),
    ).resolves.toMatchObject({
      unchanged: false,
      items: before.items,
    })
    await expect(
      readClinicInquiryQueue(clinicReq, { ...search, knownChangeCursor: excluded.changeCursor }),
    ).resolves.toMatchObject({
      unchanged: false,
      items: matches.items,
    })
  })

  it('hides trashed domain records and restores the same records to normal reads', async () => {
    const records: Array<{ collection: TrashCollection; id: number | string }> = [
      { collection: 'inquiryMessages', id: messageId },
      { collection: 'inquiryInternalNotes', id: noteId },
      { collection: 'inquiryConversations', id: conversationId },
    ]
    const beforeTrash = await readClinicInquiryDetail(clinicReq, { inquiryId })
    expect(beforeTrash.inquiry.binding).toMatchObject({
      conversationId: String(conversationId),
      kind: 'patient',
    })
    expect(beforeTrash.inquiry.timeline.map((item) => item.id)).toEqual(
      expect.arrayContaining([`message:${String(messageId)}`, `note:${String(noteId)}`]),
    )

    const trashedAt = new Date().toISOString()
    for (const record of records) {
      await payload.update({
        collection: record.collection as never,
        data: { deletedAt: trashedAt },
        depth: 0,
        id: record.id,
        overrideAccess: true,
      } as never)
    }

    const whileTrashed = await readClinicInquiryDetail(clinicReq, { inquiryId })
    expect(whileTrashed.inquiry.binding).toEqual({ canReply: false, kind: 'guest' })
    expect(whileTrashed.inquiry.timeline.map((item) => item.id)).not.toContain(`message:${String(messageId)}`)
    expect(whileTrashed.inquiry.timeline.map((item) => item.id)).not.toContain(`note:${String(noteId)}`)

    const input = { lifecycle: 'all', limit: 1, unreadOnly: false } as const
    const queueWhileTrashed = await readClinicInquiryQueue(clinicReq, input)
    expect(queueWhileTrashed.items).toMatchObject([
      { id: inquiryId, binding: { kind: 'guest' }, latestActivityKind: 'system-event' },
    ])
    await expect(
      readClinicInquiryQueue(clinicReq, { ...input, query: 'Synthetic note restored through native Payload trash.' }),
    ).resolves.toMatchObject({ items: [] })

    for (const record of records) {
      const normal = await payload.find({
        collection: record.collection as never,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { id: { equals: record.id } },
      })
      expect(normal.docs).toHaveLength(0)
      const trashed = (await payload.findByID({
        collection: record.collection as never,
        depth: 0,
        id: record.id,
        overrideAccess: true,
        trash: true,
      } as never)) as unknown as { deletedAt?: null | string; id: number | string }
      expect(trashed).toMatchObject({ id: record.id })
      expect(trashed.deletedAt).toEqual(expect.any(String))
    }

    for (const record of [...records].reverse()) {
      const restored = (await payload.update({
        collection: record.collection as never,
        data: { deletedAt: null },
        depth: 0,
        id: record.id,
        overrideAccess: true,
        trash: true,
      } as never)) as unknown as { deletedAt?: null | string; id: number | string }
      expect(restored).toMatchObject({ deletedAt: null, id: record.id })
    }

    const restoredQueue = await readClinicInquiryQueue(clinicReq, {
      ...input,
      knownChangeCursor: queueWhileTrashed.changeCursor,
    })
    expect(restoredQueue).toMatchObject({
      items: [
        {
          id: inquiryId,
          binding: { kind: 'patient' },
          preview: 'Synthetic note restored through native Payload trash.',
        },
      ],
      unchanged: false,
    })
    const restoredDetail = await readClinicInquiryDetail(clinicReq, { inquiryId })
    expect(restoredDetail.inquiry.binding).toMatchObject({
      conversationId: String(conversationId),
      kind: 'patient',
    })
    expect(restoredDetail.inquiry.timeline.map((item) => item.id)).toEqual(
      expect.arrayContaining([`message:${String(messageId)}`, `note:${String(noteId)}`]),
    )
  })
})
