import { issueInquiryConsentEvidence } from '@/features/inquiryCommunication/consent'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLocalReq, getPayload, handleEndpoints, type Payload, type PayloadRequest } from 'payload'

import config from '@payload-config'
import {
  createVerifiedPatientInquiry,
  readClinicInquiryDetail,
  readClinicInquiryQueue,
  readPatientInquiryDetail,
  sendClinicInquiryMessage,
  sendPatientInquiryMessage,
  submitGuestClinicInquiry,
} from '@/features/inquiryCommunication/service'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { testSlug } from '../fixtures/testSlug'
import {
  asClinicScopedPayloadUser,
  asPayloadPatientUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPatientTestUser,
  createPlatformTestUser,
  type PayloadRequestUser,
} from '../fixtures/testUsers'

type SyntheticBearerUser = {
  email: string
  firstName: string
  lastName: string
  subject: string
  userType: 'clinic' | 'patient' | 'platform'
}

const syntheticBearerUsers = vi.hoisted(() => new Map<string, SyntheticBearerUser>())

vi.mock('@/auth/utilities/supaBaseServer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/utilities/supaBaseServer')>()
  return {
    ...actual,
    createClient: async () => ({
      auth: {
        getUser: async (token?: string) => {
          const user = token ? syntheticBearerUsers.get(token) : undefined
          if (!user) {
            return {
              data: { user: null },
              error: { message: 'Synthetic bearer token is invalid.', name: 'AuthApiError', status: 401 },
            }
          }

          return {
            data: {
              user: {
                app_metadata: { user_type: user.userType },
                email: user.email,
                id: user.subject,
                user_metadata: { first_name: user.firstName, last_name: user.lastName },
              },
            },
            error: null,
          }
        },
      },
    }),
  }
})

vi.mock('next/server.js', () => ({
  after: (task: () => Promise<unknown> | unknown) => {
    void task()
  },
}))

const requestPatientEndpoint = (
  path: string,
  token: string,
  options?: { body?: unknown; contract?: boolean; method?: 'GET' | 'PATCH' | 'POST' | 'PUT' },
): Promise<Response> =>
  handleEndpoints({
    config,
    request: new Request(new URL(path, 'https://patient-inquiry-boundary.test'), {
      body: typeof options?.body === 'undefined' ? undefined : JSON.stringify(options.body),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options?.contract
          ? {
              'X-Findmydoc-Clinic-Dashboard-Contract': 'inquiry-communication-v1',
              'X-Findmydoc-Clinic-Scope-Contract': 'clinic-scope-v1',
            }
          : {}),
        ...(typeof options?.body === 'undefined' ? {} : { 'Content-Type': 'application/json' }),
      },
      method: options?.method ?? 'GET',
    }),
  })

describe('patient inquiry registered Payload HTTP boundary', () => {
  let payload: Payload
  let cityId: number | undefined
  let countryId: number | undefined
  let clinicId: number
  let doctorId: number | string
  let clinicStaffUser: PayloadRequestUser
  let inquiryId: string
  let inquiryConversationId: string
  let foreignInquiryId: string
  let guestInquiryId: string
  let initialRevision: number
  let clinicReq: PayloadRequest
  const patientToken = 'synthetic-patient-http-token'
  const foreignPatientToken = 'synthetic-foreign-patient-http-token'
  const clinicToken = 'synthetic-clinic-http-token'
  const moderatorToken = 'synthetic-moderator-http-token'
  const platformWithoutCapabilityToken = 'synthetic-platform-without-capability-http-token'
  const creationPatientToken = 'synthetic-creation-patient-http-token'
  const createdInquiryIds: Array<number | string> = []
  const createdPatientIds: Array<number | string> = []
  const createdStaffIds: Array<number | string> = []
  const createdClinicIds: number[] = []
  const slugPrefix = testSlug('patientInquiries.http.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    const country = await payload.create({
      collection: 'countries',
      data: { name: `${slugPrefix}-country`, isoCode: 'ZZ', language: 'English', currency: 'EUR' },
      overrideAccess: true,
    })
    countryId = country.id
    const city = await payload.create({
      collection: 'cities',
      data: { name: `${slugPrefix}-city`, country: country.id, coordinates: [0, 0] },
      overrideAccess: true,
    })
    cityId = city.id

    const fixture = await createClinicFixture(payload, city.id, { slugPrefix })
    clinicId = fixture.clinic.id
    createdClinicIds.push(clinicId)
    doctorId = fixture.doctor.id
    await payload.update({
      collection: 'clinics',
      data: { status: 'approved' },
      depth: 0,
      id: clinicId,
      overrideAccess: true,
    })

    const patient = await createPatientTestUser(payload, {
      createdPatientIds,
      emailPrefix: `${slugPrefix}-patient`,
      firstName: 'Synthetic',
      lastName: 'Patient',
      supabaseUserId: `${slugPrefix}-patient-subject`,
    })
    const foreignPatient = await createPatientTestUser(payload, {
      createdPatientIds,
      emailPrefix: `${slugPrefix}-foreign-patient`,
      firstName: 'Foreign',
      lastName: 'Patient',
      supabaseUserId: `${slugPrefix}-foreign-patient-subject`,
    })
    const creationPatient = await createPatientTestUser(payload, {
      createdPatientIds,
      emailPrefix: `${slugPrefix}-creation-patient`,
      firstName: 'Account',
      lastName: 'Bound',
      supabaseUserId: `${slugPrefix}-creation-patient-subject`,
    })
    if (
      !patient.email ||
      !patient.supabaseUserId ||
      !foreignPatient.email ||
      !foreignPatient.supabaseUserId ||
      !creationPatient.email ||
      !creationPatient.supabaseUserId
    ) {
      throw new Error('Expected synthetic patient bearer identity fields.')
    }
    syntheticBearerUsers.set(patientToken, {
      email: patient.email,
      firstName: 'Synthetic',
      lastName: 'Patient',
      subject: patient.supabaseUserId,
      userType: 'patient',
    })
    syntheticBearerUsers.set(foreignPatientToken, {
      email: foreignPatient.email,
      firstName: 'Foreign',
      lastName: 'Patient',
      subject: foreignPatient.supabaseUserId,
      userType: 'patient',
    })

    const clinicStaff = await createClinicTestUser(payload, {
      createdStaffIds,
      emailPrefix: `${slugPrefix}-clinic-staff`,
      firstName: 'Synthetic',
      lastName: 'Clinic',
      supabaseUserId: randomUUID(),
    })
    clinicReq = await createLocalReq({}, payload)
    clinicStaffUser = await asClinicScopedPayloadUser(payload, clinicStaff, clinicId)
    clinicReq.user = clinicStaffUser
    if (!clinicStaff.email || !clinicStaff.supabaseUserId) throw new Error('Expected synthetic clinic identity fields.')
    syntheticBearerUsers.set(clinicToken, {
      email: clinicStaff.email,
      firstName: 'Synthetic',
      lastName: 'Clinic',
      subject: clinicStaff.supabaseUserId,
      userType: 'clinic',
    })

    const moderator = await createPlatformTestUser(payload, {
      createdStaffIds,
      emailPrefix: `${slugPrefix}-moderator`,
      firstName: 'Synthetic',
      lastName: 'Moderator',
      supabaseUserId: `${slugPrefix}-moderator-subject`,
    })
    await payload.update({
      collection: 'platformStaff',
      context: { trustedPlatformStaffOps: true },
      data: { capabilities: ['conversation-moderation'] },
      depth: 0,
      id: moderator.id,
      overrideAccess: true,
    })
    if (!moderator.email || !moderator.supabaseUserId) throw new Error('Expected synthetic moderator identity fields.')
    syntheticBearerUsers.set(moderatorToken, {
      email: moderator.email,
      firstName: 'Synthetic',
      lastName: 'Moderator',
      subject: moderator.supabaseUserId,
      userType: 'platform',
    })
    const platformWithoutCapability = await createPlatformTestUser(payload, {
      createdStaffIds,
      emailPrefix: `${slugPrefix}-platform-without-capability`,
      supabaseUserId: `${slugPrefix}-platform-without-capability-subject`,
    })
    if (!platformWithoutCapability.email || !platformWithoutCapability.supabaseUserId) {
      throw new Error('Expected synthetic platform identity fields.')
    }
    syntheticBearerUsers.set(platformWithoutCapabilityToken, {
      email: platformWithoutCapability.email,
      firstName: 'Platform',
      lastName: 'Tester',
      subject: platformWithoutCapability.supabaseUserId,
      userType: 'platform',
    })
    syntheticBearerUsers.set(creationPatientToken, {
      email: creationPatient.email,
      firstName: 'Account',
      lastName: 'Bound',
      subject: creationPatient.supabaseUserId,
      userType: 'patient',
    })

    const patientReq: PayloadRequest = await createLocalReq({}, payload)
    patientReq.user = asPayloadPatientUser(patient)
    const created = await createVerifiedPatientInquiry(patientReq, {
      clinicId: String(clinicId),
      consent: true,
      doctorId: String(doctorId),
      idempotencyKey: `${slugPrefix}-create`,
      message: 'Synthetic patient inquiry for the registered HTTP boundary.',
      phoneNumber: '+493000000081',
      treatmentTimeline: 'within_two_weeks',
    })
    inquiryId = created.inquiry.id
    initialRevision = created.inquiry.revision
    createdInquiryIds.push(inquiryId)
    const conversation = (
      await payload.find({
        collection: 'inquiryConversations',
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { inquiry: { equals: inquiryId } },
      })
    ).docs[0]
    if (!conversation) throw new Error('Expected a patient inquiry conversation.')
    inquiryConversationId = String(conversation.id)

    const foreignReq: PayloadRequest = await createLocalReq({}, payload)
    foreignReq.user = asPayloadPatientUser(foreignPatient)
    const foreignCreated = await createVerifiedPatientInquiry(foreignReq, {
      clinicId: String(clinicId),
      consent: true,
      doctorId: String(doctorId),
      idempotencyKey: `${slugPrefix}-foreign-create`,
      message: 'Synthetic inquiry owned by another patient.',
      phoneNumber: '+493000000082',
      treatmentTimeline: 'flexible',
    })
    foreignInquiryId = foreignCreated.inquiry.id
    createdInquiryIds.push(foreignInquiryId)

    const guestReq: PayloadRequest = await createLocalReq({}, payload)
    const guest = await submitGuestClinicInquiry(guestReq, {
      clinicId,
      consent: true,
      doctorId,
      email: `${slugPrefix}-guest@example.com`,
      fullName: 'Synthetic Guest',
      message: 'Synthetic guest inquiry without a patient conversation.',
      phoneNumber: '+493000000083',
      treatmentTimeline: 'within_one_month',
    })
    guestInquiryId = guest.id
    createdInquiryIds.push(guestInquiryId)
  }, 60_000)

  afterAll(async () => {
    syntheticBearerUsers.clear()
    if (!payload) return
    for (const collection of [
      'inquiryModerationEvents',
      'inquiryModerationCases',
      'inquiryAuditEvents',
      'inquiryReadPositions',
      'inquiryMessages',
      'inquiryInternalNotes',
      'inquiryAttachments',
      'inquiryConversations',
    ] as const) {
      await payload.delete({
        collection,
        overrideAccess: true,
        trash: true,
        where: { inquiry: { in: createdInquiryIds } },
      })
    }
    for (const id of createdInquiryIds) {
      await payload.delete({ collection: 'patientClinicInquiries', id, overrideAccess: true, trash: true })
    }
    await cleanupTrackedUsers(payload, { patientIds: createdPatientIds, staffIds: createdStaffIds })
    if (createdClinicIds.length) {
      await payload.delete({
        collection: 'doctors',
        overrideAccess: true,
        trash: true,
        where: { clinic: { in: createdClinicIds } },
      })
      for (const id of createdClinicIds) {
        await payload.delete({ collection: 'clinics', id, overrideAccess: true, trash: true })
      }
    }
    if (cityId) await payload.delete({ collection: 'cities', id: cityId, overrideAccess: true })
    if (countryId) await payload.delete({ collection: 'countries', id: countryId, overrideAccess: true })
  }, 60_000)

  it('serves only the authenticated patient own bound inquiry with private live responses', async () => {
    const queueResponse = await requestPatientEndpoint('/api/patient/inquiries?lifecycle=all&limit=20', patientToken)
    expect(queueResponse.status).toBe(200)
    expect(queueResponse.headers.get('cache-control')).toBe('private, no-store')
    expect(queueResponse.headers.get('expires')).toBe('0')
    expect(queueResponse.headers.get('pragma')).toBe('no-cache')
    expect(queueResponse.headers.get('vary')).toContain('Authorization')
    expect(queueResponse.headers.get('vary')).toContain('Cookie')
    const queue = (await queueResponse.json()) as { items: Array<{ id: string }> }
    expect(queue.items.map((item) => item.id)).toEqual([inquiryId])
    expect(queue.items.map((item) => item.id)).not.toContain(foreignInquiryId)
    expect(queue.items.map((item) => item.id)).not.toContain(guestInquiryId)

    const detailResponse = await requestPatientEndpoint(
      `/api/patient/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
      patientToken,
    )
    expect(detailResponse.status).toBe(200)
    await expect(detailResponse.json()).resolves.toMatchObject({ inquiry: { id: inquiryId } })
  })

  it('creates an account-bound inquiry through the real Supabase auth seam and exposes it to both participants', async () => {
    const displayedConsent = 'Synthetic consent wording from the open clinic tab.'
    const consentEvidence = issueInquiryConsentEvidence(
      { clinicId: String(clinicId), locale: 'en', kind: 'direct' },
      displayedConsent,
    )
    const updatedEvidence = issueInquiryConsentEvidence(
      { clinicId: String(clinicId), locale: 'de', kind: 'direct' },
      'Synthetic replacement consent.',
    )
    const body = {
      clinicId: String(clinicId),
      consent: true,
      consentEvidence,
      doctorId: String(doctorId),
      idempotencyKey: `${slugPrefix}-authenticated-create`,
      journeyLocale: 'en',
      message: 'Synthetic inquiry submitted through the clinic form contract.',
      phoneNumber: '+493000000091',
      treatmentTimeline: 'within_two_weeks',
    }

    const response = await requestPatientEndpoint('/api/patient/inquiries', creationPatientToken, {
      body: { ...body, session_id: 'retired-session' },
      method: 'POST',
    })

    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const result = (await response.json()) as { inquiry: { id: string }; replayed: boolean }
    expect(result).toMatchObject({ inquiry: { id: expect.any(String) }, replayed: false })
    createdInquiryIds.push(result.inquiry.id)

    const rejected = await requestPatientEndpoint('/api/patient/inquiries', creationPatientToken, {
      body: {
        ...body,
        idempotencyKey: `${slugPrefix}-altered-consent`,
        consentEvidence: 'altered.' + consentEvidence.split('.')[1],
      },
      method: 'POST',
    })
    expect(rejected.status).toBe(400)

    const replay = await requestPatientEndpoint('/api/patient/inquiries', creationPatientToken, {
      body: { ...body, consentEvidence: updatedEvidence, journeyLocale: 'de' },
      method: 'POST',
    })
    expect(replay.status).toBe(200)
    await expect(replay.json()).resolves.toMatchObject({ inquiry: { id: result.inquiry.id }, replayed: true })

    const stored = await payload.findByID({
      collection: 'patientClinicInquiries',
      id: result.inquiry.id,
      depth: 0,
      overrideAccess: true,
    })
    expect(stored).not.toHaveProperty('session_id')
    expect(JSON.stringify(stored)).not.toContain('retired-session')
    expect(stored).toMatchObject({
      consent: {
        accepted: true,
        text: displayedConsent,
      },
      journeyLocale: 'en',
      email: `${slugPrefix}-creation-patient@example.com`,
      fullName: 'Account Bound',
      phoneNumber: '+493000000091',
      patient: expect.anything(),
    })

    const storedPatientId = typeof stored.patient === 'object' && stored.patient ? stored.patient.id : stored.patient
    if (typeof storedPatientId !== 'string' && typeof storedPatientId !== 'number') {
      throw new Error('Expected the authenticated inquiry to retain its patient binding.')
    }
    const patient = await payload.findByID({
      collection: 'patients',
      id: storedPatientId,
      depth: 0,
      overrideAccess: true,
    })
    expect(patient).toMatchObject({
      email: `${slugPrefix}-creation-patient@example.com`,
      firstName: 'Account',
      lastName: 'Bound',
      phoneNumber: '+493000000091',
    })

    for (const collection of ['inquiryConversations', 'inquiryReadPositions'] as const) {
      const related = await payload.find({
        collection,
        depth: 0,
        overrideAccess: true,
        pagination: false,
        where: { inquiry: { equals: result.inquiry.id } },
      })
      expect(related.docs).toHaveLength(1)
    }

    const patientQueue = await requestPatientEndpoint(
      '/api/patient/inquiries?lifecycle=all&limit=50',
      creationPatientToken,
    )
    expect(patientQueue.status).toBe(200)
    await expect(patientQueue.json()).resolves.toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ id: result.inquiry.id })]),
    })

    const clinicReq: PayloadRequest = await createLocalReq({}, payload)
    clinicReq.user = clinicStaffUser
    const clinicQueue = await readClinicInquiryQueue(clinicReq, { lifecycle: 'all', limit: 50, unreadOnly: false })
    expect(clinicQueue.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: result.inquiry.id })]))

    const attemptedPhoneOverride = await requestPatientEndpoint('/api/patient/inquiries', creationPatientToken, {
      body: {
        ...body,
        idempotencyKey: `${slugPrefix}-authenticated-create-phone-override`,
        phoneNumber: '+493099999999',
      },
      method: 'POST',
    })
    expect(attemptedPhoneOverride.status).toBe(201)
    const overrideResult = (await attemptedPhoneOverride.json()) as { inquiry: { id: string } }
    createdInquiryIds.push(overrideResult.inquiry.id)
    const overrideInquiry = await payload.findByID({
      collection: 'patientClinicInquiries',
      id: overrideResult.inquiry.id,
      depth: 0,
      overrideAccess: true,
    })
    expect(overrideInquiry.phoneNumber).toBe('+493000000091')
  })

  it('rejects browser-controlled identity and an expired Supabase session without persisting an inquiry', async () => {
    const baseBody = {
      clinicId: String(clinicId),
      consent: true,
      doctorId: String(doctorId),
      idempotencyKey: `${slugPrefix}-rejected-create`,
      message: 'Synthetic rejected inquiry.',
      phoneNumber: '+493000000092',
    }
    const countBefore = await payload.count({ collection: 'patientClinicInquiries', overrideAccess: true })

    for (const injectedIdentity of [
      { actorId: 'attacker' },
      { patientId: 'attacker' },
      { email: 'attacker@example.com' },
      { fullName: 'Browser Controlled' },
    ]) {
      const response = await requestPatientEndpoint('/api/patient/inquiries', creationPatientToken, {
        body: { ...baseBody, session_id: 'retired-session', ...injectedIdentity },
        method: 'POST',
      })
      expect(response.status).toBe(400)
      await expect(response.json()).resolves.toEqual({ error: { code: 'INQUIRY_INVALID_INPUT' } })
    }

    const expired = await requestPatientEndpoint('/api/patient/inquiries', 'expired-patient-token', {
      body: baseBody,
      method: 'POST',
    })
    expect(expired.status).toBe(401)
    await expect(expired.json()).resolves.toEqual({ error: { code: 'INQUIRY_UNAUTHORIZED' } })
    const countAfter = await payload.count({ collection: 'patientClinicInquiries', overrideAccess: true })
    expect(countAfter.totalDocs).toBe(countBefore.totalDocs)
  })

  it('persists a patient reply after public profile withdrawal while clinic participation remains approved', async () => {
    await payload.update({
      collection: 'clinics',
      data: { participationStatus: 'approved', status: 'draft' },
      id: clinicId,
      overrideAccess: true,
    })
    const response = await requestPatientEndpoint('/api/patient/inquiries/messages', patientToken, {
      body: {
        expectedRevision: initialRevision,
        idempotencyKey: `${slugPrefix}-patient-http-message`,
        inquiryId,
        text: 'Synthetic patient reply through the registered HTTP route.',
      },
      method: 'POST',
    }).finally(() =>
      payload.update({
        collection: 'clinics',
        data: { status: 'approved' },
        id: clinicId,
        overrideAccess: true,
      }),
    )

    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toMatchObject({
      inquiry: {
        id: inquiryId,
        timeline: expect.arrayContaining([
          expect.objectContaining({
            kind: 'external-message',
            text: 'Synthetic patient reply through the registered HTTP route.',
          }),
        ]),
      },
      replayed: false,
    })

    const messages = await payload.find({
      collection: 'inquiryMessages',
      depth: 0,
      limit: 10,
      overrideAccess: true,
      where: { inquiry: { equals: inquiryId } },
    })
    expect(messages.docs).toHaveLength(1)
  })

  it('registers patient moderation reporting without automatically restricting the conversation', async () => {
    const response = await requestPatientEndpoint('/api/patient/inquiries/report', patientToken, {
      body: {
        category: 'privacy-concern',
        description: 'Synthetic report through the registered patient boundary.',
        idempotencyKey: `${slugPrefix}-http-moderation-report`,
        inquiryId,
        targetId: inquiryConversationId,
        targetType: 'conversation',
      },
      method: 'POST',
    })

    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    await expect(response.json()).resolves.toMatchObject({ received: true, reportId: expect.any(String) })

    const detailResponse = await requestPatientEndpoint(
      `/api/patient/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
      patientToken,
    )
    await expect(detailResponse.json()).resolves.toMatchObject({ inquiry: { actions: { canReply: true } } })

    const foreignResponse = await requestPatientEndpoint('/api/patient/inquiries/report', foreignPatientToken, {
      body: {
        category: 'privacy-concern',
        idempotencyKey: `${slugPrefix}-foreign-http-moderation-report`,
        inquiryId,
        targetId: inquiryConversationId,
        targetType: 'conversation',
      },
      method: 'POST',
    })
    expect(foreignResponse.status).toBe(404)
    await expect(foreignResponse.json()).resolves.toEqual({ error: { code: 'MODERATION_NOT_FOUND' } })
  })

  it('registers clinic and platform moderation commands with capability and projection boundaries', async () => {
    const patientRecord = (
      await payload.find({
        collection: 'patients',
        depth: 0,
        limit: 1,
        overrideAccess: true,
        where: { supabaseUserId: { equals: syntheticBearerUsers.get(patientToken)?.subject } },
      })
    ).docs[0]
    if (!patientRecord) throw new Error('Expected synthetic patient principal')
    const patientReq = await createLocalReq({}, payload)
    patientReq.user = asPayloadPatientUser(patientRecord)
    const currentPatientDetail = await readPatientInquiryDetail(patientReq, { inquiryId })
    const patientMessageResult = await sendPatientInquiryMessage(patientReq, {
      expectedRevision: currentPatientDetail.revision,
      idempotencyKey: `${slugPrefix}-clinic-http-report-target-message`,
      inquiryId,
      text: 'Synthetic patient message reported through the clinic HTTP boundary.',
    })
    const patientMessage = patientMessageResult.inquiry.timeline.find(
      (item) => item.kind === 'external-message' && item.text?.includes('clinic HTTP boundary'),
    )
    if (!patientMessage) throw new Error('Expected clinic report target')

    const clinicReport = await requestPatientEndpoint(
      `/api/clinic-dashboard/clinics/${clinicId}/inquiries/report`,
      clinicToken,
      {
        body: {
          category: 'privacy-concern',
          idempotencyKey: `${slugPrefix}-clinic-http-report`,
          inquiryId,
          targetId: patientMessage.id,
          targetType: 'message',
        },
        contract: true,
        method: 'POST',
      },
    )
    expect(clinicReport.status).toBe(201)
    const clinicReportBody = (await clinicReport.json()) as { reportId: string }

    const deniedRead = await requestPatientEndpoint(
      '/api/platform/inquiry-moderation/cases/read',
      platformWithoutCapabilityToken,
      {
        body: { caseId: clinicReportBody.reportId, scope: 'reported-object' },
        method: 'POST',
      },
    )
    expect(deniedRead.status).toBe(403)
    const caseRead = await requestPatientEndpoint('/api/platform/inquiry-moderation/cases/read', moderatorToken, {
      body: { caseId: clinicReportBody.reportId, scope: 'reported-object' },
      method: 'POST',
    })
    expect(caseRead.status).toBe(200)
    const caseReadBody = (await caseRead.json()) as Record<string, unknown>
    expect(Object.keys(caseReadBody).sort()).toEqual(['caseId', 'category', 'context', 'target'])
    expect(JSON.stringify(caseReadBody)).not.toMatch(/reporter|decisionReason|accessExpansionReason/u)

    const expanded = await requestPatientEndpoint(
      '/api/platform/inquiry-moderation/cases/expand-access',
      moderatorToken,
      {
        body: { caseId: clinicReportBody.reportId, reason: 'Synthetic justified full-conversation review.' },
        method: 'POST',
      },
    )
    expect(expanded.status).toBe(200)
    const decided = await requestPatientEndpoint('/api/platform/inquiry-moderation/cases/decision', moderatorToken, {
      body: {
        caseId: clinicReportBody.reportId,
        category: 'privacy-concern',
        outcome: 'content-restricted',
        reason: 'Synthetic platform decision must remain private.',
      },
      method: 'POST',
    })
    expect(decided.status).toBe(200)

    const clinicDetailAfterPatientRestriction = await readClinicInquiryDetail(clinicReq, { inquiryId })
    const clinicMessageResult = await sendClinicInquiryMessage(clinicReq, {
      expectedRevision: clinicDetailAfterPatientRestriction.inquiry.revision,
      idempotencyKey: `${slugPrefix}-patient-http-report-target-message`,
      inquiryId,
      text: 'Synthetic clinic message reported before an appeal.',
    })
    const clinicMessage = clinicMessageResult.inquiry.timeline.find(
      (item) => item.kind === 'external-message' && item.text === 'Synthetic clinic message reported before an appeal.',
    )
    if (!clinicMessage) throw new Error('Expected patient report target')
    const patientReport = await requestPatientEndpoint('/api/patient/inquiries/report', patientToken, {
      body: {
        category: 'harassment-threats',
        idempotencyKey: `${slugPrefix}-patient-http-report-for-appeal`,
        inquiryId,
        targetId: clinicMessage.id,
        targetType: 'message',
      },
      method: 'POST',
    })
    const patientReportBody = (await patientReport.json()) as { reportId: string }
    const appealCaseDecision = await requestPatientEndpoint(
      '/api/platform/inquiry-moderation/cases/decision',
      moderatorToken,
      {
        body: {
          caseId: patientReportBody.reportId,
          category: 'harassment-threats',
          outcome: 'content-restricted',
          reason: 'Synthetic private decision before clinic appeal.',
        },
        method: 'POST',
      },
    )
    expect(appealCaseDecision.status).toBe(200)
    const appeal = await requestPatientEndpoint(
      `/api/clinic-dashboard/clinics/${clinicId}/inquiries/appeal`,
      clinicToken,
      {
        body: { caseId: patientReportBody.reportId, text: 'Synthetic clinic appeal through HTTP.' },
        contract: true,
        method: 'POST',
      },
    )
    expect(appeal.status).toBe(201)
    const appealDecision = await requestPatientEndpoint(
      '/api/platform/inquiry-moderation/cases/appeal-decision',
      moderatorToken,
      {
        body: {
          caseId: patientReportBody.reportId,
          outcome: 'upheld',
          reason: 'Synthetic appeal decision remains private.',
        },
        method: 'POST',
      },
    )
    expect(appealDecision.status).toBe(200)

    const [patientProjectionResponse, clinicProjectionResponse] = await Promise.all([
      requestPatientEndpoint(`/api/patient/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`, patientToken),
      requestPatientEndpoint(
        `/api/clinic-dashboard/clinics/${clinicId}/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
        clinicToken,
        { contract: true },
      ),
    ])
    expect(patientProjectionResponse.status).toBe(200)
    expect(clinicProjectionResponse.status).toBe(200)
    const participantProjection = JSON.stringify({
      clinic: await clinicProjectionResponse.json(),
      patient: await patientProjectionResponse.json(),
    })
    expect(participantProjection).not.toMatch(
      /reporterKey|decisionBy|decisionReason|accessExpandedBy|accessExpansionReason/u,
    )
    expect(participantProjection).not.toContain('Synthetic platform decision must remain private.')
    expect(participantProjection).not.toContain('Synthetic private decision before clinic appeal.')
  })

  it('keeps foreign and missing detail indistinguishable and rejects an invalid session', async () => {
    const foreign = await requestPatientEndpoint(
      `/api/patient/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
      foreignPatientToken,
    )
    const missing = await requestPatientEndpoint(
      '/api/patient/inquiries/detail?inquiryId=missing-inquiry',
      patientToken,
    )
    const invalidSession = await requestPatientEndpoint('/api/patient/inquiries', 'invalid-token')

    expect(foreign.status).toBe(404)
    expect(missing.status).toBe(404)
    await expect(foreign.json()).resolves.toEqual({ error: { code: 'INQUIRY_NOT_FOUND' } })
    await expect(missing.json()).resolves.toEqual({ error: { code: 'INQUIRY_NOT_FOUND' } })
    expect(invalidSession.status).toBe(401)
    await expect(invalidSession.json()).resolves.toEqual({ error: { code: 'INQUIRY_UNAUTHORIZED' } })
  })

  it('keeps a retained inquiry and its healthy neighbor readable after the clinic moves to trash', async () => {
    if (!cityId) throw new Error('Expected the synthetic city for the patient inquiry HTTP test.')
    const fixture = await createClinicFixture(payload, cityId, { slugPrefix: `${slugPrefix}-trashed` })
    createdClinicIds.push(fixture.clinic.id)
    const message = 'Synthetic retained inquiry to a clinic later moved to trash.'
    const clinicReply = 'Synthetic clinic reply preserved in the retained conversation.'
    try {
      await payload.update({
        collection: 'clinics',
        data: { status: 'approved' },
        id: fixture.clinic.id,
        overrideAccess: true,
      })
      const created = await requestPatientEndpoint('/api/patient/inquiries', patientToken, {
        body: {
          clinicId: String(fixture.clinic.id),
          consent: true,
          doctorId: String(fixture.doctor.id),
          idempotencyKey: `${slugPrefix}-create-then-trash`,
          message,
          phoneNumber: '+493000000081',
        },
        method: 'POST',
      })
      expect(created.status).toBe(201)
      const { inquiry } = (await created.json()) as { inquiry: { id: string; revision: number } }
      createdInquiryIds.push(inquiry.id)
      const staff = await createClinicTestUser(payload, {
        createdStaffIds,
        emailPrefix: `${slugPrefix}-trashed-clinic-staff`,
      })
      const replyingClinic = await createLocalReq({}, payload)
      replyingClinic.user = await asClinicScopedPayloadUser(payload, staff, fixture.clinic.id)
      const replied = await sendClinicInquiryMessage(replyingClinic, {
        expectedRevision: inquiry.revision,
        idempotencyKey: `${slugPrefix}-reply-before-trash`,
        inquiryId: inquiry.id,
        text: clinicReply,
      })
      const activity = replied.inquiry.timeline.find((item) => item.kind === 'external-message')
      if (!activity) throw new Error('Expected the synthetic clinic reply.')
      await payload.update({
        collection: 'clinics',
        data: { participationStatus: 'disabled' },
        id: fixture.clinic.id,
        overrideAccess: true,
      })
      const disabled = await requestPatientEndpoint(
        `/api/patient/inquiries/detail?inquiryId=${inquiry.id}`,
        patientToken,
      )
      expect(disabled.status).toBe(200)
      await expect(disabled.json()).resolves.toMatchObject({
        inquiry: {
          clinic: { displayName: fixture.clinic.name, messagingAvailable: false },
          actions: { canReply: false },
        },
      })
      const beforeTrash = await requestPatientEndpoint('/api/patient/inquiries', patientToken)
      expect(beforeTrash.status).toBe(200)
      const { changeCursor } = (await beforeTrash.json()) as { changeCursor: string }
      await payload.update({
        collection: 'clinics',
        data: { deletedAt: new Date().toISOString() },
        id: fixture.clinic.id,
        overrideAccess: true,
      })
      const afterTrash = await requestPatientEndpoint('/api/patient/inquiries', patientToken)
      expect(afterTrash.status).toBe(200)
      const afterTrashQueue = (await afterTrash.json()) as { changeCursor: string }
      expect(afterTrashQueue.changeCursor).not.toBe(changeCursor)
      expect(afterTrashQueue).toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({ id: inquiry.id, clinic: expect.objectContaining({ id: null }) }),
        ]),
      })

      const secondHealthy = await requestPatientEndpoint('/api/patient/inquiries', patientToken, {
        body: {
          clinicId: String(clinicId),
          consent: true,
          doctorId: String(doctorId),
          idempotencyKey: `${slugPrefix}-healthy-neighbor`,
          message: 'A separate synthetic inquiry to a clinic that is still available.',
          phoneNumber: '+493000000081',
        },
        method: 'POST',
      })
      expect(secondHealthy.status).toBe(201)
      const { inquiry: healthyInquiry } = (await secondHealthy.json()) as { inquiry: { id: string } }
      createdInquiryIds.push(healthyInquiry.id)

      const queue = await requestPatientEndpoint('/api/patient/inquiries?limit=2', patientToken)
      expect(queue.status).toBe(200)
      const firstPage = (await queue.json()) as { counts: { all: number }; items: { id: string }[]; nextCursor: string }
      expect(firstPage).toMatchObject({ counts: { all: 3 }, nextCursor: expect.any(String) })
      expect(firstPage.items.map((item) => item.id)).toEqual([healthyInquiry.id, inquiry.id])
      const secondPage = await requestPatientEndpoint(
        `/api/patient/inquiries?limit=2&cursor=${encodeURIComponent(firstPage.nextCursor)}`,
        patientToken,
      )
      expect(secondPage.status).toBe(200)
      await expect(secondPage.json()).resolves.toMatchObject({
        items: [expect.objectContaining({ id: inquiryId })],
      })
      for (const id of [healthyInquiry.id, inquiryId]) {
        const healthy = await requestPatientEndpoint(`/api/patient/inquiries/detail?inquiryId=${id}`, patientToken)
        expect(healthy.status).toBe(200)
      }
      const closed = await requestPatientEndpoint('/api/patient/inquiries?lifecycle=closed', patientToken)
      expect(closed.status).toBe(200)
      await expect(closed.json()).resolves.toMatchObject({ counts: { all: 3 }, items: [] })
      const retained = await requestPatientEndpoint(
        `/api/patient/inquiries/detail?inquiryId=${inquiry.id}`,
        patientToken,
      )
      expect(retained.status).toBe(200)
      const foreign = await requestPatientEndpoint(
        `/api/patient/inquiries/detail?inquiryId=${inquiry.id}`,
        foreignPatientToken,
      )
      expect(foreign.status).toBe(404)
      await expect(retained.json()).resolves.toMatchObject({
        inquiry: {
          actions: { canReply: false },
          clinic: { displayName: null, id: null, messagingAvailable: false },
          id: inquiry.id,
          originalRequest: { message },
          timeline: expect.arrayContaining([expect.objectContaining({ id: activity.id, text: clinicReply })]),
          unread: { isUnread: true },
        },
      })

      const read = await requestPatientEndpoint('/api/patient/inquiries/read-position', patientToken, {
        body: { activityId: activity.id, inquiryId: inquiry.id, mode: 'read' },
        method: 'PUT',
      })
      expect(read.status).toBe(200)
      await expect(read.json()).resolves.toMatchObject({ unread: { isUnread: false } })
      const readQueue = await requestPatientEndpoint('/api/patient/inquiries', patientToken)
      expect(readQueue.status).toBe(200)
      await expect(readQueue.json()).resolves.toMatchObject({
        items: expect.arrayContaining([
          expect.objectContaining({ id: inquiry.id, unread: expect.objectContaining({ count: 0, isUnread: false }) }),
        ]),
      })
      const report = await requestPatientEndpoint('/api/patient/inquiries/report', patientToken, {
        body: {
          category: 'privacy-concern',
          idempotencyKey: `${slugPrefix}-retained-report`,
          inquiryId: inquiry.id,
          targetId: activity.id,
          targetType: 'message',
        },
        method: 'POST',
      })
      expect(report.status).toBe(201)
      const { reportId } = (await report.json()) as { reportId: string }
      const caseRead = await requestPatientEndpoint('/api/platform/inquiry-moderation/cases/read', moderatorToken, {
        body: { caseId: reportId, scope: 'reported-object' },
        method: 'POST',
      })
      expect(caseRead.status).toBe(200)
      const caseDecision = await requestPatientEndpoint(
        '/api/platform/inquiry-moderation/cases/decision',
        moderatorToken,
        {
          body: {
            caseId: reportId,
            category: 'privacy-concern',
            outcome: 'no-action',
            reason: 'Synthetic review of retained history.',
          },
          method: 'POST',
        },
      )
      expect(caseDecision.status).toBe(200)
      const rejectedReply = await requestPatientEndpoint('/api/patient/inquiries/messages', patientToken, {
        body: {
          expectedRevision: replied.inquiry.revision,
          idempotencyKey: `${slugPrefix}-reply-after-trash`,
          inquiryId: inquiry.id,
          text: 'Synthetic reply that must be rejected.',
        },
        method: 'POST',
      })
      expect(rejectedReply.status).toBe(409)
      const rejectedUpload = await requestPatientEndpoint('/api/patient/inquiries/attachments/drafts', patientToken, {
        body: { fileName: 'plan.pdf', inquiryId: inquiry.id, mimeType: 'application/pdf', sizeBytes: 1200 },
        method: 'POST',
      })
      expect(rejectedUpload.status).toBe(409)

      if (replied.inquiry.binding.kind !== 'patient') throw new Error('Expected the retained conversation.')
      const conversationId = replied.inquiry.binding.conversationId
      try {
        await payload.update({
          collection: 'inquiryConversations',
          data: { deletedAt: new Date().toISOString() },
          id: conversationId,
          overrideAccess: true,
        })
        const remaining = await requestPatientEndpoint('/api/patient/inquiries', patientToken)
        expect(remaining.status).toBe(200)
        await expect(remaining.json()).resolves.toMatchObject({
          counts: { all: 2 },
          items: [expect.objectContaining({ id: healthyInquiry.id }), expect.objectContaining({ id: inquiryId })],
        })
      } finally {
        await payload.update({
          collection: 'inquiryConversations',
          data: { deletedAt: null },
          id: conversationId,
          overrideAccess: true,
          trash: true,
        })
      }
    } finally {
      await payload.update({
        collection: 'clinics',
        data: { deletedAt: null },
        id: fixture.clinic.id,
        overrideAccess: true,
        trash: true,
      })
    }
  })
})
