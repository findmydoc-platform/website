import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLocalReq, getPayload, handleEndpoints, type Payload, type PayloadRequest } from 'payload'

import config from '@payload-config'
import type { AttachmentDraftDTO, InquiryMutationResultDTO } from '@/features/inquiryCommunication/contracts'
import { createVerifiedPatientInquiry } from '@/features/inquiryCommunication/service'
import { cleanupSyntheticInquiryAttachmentObjects } from '../fixtures/cleanupSyntheticInquiryAttachmentObjects'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { createInquiryAttachmentLimitPdf } from '../fixtures/inquiryAttachmentPdf'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { testSlug } from '../fixtures/testSlug'
import {
  asClinicScopedPayloadUser,
  asPayloadPatientUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPatientTestUser,
} from '../fixtures/testUsers'

type SyntheticBearerUser = {
  email: string
  firstName: string
  lastName: string
  subject: string
  type?: 'patient'
}

const syntheticBearerUsers = vi.hoisted(() => new Map<string, SyntheticBearerUser>())
const afterMock = vi.hoisted(() => vi.fn())

vi.mock('next/server.js', () => ({ after: afterMock }))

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
                app_metadata: { user_type: user.type ?? 'clinic' },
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

let currentClinicTarget: number

const CONTRACT_HEADER = 'X-Findmydoc-Clinic-Dashboard-Contract'
const CONTRACT_VERSION = 'inquiry-communication-v2'

const requestRegisteredPayloadEndpoint = (
  path: string,
  token: string,
  options?: { body?: unknown; method?: 'GET' | 'PATCH' | 'POST' | 'PUT' },
): Promise<Response> =>
  handleEndpoints({
    config,
    request: new Request(
      new URL(
        path.replace(
          '/api/clinic-dashboard/inquiries',
          `/api/clinic-dashboard/clinics/${currentClinicTarget}/inquiries`,
        ),
        'https://payload-http-boundary.test',
      ),
      {
        body: typeof options?.body === 'undefined' ? undefined : JSON.stringify(options.body),
        headers: {
          Authorization: `Bearer ${token}`,
          [CONTRACT_HEADER]: CONTRACT_VERSION,
          'X-Findmydoc-Clinic-Scope-Contract': 'clinic-scope-v1',
          ...(typeof options?.body === 'undefined' ? {} : { 'Content-Type': 'application/json' }),
        },
        method: options?.method ?? 'GET',
      },
    ),
  })

describe('inquiry communication registered Payload HTTP boundary', () => {
  let payload: Payload
  let clinicId: number
  let foreignClinicId: number
  let patientReq: PayloadRequest
  let inquiryId: string
  const patientToken = 'synthetic-patient-http-token'
  const clinicToken = 'synthetic-clinic-http-token'
  const foreignClinicToken = 'synthetic-foreign-clinic-http-token'
  const createdInquiryIds: Array<number | string> = []
  const createdPatientIds: Array<number | string> = []
  const createdStaffIds: Array<number | string> = []
  const uploadedAttachmentIds: Array<string> = []
  const slugPrefix = testSlug('inquiryCommunication.http.test.ts')
  const clinicInquiryPath = '/api/clinic-dashboard/inquiries'
  const draftPath = `${clinicInquiryPath}/attachments/drafts`

  const uploadClinicAttachment = async (
    file: { fileName: string; mimeType: string; sizeBytes: number },
    bytes: Uint8Array<ArrayBuffer>,
  ) => {
    const draftResponse = await requestRegisteredPayloadEndpoint(draftPath, clinicToken, {
      body: { ...file, inquiryId },
      method: 'POST',
    })
    expect(draftResponse.status).toBe(201)
    const { draftId, upload } = (await draftResponse.json()) as AttachmentDraftDTO
    uploadedAttachmentIds.push(draftId)
    const put = await fetch(upload.url, { body: bytes, headers: upload.headers, method: upload.method })
    expect(put.ok).toBe(true)
    return draftId
  }

  const finalizeClinicAttachment = (draftId: string) =>
    requestRegisteredPayloadEndpoint(`${draftPath}/finalize`, clinicToken, {
      body: { draftId, inquiryId },
      method: 'POST',
    })

  const bindClinicAttachment = async (draftId: string, suffix: string) => {
    const detailResponse = await requestRegisteredPayloadEndpoint(
      `${clinicInquiryPath}/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
      clinicToken,
    )
    expect(detailResponse.status).toBe(200)
    const { inquiry } = (await detailResponse.json()) as InquiryMutationResultDTO
    return requestRegisteredPayloadEndpoint(`${clinicInquiryPath}/messages`, clinicToken, {
      body: {
        attachmentDraftId: draftId,
        expectedRevision: inquiry.revision,
        idempotencyKey: `${slugPrefix}-${suffix}`,
        inquiryId,
        text: 'Synthetic attachment storage proof.',
      },
      method: 'POST',
    })
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const city = (await payload.find({ collection: 'cities', depth: 0, limit: 1, overrideAccess: true })).docs[0]
    if (!city) throw new Error('Expected a baseline city for the registered HTTP boundary test.')

    const localFixture = await createClinicFixture(payload, city.id, { slugPrefix })
    clinicId = localFixture.clinic.id
    currentClinicTarget = clinicId
    await payload.update({
      collection: 'clinics',
      data: { status: 'approved' },
      depth: 0,
      id: clinicId,
      overrideAccess: true,
    })
    const foreignFixture = await createClinicFixture(payload, city.id, {
      clinicIndex: 1,
      doctorIndex: 1,
      slugPrefix: `${slugPrefix}-foreign`,
    })
    foreignClinicId = foreignFixture.clinic.id
    await payload.update({
      collection: 'clinics',
      data: { status: 'approved' },
      depth: 0,
      id: foreignClinicId,
      overrideAccess: true,
    })

    const localStaff = await createClinicTestUser(payload, {
      createdStaffIds,
      emailPrefix: `${slugPrefix}-staff`,
      firstName: 'Synthetic',
      lastName: 'Clinician',
      supabaseUserId: randomUUID(),
    })
    await asClinicScopedPayloadUser(payload, localStaff, clinicId)
    const localStaffEmail = localStaff.email
    const localStaffSubject = localStaff.supabaseUserId
    if (!localStaffEmail || !localStaffSubject) {
      throw new Error('Expected synthetic local staff to have an email and Supabase subject.')
    }
    syntheticBearerUsers.set(clinicToken, {
      email: localStaffEmail,
      firstName: 'Synthetic',
      lastName: 'Clinician',
      subject: localStaffSubject,
    })

    const foreignStaff = await createClinicTestUser(payload, {
      createdStaffIds,
      emailPrefix: `${slugPrefix}-foreign-staff`,
      firstName: 'Foreign',
      lastName: 'Clinician',
      supabaseUserId: randomUUID(),
    })
    await asClinicScopedPayloadUser(payload, foreignStaff, foreignClinicId)
    const foreignStaffEmail = foreignStaff.email
    const foreignStaffSubject = foreignStaff.supabaseUserId
    if (!foreignStaffEmail || !foreignStaffSubject) {
      throw new Error('Expected synthetic foreign staff to have an email and Supabase subject.')
    }
    syntheticBearerUsers.set(foreignClinicToken, {
      email: foreignStaffEmail,
      firstName: 'Foreign',
      lastName: 'Clinician',
      subject: foreignStaffSubject,
    })

    const patient = await createPatientTestUser(payload, {
      createdPatientIds,
      emailPrefix: `${slugPrefix}-patient`,
      firstName: 'Synthetic',
      lastName: 'Patient',
      supabaseUserId: randomUUID(),
    })
    if (!patient.email || !patient.supabaseUserId) throw new Error('Expected the synthetic patient identity.')
    syntheticBearerUsers.set(patientToken, {
      email: patient.email,
      firstName: 'Synthetic',
      lastName: 'Patient',
      subject: patient.supabaseUserId,
      type: 'patient',
    })
    patientReq = await createLocalReq({}, payload)
    patientReq.user = asPayloadPatientUser(patient)
    const created = await createVerifiedPatientInquiry(patientReq, {
      clinicId: String(clinicId),
      consent: true,
      doctorId: String(localFixture.doctor.id),
      idempotencyKey: `${slugPrefix}-create`,
      message: 'Synthetic registered HTTP boundary inquiry.',
      phoneNumber: '+493000000011',
      treatmentTimeline: 'within_two_weeks',
    })
    createdInquiryIds.push(created.inquiry.id)
    inquiryId = created.inquiry.id
  }, 60_000)

  afterAll(async () => {
    syntheticBearerUsers.clear()
    if (uploadedAttachmentIds.length > 0) {
      await cleanupSyntheticInquiryAttachmentObjects(payload, {
        limit: uploadedAttachmentIds.length,
        where: { id: { in: uploadedAttachmentIds } },
      })
    }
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
    await payload.delete({
      collection: 'doctors',
      overrideAccess: true,
      trash: true,
      where: { clinic: { equals: clinicId } },
    })
    await payload.delete({
      collection: 'doctors',
      overrideAccess: true,
      trash: true,
      where: { clinic: { equals: foreignClinicId } },
    })
    await payload.delete({ collection: 'clinics', id: clinicId, overrideAccess: true, trash: true })
    await payload.delete({ collection: 'clinics', id: foreignClinicId, overrideAccess: true, trash: true })
  })

  it('routes queue, detail, and mutation through registered methods with private live responses', async () => {
    const queueResponse = await requestRegisteredPayloadEndpoint('/api/clinic-dashboard/inquiries', clinicToken)
    expect(queueResponse.status).toBe(200)
    expect(queueResponse.headers.get('cache-control')).toBe('private, no-store')
    expect(queueResponse.headers.get('expires')).toBe('0')
    expect(queueResponse.headers.get('pragma')).toBe('no-cache')
    expect(queueResponse.headers.get('vary')).toContain('Authorization')
    expect(queueResponse.headers.get('vary')).toContain(CONTRACT_HEADER)
    const queue = (await queueResponse.json()) as { items: Array<{ id: string }> }
    expect(queue.items.map((item) => item.id)).toEqual([inquiryId])

    const detailResponse = await requestRegisteredPayloadEndpoint(
      `/api/clinic-dashboard/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
      clinicToken,
    )
    expect(detailResponse.status).toBe(200)
    await expect(detailResponse.json()).resolves.toMatchObject({ inquiry: { id: inquiryId } })

    const mutationResponse = await requestRegisteredPayloadEndpoint(
      '/api/clinic-dashboard/inquiries/notes',
      clinicToken,
      {
        body: {
          idempotencyKey: `${slugPrefix}-http-note`,
          inquiryId,
          text: 'Synthetic note sent through the registered Payload HTTP route.',
        },
        method: 'POST',
      },
    )
    expect(mutationResponse.status).toBe(200)
    await expect(mutationResponse.json()).resolves.toMatchObject({
      inquiry: {
        id: inquiryId,
        timeline: expect.arrayContaining([
          expect.objectContaining({
            kind: 'internal-note',
            text: 'Synthetic note sent through the registered Payload HTTP route.',
          }),
        ]),
      },
      replayed: false,
    })
  })

  it('denies a foreign clinic target through the registered detail route', async () => {
    const response = await requestRegisteredPayloadEndpoint(
      `/api/clinic-dashboard/inquiries/detail?inquiryId=${encodeURIComponent(inquiryId)}`,
      foreignClinicToken,
    )

    expect(response.status).toBe(403)
    await expect(response.json()).resolves.toEqual({ error: { code: 'INQUIRY_ACCESS_DENIED' } })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
  })

  it('preserves an authorized 5 MiB PDF through its registered attachment routes', async () => {
    const pdf = createInquiryAttachmentLimitPdf()
    const sizeBytes = 5_242_880
    const file = { fileName: 'Synthetic limit.pdf', mimeType: 'application/pdf', sizeBytes }
    expect(pdf.byteLength).toBe(sizeBytes)

    for (const invalid of [{ sizeBytes: sizeBytes + 1 }, { mimeType: 'text/plain' }]) {
      const response = await requestRegisteredPayloadEndpoint(draftPath, clinicToken, {
        body: { ...file, inquiryId, ...invalid },
        method: 'POST',
      })
      expect(response.status).toBe(400)
      await expect(response.json()).resolves.toEqual({ error: { code: 'INQUIRY_INVALID_INPUT' } })
    }

    const draftId = await uploadClinicAttachment(file, pdf)
    expect((await finalizeClinicAttachment(draftId)).status).toBe(200)
    const attachmentQuery = `attachmentId=${encodeURIComponent(draftId)}`
    const previewPath = `${clinicInquiryPath}/attachments/preview?${attachmentQuery}`
    const digest = (body: Uint8Array) => createHash('sha256').update(body).digest('hex')
    const expectedDigest = digest(pdf)
    const checkPdf = async (response: Response, disposition: 'inline' | 'attachment') => {
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(response.headers.get('content-type')).toBe('application/pdf')
      expect(response.headers.get('content-disposition')).toMatch(new RegExp(`^${disposition};`))
      expect(response.headers.get('location')).toBeNull()
      const body = await response.arrayBuffer()
      expect(body.byteLength).toBe(sizeBytes)
      expect(digest(new Uint8Array(body))).toBe(expectedDigest)
    }
    expect((await requestRegisteredPayloadEndpoint(previewPath, clinicToken)).status).toBe(404)
    expect((await finalizeClinicAttachment(draftId)).status).toBe(200)

    const sent = await bindClinicAttachment(draftId, 'limit-pdf-bind')
    expect(sent.status).toBe(200)
    const { inquiry: sentInquiry } = (await sent.json()) as InquiryMutationResultDTO
    expect(sentInquiry.timeline).toContainEqual(
      expect.objectContaining({
        attachment: { fileName: file.fileName, id: draftId, mimeType: 'application/pdf', sizeBytes },
        kind: 'external-message',
      }),
    )

    await checkPdf(await requestRegisteredPayloadEndpoint(previewPath, clinicToken), 'inline')
    await checkPdf(
      await requestRegisteredPayloadEndpoint(
        `/api/patient/inquiries/attachments/download?${attachmentQuery}`,
        patientToken,
      ),
      'attachment',
    )
    const denied = await requestRegisteredPayloadEndpoint(previewPath, foreignClinicToken)
    expect(denied.status).toBe(403)
    expect(denied.headers.get('cache-control')).toBe('private, no-store')
    expect(denied.headers.get('location')).toBeNull()
    await expect(denied.json()).resolves.toEqual({ error: { code: 'INQUIRY_ACCESS_DENIED' } })
  })

  it('hides a foreign inquiry attachment from clinic staff using their own clinic path', async () => {
    const png = createTinyPngFile('Synthetic clinic attachment.png')
    const draftId = await uploadClinicAttachment(
      { fileName: png.name, mimeType: png.mimetype, sizeBytes: png.size },
      new Uint8Array(png.data),
    )
    expect((await finalizeClinicAttachment(draftId)).status).toBe(200)
    expect((await bindClinicAttachment(draftId, 'foreign-clinic-bind')).status).toBe(200)

    const preview = `attachments/preview?attachmentId=${encodeURIComponent(draftId)}`
    const allowed = await requestRegisteredPayloadEndpoint(`${clinicInquiryPath}/${preview}`, clinicToken)
    expect(allowed.status).toBe(200)
    expect((await allowed.arrayBuffer()).byteLength).toBe(png.size)

    const denied = await requestRegisteredPayloadEndpoint(
      `/api/clinic-dashboard/clinics/${foreignClinicId}/inquiries/${preview}`,
      foreignClinicToken,
    )
    expect(denied.status).toBe(404)
    expect(denied.headers.get('cache-control')).toBe('private, no-store')
    expect(denied.headers.get('location')).toBeNull()
    await expect(denied.json()).resolves.toEqual({ error: { code: 'INQUIRY_NOT_FOUND' } })
  })

  it('does not route an unregistered method to the queue handler', async () => {
    const response = await requestRegisteredPayloadEndpoint('/api/clinic-dashboard/inquiries', clinicToken, {
      body: {},
      method: 'POST',
    })

    expect(response.status).toBe(404)
  })
})
