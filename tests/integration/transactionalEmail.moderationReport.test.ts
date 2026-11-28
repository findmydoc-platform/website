import http from 'node:http'
import https from 'node:https'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createLocalReq,
  getPayload,
  type CollectionAfterChangeHook,
  type CollectionBeforeChangeHook,
  type Payload,
  type PayloadRequest,
} from 'payload'
import config from '@payload-config'
import { createVerifiedPatientInquiry, updateClinicInquiryState } from '@/features/inquiryCommunication/service'
import { createInquiryModerationReport, InquiryModerationServiceError } from '@/features/inquiryModeration/service'
import { bindTransactionalEmail } from '@/features/transactionalEmail/payloadIntegration'
import activationRegistry from '@/features/transactionalEmail/activationRegistry.json'
import { createTransactionalEmailWorker } from '@/features/transactionalEmail/worker'
import type { DeliveryAdapter, DeliveryLog } from '@/features/transactionalEmail/delivery'
import { runOwnedTransaction } from '@/features/transactionalEmail/transactions'
import { TransactionalEmailError } from '@/features/transactionalEmail/errors'
import { bindPayloadCommandCatalog } from '@/features/transactionalEmail/payloadCatalog'
import { openStorageCapability } from '@/features/transactionalEmail/capability'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'
import { cleanupTransactionalEmailFixtures } from '../fixtures/cleanupTransactionalEmailFixtures'
import { loseConfirmationAfterRollbackOnce } from '../fixtures/rollbackConfirmationFailure'
import {
  replaceClinicTestUserAssignment,
  asClinicScopedPayloadUser,
  asPayloadPatientUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPatientTestUser,
} from '../fixtures/testUsers'

vi.mock('@payloadcms/storage-s3', () => ({ s3Storage: () => (incoming: unknown) => incoming }))

describe('authoritative moderation report receipt', () => {
  let payload: Payload
  let patientReq: PayloadRequest
  let clinicReq: PayloadRequest
  let otherClinicReq: PayloadRequest
  let clinicId: number
  let doctorId: number
  const inquiryIds: string[] = []
  const patientIds: Array<number | string> = []
  const staffIds: Array<number | string> = []
  const references: string[] = []
  const prefix = testSlug('transactionalEmail.moderationReport.test.ts')
  const declaredActivationRecords = activationRegistry.records

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const city = (await payload.find({ collection: 'cities', depth: 0, limit: 1, overrideAccess: true })).docs[0]
    if (!city) throw new Error('Expected baseline city')
    const fixture = await createClinicFixture(payload, city.id, { slugPrefix: prefix })
    clinicId = fixture.clinic.id
    doctorId = fixture.doctor.id
    const patient = await createPatientTestUser(payload, {
      createdPatientIds: patientIds,
      emailPrefix: `${prefix}-patient`,
      firstName: 'ForbiddenPatientName',
    })
    patientReq = await createLocalReq({}, payload)
    patientReq.user = asPayloadPatientUser(patient)
    const clinic = await createClinicTestUser(payload, { createdStaffIds: staffIds, emailPrefix: `${prefix}-clinic` })
    clinicReq = await createLocalReq({}, payload)
    clinicReq.user = await asClinicScopedPayloadUser(payload, clinic, clinicId)
    const other = await createClinicTestUser(payload, { createdStaffIds: staffIds, emailPrefix: `${prefix}-other` })
    otherClinicReq = await createLocalReq({}, payload)
    otherClinicReq.user = await asClinicScopedPayloadUser(payload, other, clinicId)
  }, 60_000)

  beforeEach(async () => {
    const patient = await createPatientTestUser(payload, {
      createdPatientIds: patientIds,
      emailPrefix: `${prefix}-patient-${patientIds.length}`,
      firstName: 'ForbiddenPatientName',
    })
    patientReq = await createLocalReq({}, payload)
    patientReq.user = asPayloadPatientUser(patient)
    vi.stubEnv('CI', 'false')
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://website.example.test')
    vi.stubEnv('CLINIC_DASHBOARD_URL', 'https://dashboard.example.test')
    const deny = () => {
      throw new Error('External network forbidden')
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(deny)
    vi.spyOn(http, 'request').mockImplementation(deny)
    vi.spyOn(https, 'request').mockImplementation(deny)
  })

  afterEach(() => {
    activationRegistry.records = declaredActivationRecords
    expect(globalThis.fetch).not.toHaveBeenCalled()
    expect(http.request).not.toHaveBeenCalled()
    expect(https.request).not.toHaveBeenCalled()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  afterAll(async () => {
    if (!payload) return
    await cleanupTransactionalEmailFixtures(payload, references)
    for (const collection of [
      'inquiryModerationEvents',
      'inquiryModerationCases',
      'inquiryAuditEvents',
      'inquiryReadPositions',
      'inquiryMessages',
      'inquiryConversations',
    ] as const) {
      await payload.delete({ collection, overrideAccess: true, where: { inquiry: { in: inquiryIds } } })
    }
    for (const id of inquiryIds)
      await payload.delete({ collection: 'patientClinicInquiries', id, overrideAccess: true })
    await cleanupTrackedUsers(payload, { patientIds, staffIds })
    await payload.delete({ collection: 'doctors', overrideAccess: true, where: { clinic: { equals: clinicId } } })
    await payload.delete({ collection: 'clinics', id: clinicId, overrideAccess: true })
  })

  async function reportInputFor(
    category:
      | 'privacy-concern'
      | 'other'
      | 'harassment-threats'
      | 'spam-fraud-impersonation'
      | 'suspected-illegal-content' = 'privacy-concern',
    journeyLocale?: 'de' | 'en',
  ) {
    const created = await createVerifiedPatientInquiry(patientReq, {
      clinicId: String(clinicId),
      doctorId: String(doctorId),
      consent: true,
      idempotencyKey: `${prefix}-inquiry-${inquiryIds.length}`,
      journeyLocale,
      message: 'ForbiddenHealthDetails',
      phoneNumber: '+493000000001',
    })
    inquiryIds.push(created.inquiry.id)
    if (journeyLocale) patientReq.headers.set('x-findmydoc-ui-copy-locale', journeyLocale === 'de' ? 'en' : 'de')
    const conversation = (
      await payload.find({
        collection: 'inquiryConversations',
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { inquiry: { equals: created.inquiry.id } },
      })
    ).docs[0]
    if (!conversation) throw new Error('Expected conversation')
    return {
      category,
      description: 'ForbiddenReportDescription',
      inquiryId: created.inquiry.id,
      idempotencyKey: `${prefix}-report-${inquiryIds.length}`,
      targetId: String(conversation.id),
      targetType: 'conversation' as const,
    }
  }

  async function report(
    actorReq = patientReq,
    category: Parameters<typeof reportInputFor>[0] = 'privacy-concern',
    journeyLocale?: 'de' | 'en',
  ) {
    const reportInput = await reportInputFor(category, journeyLocale)
    const receipt = await createInquiryModerationReport(actorReq, reportInput)
    const event = (
      await payload.find({
        collection: 'inquiryModerationEvents',
        req: actorReq,
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: {
          and: [{ moderationCase: { equals: receipt.reportId } }, { eventType: { equals: 'report-received' } }],
        },
      })
    ).docs[0]
    if (!event) throw new Error('Expected report event')
    references.push(`v1|moderation-event|${event.id}|reporter`)
    return { inquiryId: reportInput.inquiryId, eventId: event.id, caseId: receipt.reportId, reportInput, receipt }
  }

  it.each(['de', 'en'] as const)(
    'delivers the neutral report receipt in the original %s inquiry language',
    async (locale) => {
      const source = await report(patientReq, 'privacy-concern', locale)
      const command = {
        type: 'moderation.report-received' as const,
        moderationEventId: source.eventId,
        recipientSlot: 'reporter' as const,
      }
      const accepted = await bindTransactionalEmail(patientReq).accept(command)
      await expect(bindTransactionalEmail(patientReq).accept(command)).resolves.toMatchObject({
        operationId: accepted.operationId,
        deduplicated: true,
      })
      const delivery: DeliveryAdapter = {
        deliver: vi.fn<DeliveryAdapter['deliver']>(async () => ({
          type: 'accepted',
          messageId: 'fake-report-receipt',
        })),
      }
      await createTransactionalEmailWorker(await createLocalReq({}, payload), {
        delivery,
        suppression: async () => 'cleared',
      }).run(accepted.operationId)
      expect(delivery.deliver).toHaveBeenCalledOnce()
      const message = vi.mocked(delivery.deliver).mock.calls[0]![0]
      expect(message.recipientAddress).toBe(recipientEmail(patientReq))
      expect(message.subject.trim()).not.toHaveLength(0)
      expect(message.html).toContain(message.subject)
      expect(message.text.toLowerCase()).toContain(message.subject.toLowerCase())
      expect(message.html).toContain(`lang="${locale}"`)
      const actionUrl = `https://website.example.test${locale === 'en' ? '/en' : ''}/patient/inquiries/${source.inquiryId}`
      expect(message.html).toContain(`href="${actionUrl}"`)
      expect(message.text).toContain(actionUrl)
      for (const forbidden of [
        'ForbiddenPatientName',
        'ForbiddenHealthDetails',
        'ForbiddenReportDescription',
        'moderationCase',
        'targetType',
      ]) {
        expect(message.html).not.toContain(forbidden)
        expect(message.text).not.toContain(forbidden)
      }
    },
  )

  const commandFor = (eventId: number) => ({
    type: 'moderation.report-received' as const,
    moderationEventId: eventId,
    recipientSlot: 'reporter' as const,
  })

  function recipientEmail(req: PayloadRequest): string {
    if (!req.user || !('email' in req.user) || typeof req.user.email !== 'string')
      throw new Error('Expected a participant email')
    return req.user.email
  }

  async function deliver(operationId: string, adapter?: DeliveryAdapter, now?: () => number) {
    const logs: DeliveryLog[] = []
    const delivery: DeliveryAdapter = adapter ?? {
      deliver: vi.fn<DeliveryAdapter['deliver']>(async () => ({ type: 'accepted', messageId: 'fake-receipt' })),
    }
    await createTransactionalEmailWorker(await createLocalReq({}, payload), {
      delivery,
      suppression: async () => 'cleared',
      log: (event) => logs.push(event),
      now,
    }).run(operationId)
    return { delivery, logs }
  }

  async function storedReceipt(eventId: number) {
    return runOwnedTransaction(await createLocalReq({}, payload), async (_, transactionID) => {
      const capability = openStorageCapability(transactionID)
      try {
        const req = await createLocalReq(
          { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
          payload,
        )
        const outbox = await payload.find({
          collection: 'transactionalEmailOutbox',
          req,
          overrideAccess: true,
          pagination: false,
          where: { operationReference: { equals: `v1|moderation-event|${eventId}|reporter` } },
        })
        const events = outbox.docs.length
          ? await payload.find({
              collection: 'transactionalEmailEvents',
              overrideAccess: true,
              depth: 0,
              pagination: false,
              req,
              sort: 'sequence',
              where: { outbox: { in: outbox.docs.map((doc) => doc.id) } },
            })
          : { docs: [] }
        return { ...outbox, events: events.docs }
      } finally {
        capability.close()
      }
    })
  }

  async function committedState(inquiryId: string) {
    const cases = await payload.find({
      collection: 'inquiryModerationCases',
      overrideAccess: true,
      depth: 0,
      pagination: false,
      where: { inquiry: { equals: inquiryId } },
    })
    const audits = await payload.find({
      collection: 'inquiryModerationEvents',
      overrideAccess: true,
      depth: 0,
      pagination: false,
      where: { inquiry: { equals: inquiryId } },
    })
    const mail = await runOwnedTransaction(await createLocalReq({}, payload), async (_, transactionID) => {
      const capability = openStorageCapability(transactionID)
      try {
        const req = await createLocalReq(
          { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
          payload,
        )
        const operations = await payload.find({
          collection: 'transactionalEmailOutbox',
          overrideAccess: true,
          depth: 0,
          pagination: false,
          req,
          where: { commandType: { equals: 'moderation.report-received' } },
        })
        const events = operations.docs.length
          ? await payload.find({
              collection: 'transactionalEmailEvents',
              overrideAccess: true,
              depth: 0,
              pagination: false,
              req,
              where: { outbox: { in: operations.docs.map((doc) => doc.id) } },
            })
          : { docs: [] }
        return { operations: operations.docs, events: events.docs }
      } finally {
        capability.close()
      }
    })
    return { cases: cases.docs, audits: audits.docs, ...mail }
  }

  async function withBeforeHook<Result>(
    collection: 'transactionalEmailOutbox' | 'transactionalEmailEvents' | 'inquiryModerationEvents',
    hook: CollectionBeforeChangeHook,
    work: () => Promise<Result>,
  ): Promise<Result> {
    const hooks = payload.collections[collection].config.hooks
    const original = hooks.beforeChange
    hooks.beforeChange = [...(original ?? []), hook]
    try {
      return await work()
    } finally {
      hooks.beforeChange = original
    }
  }

  it('reuses one committed report, immutable audit and operation on a normal domain replay', async () => {
    const source = await report()
    const before = await committedState(source.inquiryId)
    await expect(createInquiryModerationReport(patientReq, source.reportInput)).resolves.toEqual(source.receipt)
    expect(Object.keys(source.receipt).sort()).toEqual(['received', 'reportId'])
    expect(await committedState(source.inquiryId)).toEqual(before)
    expect(before.cases).toHaveLength(1)
    expect(before.audits).toHaveLength(1)
    for (const audit of before.audits)
      for (const forbidden of [
        'recipientAddress',
        'operationReference',
        'operationId',
        'actionUrl',
        'description',
        'ForbiddenPatientName',
        'ForbiddenHealthDetails',
        'ForbiddenReportDescription',
      ])
        expect(JSON.stringify(audit)).not.toContain(forbidden)
  })

  it('preserves the report target error when rollback confirmation fails', async () => {
    const input = await reportInputFor()
    const rollbackFailure = loseConfirmationAfterRollbackOnce(payload.db)

    const submission = createInquiryModerationReport(patientReq, { ...input, targetId: '2147483647' })
    await expect(submission).rejects.toBeInstanceOf(InquiryModerationServiceError)
    await expect(submission).rejects.toMatchObject({
      kind: 'not-found',
      message: 'The report target does not exist.',
    })
    expect(rollbackFailure).toHaveBeenCalledOnce()
  })

  it('receives a report without email acceptance while that command is inactive', async () => {
    const input = await reportInputFor()
    const before = await committedState(input.inquiryId)
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
    vi.stubEnv('VERCEL_ENV', 'production')
    activationRegistry.records = declaredActivationRecords.filter(
      (record) => record.commandType !== 'moderation.report-received',
    )
    const originalContext = { ...patientReq.context, inquiryModerationCommand: 'previous', retained: true }
    patientReq.context = { ...originalContext }

    const receipt = await createInquiryModerationReport(patientReq, input)

    expect(receipt).toEqual({ received: true, reportId: expect.any(String) })
    const observed = await committedState(input.inquiryId)
    expect(observed.cases.map((moderationCase) => String(moderationCase.id))).toEqual([receipt.reportId])
    expect(observed.audits.map((event) => event.eventType)).toEqual(['report-received'])
    expect(observed.operations).toEqual(before.operations)
    expect(observed.events).toEqual(before.events)
    expect(patientReq.context).toMatchObject({ inquiryModerationCommand: 'previous', retained: true })
    expect(patientReq.transactionID).toBeUndefined()
  })

  it.each(['catalog', 'operation', 'first-event', 'commit'] as const)(
    'rolls the report, audit and mail back when %s fails unexpectedly',
    async (boundary) => {
      const input = await reportInputFor()
      const before = await committedState(input.inquiryId)
      const fail = async () => {
        throw new Error('Synthetic storage failure')
      }
      const submit = () => createInquiryModerationReport(patientReq, input)
      if (boundary === 'commit') {
        const commitFailure = vi.spyOn(payload.db, 'commitTransaction').mockImplementationOnce(fail)
        await expect(submit()).rejects.toMatchObject({
          name: 'InquiryModerationServiceError',
          kind: 'unavailable',
          message: 'The report could not be committed.',
        })
        commitFailure.mockRestore()
      } else if (boundary === 'catalog') {
        const find = payload.find.bind(payload)
        vi.spyOn(payload, 'find').mockImplementation(async (options) => {
          if (options.collection === 'inquiryModerationEvents' && options.req?.transactionID)
            throw new Error('Synthetic source read failure')
          return find(options)
        })
        await expect(submit()).rejects.toMatchObject({
          name: 'InquiryModerationServiceError',
          kind: 'unavailable',
          message: 'The report could not be committed.',
        })
        vi.mocked(payload.find).mockRestore()
      } else {
        await withBeforeHook(
          boundary === 'operation' ? 'transactionalEmailOutbox' : 'transactionalEmailEvents',
          fail,
          async () => {
            await expect(submit()).rejects.toMatchObject({
              name: 'InquiryModerationServiceError',
              kind: 'unavailable',
              message: 'The report could not be committed.',
            })
          },
        )
      }
      expect(await committedState(input.inquiryId)).toEqual(before)
    },
  )

  it.each([1, 3] as const)(
    'repeats the complete callback after a serialization conflict, bounded to %s injected failures',
    async (failures) => {
      const input = await reportInputFor()
      const before = await committedState(input.inquiryId)
      let attempted = 0
      let attemptedCaseWrites = 0
      const hooks = payload.collections.inquiryModerationCases.config.hooks
      const original = hooks.afterChange
      hooks.afterChange = [
        ...(original ?? []),
        async ({ doc }) => {
          attemptedCaseWrites++
          return doc
        },
      ]
      try {
        await withBeforeHook(
          'transactionalEmailEvents',
          async ({ data }) => {
            if (data.type === 'command.accepted' && attempted++ < failures)
              throw Object.assign(new Error('Synthetic serialization conflict'), { code: '40001' })
            return data
          },
          async () => {
            if (failures === 3)
              await expect(createInquiryModerationReport(patientReq, input)).rejects.toMatchObject({
                name: 'InquiryModerationServiceError',
                kind: 'conflict',
                message: 'The report could not be committed.',
              })
            else {
              const receipt = await createInquiryModerationReport(patientReq, input)
              const observed = await committedState(input.inquiryId)
              expect(observed.cases.map((doc) => String(doc.id))).toEqual([receipt.reportId])
              expect(observed.audits).toHaveLength(1)
              references.push(`v1|moderation-event|${observed.audits[0]!.id}|reporter`)
              expect(observed.operations).toHaveLength(before.operations.length + 1)
              expect(observed.events).toHaveLength(before.events.length + 1)
            }
          },
        )
        expect(attemptedCaseWrites).toBe(failures === 3 ? 3 : 2)
        expect(attempted).toBe(failures === 3 ? 3 : 2)
        if (failures === 3) expect(await committedState(input.inquiryId)).toEqual(before)
      } finally {
        hooks.afterChange = original
      }
    },
  )

  it('keeps the public report receipt pending and all four records invisible until commit finishes', async () => {
    const input = await reportInputFor()
    const before = await committedState(input.inquiryId)
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const reached = new Promise<void>((resolve) => {
      entered = resolve
    })
    const commit = payload.db.commitTransaction.bind(payload.db)
    vi.spyOn(payload.db, 'commitTransaction').mockImplementationOnce(async (transactionID) => {
      entered()
      await gate
      await commit(transactionID)
    })
    let returned = false
    const pending = createInquiryModerationReport(patientReq, input).then((receipt) => {
      returned = true
      return receipt
    })
    await reached
    try {
      expect(returned).toBe(false)
      expect(await committedState(input.inquiryId)).toEqual(before)
    } finally {
      release()
    }
    const receipt = await pending
    const after = await committedState(input.inquiryId)
    expect(after.cases.map((doc) => String(doc.id))).toEqual([receipt.reportId])
    expect(after.audits).toHaveLength(1)
    references.push(`v1|moderation-event|${after.audits[0]!.id}|reporter`)
    expect(after.operations).toHaveLength(before.operations.length + 1)
    expect(after.events).toHaveLength(before.events.length + 1)
  })

  it('converges concurrent identical report submissions on one report, audit and logical operation', async () => {
    const input = await reportInputFor()
    const before = await committedState(input.inquiryId)
    const otherReq = await createLocalReq({}, payload)
    otherReq.user = patientReq.user
    const [first, second] = await Promise.all([
      createInquiryModerationReport(patientReq, input),
      createInquiryModerationReport(otherReq, input),
    ])
    expect(first).toEqual(second)
    const after = await committedState(input.inquiryId)
    expect(after.cases).toHaveLength(1)
    expect(after.audits).toHaveLength(1)
    references.push(`v1|moderation-event|${after.audits[0]!.id}|reporter`)
    expect(after.operations).toHaveLength(before.operations.length + 1)
    expect(after.events).toHaveLength(before.events.length + 1)
  })

  it('atomically accepts the report receipt from the normal domain report command', async () => {
    const source = await report()
    const stored = await storedReceipt(source.eventId)
    expect(stored.docs).toHaveLength(1)
    expect(stored.docs[0]).toMatchObject({ state: 'queued', latestEventSequence: 1 })
    const { delivery } = await deliver(String(stored.docs[0]!.id))
    expect(delivery.deliver).toHaveBeenCalledOnce()
    expect(vi.mocked(delivery.deliver).mock.calls[0]![0].recipientAddress).toBe(recipientEmail(patientReq))
  })

  it('commits a valid clinic report with terminal scrubbed suppression when delivery eligibility is lost', async () => {
    const hooks = payload.collections.inquiryModerationEvents.config.hooks
    const original = hooks.afterChange
    const loseEligibility: CollectionAfterChangeHook = async ({ doc, req }) => {
      if (doc.eventType === 'report-received')
        await payload.update({
          collection: 'clinicStaff',
          id: clinicReq.user!.id,
          data: { authSync: { status: 'failed' } },
          overrideAccess: true,
          context: { skipClinicStaffAuthSync: true },
          req,
        })
      return doc
    }
    hooks.afterChange = [...(original ?? []), loseEligibility]
    try {
      const source = await report(clinicReq)
      const stored = await storedReceipt(source.eventId)
      expect(stored.docs).toHaveLength(1)
      expect(stored.docs[0]).toMatchObject({
        state: 'suppressed',
        latestEventSequence: 3,
        attemptCount: 0,
        commandPayload: null,
        recipientAddress: null,
      })
      expect(stored.docs[0]!.terminalAt).toBe(stored.docs[0]!.createdAt)
      expect(stored.docs[0]!.scrubbedAt).toBe(stored.docs[0]!.createdAt)
      for (const field of [
        'commandPayload',
        'recipientAddress',
        'preparedSubject',
        'preparedHtml',
        'preparedText',
        'preparedProviderRequest',
        'nextAttemptAt',
        'leaseToken',
        'leaseExpiresAt',
      ] as const)
        expect(stored.docs[0]![field]).toBeNull()
      expect(
        stored.events.map(({ sequence, type, source, outcomeCode }) => ({ sequence, type, source, outcomeCode })),
      ).toEqual([
        { sequence: 1, type: 'command.accepted', source: 'command', outcomeCode: null },
        { sequence: 2, type: 'delivery.suppressed', source: 'command', outcomeCode: 'ineligible' },
        { sequence: 3, type: 'payload.scrubbed', source: 'command', outcomeCode: null },
      ])
      await expect(bindTransactionalEmail(otherClinicReq).accept(commandFor(source.eventId))).rejects.toMatchObject({
        code: 'access-denied',
      })
      await expect(bindTransactionalEmail(clinicReq).accept(commandFor(source.eventId))).resolves.toMatchObject({
        operationId: String(stored.docs[0]!.id),
        deduplicated: true,
      })
      const { delivery } = await deliver(String(stored.docs[0]!.id))
      expect(delivery.deliver).not.toHaveBeenCalled()
    } finally {
      hooks.afterChange = original
      await payload.update({
        collection: 'clinicStaff',
        id: clinicReq.user!.id,
        data: { authSync: { status: 'synced' } },
        overrideAccess: true,
        context: { skipClinicStaffAuthSync: true },
      })
    }
  })

  it('rejects another access-ready staff member and anonymous callers instead of choosing a clinic-wide recipient', async () => {
    const source = await report(clinicReq)
    await expect(bindTransactionalEmail(otherClinicReq).accept(commandFor(source.eventId))).rejects.toMatchObject({
      code: 'access-denied',
    })
    await expect(
      bindTransactionalEmail(await createLocalReq({}, payload)).accept(commandFor(source.eventId)),
    ).rejects.toMatchObject({ code: 'access-denied' })
    await expect(bindTransactionalEmail(patientReq).accept(commandFor(source.eventId))).rejects.toMatchObject({
      code: 'access-denied',
    })
  })

  it('denies terminal initialization and terminal event appends under ordinary command storage authority', async () => {
    const source = await report()
    const stored = (await storedReceipt(source.eventId)).docs[0]!
    const attempt = (work: (req: PayloadRequest) => Promise<unknown>) =>
      runOwnedTransaction(patientReq, async (_, transactionID) => {
        const capability = openStorageCapability(transactionID)
        try {
          const req = await createLocalReq(
            { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
            payload,
          )
          return await work(req)
        } finally {
          capability.close()
        }
      })
    await expect(
      attempt((req) =>
        payload.create({
          collection: 'transactionalEmailOutbox',
          overrideAccess: true,
          req,
          data: {
            commandType: stored.commandType,
            operationReference: stored.operationReference,
            recipientDigest: stored.recipientDigest,
            providerIdempotencyKey: stored.providerIdempotencyKey,
            runtimeEnvironment: stored.runtimeEnvironment,
            deliveryDeadline: stored.deliveryDeadline,
            createdAt: stored.createdAt,
            state: 'suppressed',
            latestEventSequence: 3,
            attemptCount: 0,
            terminalAt: stored.createdAt,
            scrubbedAt: stored.createdAt,
            commandPayload: null,
            recipientAddress: null,
          },
        }),
      ),
    ).rejects.toMatchObject({ code: 'access-denied' })
    await expect(
      attempt((req) =>
        payload.create({
          collection: 'transactionalEmailEvents',
          overrideAccess: true,
          req,
          data: {
            outbox: stored.id,
            sequence: 2,
            type: 'delivery.suppressed',
            source: 'command',
            outcomeCode: 'ineligible',
          },
        }),
      ),
    ).rejects.toMatchObject({ code: 'access-denied' })
    const after = await storedReceipt(source.eventId)
    expect(after.docs).toEqual([stored])
    expect(after.events).toHaveLength(1)
  })

  it.each(['delivery.suppressed', 'payload.scrubbed'] as const)(
    'rolls the valid report and all terminal storage back when %s fails',
    async (type) => {
      const input = await reportInputFor()
      const before = await committedState(input.inquiryId)
      const hooks = payload.collections.inquiryModerationEvents.config.hooks
      const original = hooks.afterChange
      hooks.afterChange = [
        ...(original ?? []),
        async ({ doc, req }) => {
          if (doc.eventType === 'report-received')
            await payload.update({
              collection: 'clinicStaff',
              id: clinicReq.user!.id,
              data: { authSync: { status: 'failed' } },
              overrideAccess: true,
              context: { skipClinicStaffAuthSync: true },
              req,
            })
          return doc
        },
      ]
      try {
        await withBeforeHook(
          'transactionalEmailEvents',
          async ({ data }) => {
            if (data.type === type) throw new Error('Synthetic terminal event storage failure')
            return data
          },
          async () => {
            await expect(createInquiryModerationReport(clinicReq, input)).rejects.toMatchObject({ kind: 'unavailable' })
          },
        )
        expect(await committedState(input.inquiryId)).toEqual(before)
        expect(
          (await payload.findByID({ collection: 'clinicStaff', id: clinicReq.user!.id, overrideAccess: true })).authSync
            ?.status,
        ).toBe('synced')
      } finally {
        hooks.afterChange = original
      }
    },
  )

  it('delivers only to the exact stored clinic reporter using the existing protected Dashboard inquiry target', async () => {
    const source = await report(clinicReq, 'other')
    const accepted = await bindTransactionalEmail(clinicReq).accept(commandFor(source.eventId))
    const { delivery } = await deliver(accepted.operationId)
    expect(delivery.deliver).toHaveBeenCalledOnce()
    const message = vi.mocked(delivery.deliver).mock.calls[0]![0]
    expect(message.recipientAddress).toBe(recipientEmail(clinicReq))
    expect(message.recipientAddress).not.toBe(recipientEmail(otherClinicReq))
    expect(message.html).toContain(`https://dashboard.example.test/?inquiry=${source.inquiryId}`)
    expect(message.text).toContain('Other')
    expect(message.html).not.toContain('ForbiddenReportDescription')
  })

  it('keeps a closed but readable Inquiry eligible for its report receipt', async () => {
    const source = await report()
    const inquiry = await payload.findByID({
      collection: 'patientClinicInquiries',
      id: source.inquiryId,
      overrideAccess: true,
    })
    await updateClinicInquiryState(clinicReq, {
      action: 'close',
      inquiryId: source.inquiryId,
      expectedRevision: inquiry.revision ?? 0,
    })
    const accepted = await bindTransactionalEmail(patientReq).accept(commandFor(source.eventId))
    const { delivery } = await deliver(accepted.operationId)
    expect(delivery.deliver).toHaveBeenCalledOnce()
    expect(vi.mocked(delivery.deliver).mock.calls[0]![0].recipientAddress).toBe(recipientEmail(patientReq))
  })

  it.each([
    ['harassment-threats', 'Harassment, threats, or inappropriate conduct'],
    ['spam-fraud-impersonation', 'Spam, fraud, or impersonation'],
    ['suspected-illegal-content', 'Suspected illegal content'],
  ] as const)('renders the package category label for %s', async (category, label) => {
    const source = await report(patientReq, category)
    const accepted = await bindTransactionalEmail(patientReq).accept(commandFor(source.eventId))
    const { delivery } = await deliver(accepted.operationId)
    expect(vi.mocked(delivery.deliver).mock.calls[0]![0].text).toContain(label)
  })

  it('rejects wrong slots, caller-controlled template props and unavailable moderation events', async () => {
    const source = await report()
    for (const invalid of [
      { ...commandFor(source.eventId), recipientSlot: 'affected' },
      { ...commandFor(source.eventId), recipientAddress: 'another@example.test' },
      { ...commandFor(source.eventId), actionUrl: 'https://external.example.test' },
      { ...commandFor(source.eventId), category: 'other' },
    ])
      await expect(bindTransactionalEmail(patientReq).accept(invalid as never)).rejects.toMatchObject({
        code: 'invalid-command',
      })
    await expect(bindTransactionalEmail(patientReq).accept(commandFor(2_147_483_647))).rejects.toMatchObject({
      code: 'source-missing',
    })
  })

  it('suppresses an unavailable source before transport', async () => {
    const source = await report()
    const accepted = await bindTransactionalEmail(patientReq).accept(commandFor(source.eventId))
    await payload.delete({ collection: 'inquiryModerationEvents', id: source.eventId, overrideAccess: true })
    const { delivery, logs } = await deliver(accepted.operationId)
    expect(delivery.deliver).not.toHaveBeenCalled()
    expect(logs).toContainEqual(
      expect.objectContaining({ outcomeCode: 'source-unavailable', outboxState: 'suppressed' }),
    )
  })

  it('suppresses current access loss without substituting another clinic participant', async () => {
    const source = await report(clinicReq)
    const accepted = await bindTransactionalEmail(clinicReq).accept(commandFor(source.eventId))
    const staffId = clinicReq.user!.id
    try {
      await payload.update({
        collection: 'clinicStaff',
        id: staffId,
        data: { authSync: { status: 'failed' } },
        overrideAccess: true,
        context: { skipClinicStaffAuthSync: true },
      })
      const { delivery, logs } = await deliver(accepted.operationId)
      expect(delivery.deliver).not.toHaveBeenCalled()
      expect(logs).toContainEqual(expect.objectContaining({ outcomeCode: 'ineligible', outboxState: 'suppressed' }))
    } finally {
      await payload.update({
        collection: 'clinicStaff',
        id: staffId,
        data: { authSync: { status: 'synced' } },
        overrideAccess: true,
        context: { skipClinicStaffAuthSync: true },
      })
    }
  })

  it('classifies a moved clinic reporter as recipient-changed before their now-ineligible completion proof', async () => {
    const source = await report(clinicReq)
    const accepted = await bindTransactionalEmail(clinicReq).accept(commandFor(source.eventId))
    const staffId = clinicReq.user!.id
    try {
      await replaceClinicTestUserAssignment(payload, staffId, null, { skipClinicStaffAuthSync: true })
      const { delivery, logs } = await deliver(accepted.operationId)
      expect(delivery.deliver).not.toHaveBeenCalled()
      expect(logs).toContainEqual(
        expect.objectContaining({ outcomeCode: 'recipient-changed', outboxState: 'suppressed' }),
      )
    } finally {
      await replaceClinicTestUserAssignment(payload, staffId, clinicId, { skipClinicStaffAuthSync: true })
    }
  })

  it('revalidates the current address on retry and never sends the frozen HTML to a replacement recipient', async () => {
    const source = await report()
    let clock = Date.now()
    const accepted = await bindTransactionalEmail(patientReq, undefined, () => clock).accept(commandFor(source.eventId))
    const adapter: DeliveryAdapter = { deliver: vi.fn<DeliveryAdapter['deliver']>(async () => ({ type: 'retryable' })) }
    await deliver(accepted.operationId, adapter, () => clock)
    expect(adapter.deliver).toHaveBeenCalledOnce()
    const patientId = patientReq.user!.id
    const original = recipientEmail(patientReq)
    try {
      await payload.update({
        collection: 'patients',
        id: patientId,
        data: { email: `${prefix}-changed@example.test` },
        overrideAccess: true,
      })
      clock += 60_001
      const { logs } = await deliver(accepted.operationId, adapter, () => clock)
      expect(adapter.deliver).toHaveBeenCalledOnce()
      expect(logs).toContainEqual(
        expect.objectContaining({ outcomeCode: 'recipient-changed', outboxState: 'suppressed' }),
      )
    } finally {
      await payload.update({ collection: 'patients', id: patientId, data: { email: original }, overrideAccess: true })
    }
  })

  it('uses the borrowed transaction for current participant reads while rollback preserves the original atomically accepted operation', async () => {
    const source = await report()
    const original = recipientEmail(patientReq)
    const changed = `${prefix}-transaction@example.test`
    let operationId: string | undefined
    let observedAddress: string | null | undefined
    await expect(
      runOwnedTransaction(patientReq, async (transactionReq) => {
        await payload.update({
          collection: 'patients',
          id: patientReq.user!.id,
          data: { email: changed },
          overrideAccess: true,
          req: transactionReq,
        })
        const accepted = await bindTransactionalEmail(transactionReq).accept(commandFor(source.eventId))
        operationId = accepted.operationId
        const recipient = await bindPayloadCommandCatalog(transactionReq)[
          'moderation.report-received'
        ].authorizeAndResolve(commandFor(source.eventId), `patients:${String(patientReq.user!.id)}`)
        if ('status' in recipient) throw new Error('Expected an eligible recipient')
        observedAddress = recipient.address
        throw new TransactionalEmailError('access-denied')
      }),
    ).rejects.toMatchObject({ code: 'access-denied' })
    expect(operationId).toBeDefined()
    expect(observedAddress).toBe(changed)
    expect(
      (await payload.findByID({ collection: 'patients', id: patientReq.user!.id, overrideAccess: true })).email,
    ).toBe(original)
    const counts = await runOwnedTransaction(await createLocalReq({}, payload), async (_, transactionID) => {
      const capability = openStorageCapability(transactionID)
      try {
        const req = await createLocalReq(
          { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
          payload,
        )
        const outbox = await payload.find({
          collection: 'transactionalEmailOutbox',
          overrideAccess: true,
          req,
          where: { operationReference: { equals: `v1|moderation-event|${source.eventId}|reporter` } },
          pagination: false,
          depth: 0,
        })
        const events = await payload.find({
          collection: 'transactionalEmailEvents',
          overrideAccess: true,
          req,
          where: { outbox: { equals: operationId } },
          pagination: false,
          depth: 0,
        })
        return { outbox: outbox.docs.length, events: events.docs.length }
      } finally {
        capability.close()
      }
    })
    expect(counts).toEqual({ outbox: 1, events: 1 })
  })
})
