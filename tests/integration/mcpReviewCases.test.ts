import { randomUUID } from 'node:crypto'
import { createLocalReq, getPayload, type Payload, type TypedUser } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { reviewReportPostHandler } from '@/collections/reviews/reportEndpoint'
import type { ReviewAppeal, ReviewResponse } from '@/payload-types'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { testSlug } from '../fixtures/testSlug'
import {
  asClinicScopedPayloadUser,
  asPayloadPatientUser,
  asPayloadStaffUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPatientTestUser,
  createPlatformTestUser,
} from '../fixtures/testUsers'

describe('MCP review cases', () => {
  let payload: Payload
  let platformUser: TypedUser
  const keyIds: number[] = []
  const clinicIds: number[] = []
  const doctorIds: number[] = []
  const reviewIds: number[] = []
  const reportIds: number[] = []
  const appealIds: number[] = []
  const responseIds: number[] = []
  const patientIds: Array<number | string> = []
  const staffIds: Array<number | string> = []
  const caseToken = randomUUID()
  const searchToken = randomUUID()
  const slugPrefix = testSlug('mcpReviewCases.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: slugPrefix + '-platform',
      createdStaffIds: staffIds,
    })
    platformUser = asPayloadStaffUser(staff)
    for (const [token, grants] of [
      [caseToken, { reviewCases: { read: true } }],
      [searchToken, { reviewSearch: { read: true } }],
    ] as const) {
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        overrideAccess: true,
        data: { user: staff.id, enableAPIKey: true, apiKey: token, ...grants },
      })
      keyIds.push(key.id)
    }
  }, 60_000)

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'reviewReports', ids: reportIds },
      { collection: 'reviewAppeals', ids: appealIds },
      { collection: 'reviewResponses', ids: responseIds },
      { collection: 'reviews', ids: reviewIds },
      { collection: 'doctors', ids: doctorIds },
      { collection: 'clinics', ids: clinicIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds, patientIds })
  })

  function call(args: Record<string, unknown>, token = caseToken, name = 'listReviewCases') {
    return sendMcpRequest(payload, token, {
      method: 'tools/call',
      params: { name, arguments: args },
    })
  }

  it('advertises and invokes case lookup only with its independent read grant', async () => {
    const canTriage = await sendMcpRequest(payload, caseToken, { method: 'tools/list' })
    expect(canTriage.result?.tools).toEqual([
      expect.objectContaining({
        name: 'listReviewCases',
        inputSchema: expect.objectContaining({
          required: ['kind'],
          properties: expect.objectContaining({
            kind: expect.objectContaining({ enum: ['patientReport', 'clinicAppeal', 'clinicResponse'] }),
          }),
          additionalProperties: false,
        }),
      }),
    ])
    const lookup = await call({ kind: 'patientReport' })
    expect(lookup.result?.structuredContent?.cases).toEqual(expect.any(Array))

    const unexpectedMutation = await call({ kind: 'clinicAppeal', action: 'dismiss' })
    expect(unexpectedMutation.result).toMatchObject({
      isError: true,
      structuredContent: { code: 'invalid_input' },
    })
    const unknownWrite = await call({ id: 1, status: 'dismissed' }, caseToken, 'updateReviewAppeals')
    expect(unknownWrite.error !== undefined || unknownWrite.result?.isError === true).toBe(true)

    const canSearch = await sendMcpRequest(payload, searchToken, { method: 'tools/list' })
    expect(canSearch.result?.tools?.map(({ name }) => name)).toEqual(['searchReviews'])
    const denied = await call({ kind: 'patientReport' }, searchToken)
    expect(denied.error !== undefined || denied.result?.isError === true).toBe(true)
    expect(denied.result?.structuredContent?.cases).toBeUndefined()
  })

  it('returns protected case links and only the permitted metadata for each case type', async () => {
    await ensureBaseline(payload)
    const [city, treatment] = await Promise.all([
      payload.find({ collection: 'cities', limit: 1 }),
      payload.find({ collection: 'treatments', limit: 1 }),
    ])
    if (!city.docs[0] || !treatment.docs[0]) throw new Error('Expected baseline city and Treatment')
    const { clinic, doctor } = await createClinicFixture(payload, city.docs[0].id, { slugPrefix })
    clinicIds.push(clinic.id)
    doctorIds.push(doctor.id)
    await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'approved' } })
    const clinicStaff = await createClinicTestUser(payload, {
      emailPrefix: slugPrefix + '-clinic',
      createdStaffIds: staffIds,
    })
    const clinicUser = await asClinicScopedPayloadUser(payload, clinicStaff, clinic.id)

    const patient = await createPatientTestUser(payload, {
      emailPrefix: slugPrefix + '-patient',
      createdPatientIds: patientIds,
    })
    const review = await payload.create({
      collection: 'reviews',
      overrideAccess: true,
      depth: 0,
      data: {
        patient: patient.id,
        clinic: clinic.id,
        doctor: doctor.id,
        treatment: treatment.docs[0].id,
        comment: 'Synthetic review text for the moderation case.',
        status: 'approved',
        reviewDate: '2026-03-01T10:00:00.000Z',
        starRating: 5,
        authorVisibility: 'anonymous',
        publicMeasure: 'none',
        withdrawalState: 'active',
      },
    })
    reviewIds.push(review.id)
    const reportReason = 'privacy_concern: this is a private report, without a structured category.'
    const req = await createLocalReq({ user: asPayloadPatientUser(patient) }, payload)
    req.routeParams = { id: String(review.id) }
    req.headers.set('content-type', 'application/json')
    req.json = async () => ({ reason: reportReason })
    expect((await reviewReportPostHandler(req)).status).toBe(201)
    const {
      docs: [report],
    } = await payload.find({
      collection: 'reviewReports',
      where: { review: { equals: review.id } },
      limit: 1,
      overrideAccess: false,
      user: platformUser,
    })
    if (!report) throw new Error('Expected the submitted report')
    reportIds.push(report.id)
    await payload.update({
      collection: 'reviewReports',
      id: report.id,
      data: { status: 'reviewed' },
      user: platformUser,
      overrideAccess: false,
    })

    const appealDetails = 'This synthetic appeal contains private clinic details.'
    const appeal = await payload.create({
      collection: 'reviewAppeals',
      data: { review: review.id, reason: 'privacy_concern', details: appealDetails } as ReviewAppeal,
      user: clinicUser,
      overrideAccess: false,
      depth: 0,
    })
    appealIds.push(appeal.id)
    await payload.update({
      collection: 'reviewAppeals',
      id: appeal.id,
      data: { status: 'under_review' },
      user: platformUser,
      overrideAccess: false,
    })
    const appealDecision = 'This reason explains the private appeal decision.'
    await payload.update({
      collection: 'reviewAppeals',
      id: appeal.id,
      data: { status: 'dismissed', decisionReason: appealDecision },
      user: platformUser,
      overrideAccess: false,
    })

    const pendingReply = 'The clinic has a private response pending moderation.'
    const response = await payload.create({
      collection: 'reviewResponses',
      data: { review: review.id, pendingResponse: { body: pendingReply } } as ReviewResponse,
      user: clinicUser,
      overrideAccess: false,
      depth: 0,
    })
    responseIds.push(response.id)

    const origin = 'https://moderation.example.test'
    const clinicReference = { id: clinic.id, name: clinic.name }
    vi.stubEnv('NEXT_PUBLIC_SERVER_URL', origin)
    try {
      const reportList = await call({ kind: 'patientReport', limit: 1 })
      const appealList = await call({ kind: 'clinicAppeal', limit: 1 })
      const responseList = await call({ kind: 'clinicResponse', limit: 1 })
      expect(reportList.result?.structuredContent?.cases).toEqual([
        {
          kind: 'patientReport',
          caseNumber: report.id,
          clinic: clinicReference,
          status: 'reviewed',
          adminUrl: origin + '/admin/collections/reviewReports/' + report.id,
        },
      ])
      expect(appealList.result?.structuredContent?.cases).toEqual([
        {
          kind: 'clinicAppeal',
          caseNumber: appeal.id,
          clinic: clinicReference,
          status: 'dismissed',
          category: 'privacy_concern',
          adminUrl: origin + '/admin/collections/reviewAppeals/' + appeal.id,
        },
      ])
      expect(responseList.result?.structuredContent?.cases).toEqual([
        {
          kind: 'clinicResponse',
          caseNumber: response.id,
          clinic: clinicReference,
          status: 'pending',
          adminUrl: origin + '/admin/collections/reviewResponses/' + response.id,
        },
      ])
      const serialized = JSON.stringify([reportList, appealList, responseList])
      for (const value of [reportReason, appealDetails, appealDecision, pendingReply, patient.email, review.comment]) {
        expect(serialized).not.toContain(value)
      }

      await payload.update({
        collection: 'reviewResponses',
        id: response.id,
        data: { moderationStatus: 'approved' },
        user: platformUser,
        overrideAccess: false,
      })
      const moderated = await call({ kind: 'clinicResponse', limit: 1 })
      const previousTotal = responseList.result?.structuredContent?.totalDocs
      expect(typeof previousTotal).toBe('number')
      expect(moderated.result?.structuredContent).toMatchObject({
        cases: expect.any(Array),
        totalDocs: Number(previousTotal) - 1,
      })
      expect(moderated.result?.structuredContent?.cases).not.toContainEqual(
        expect.objectContaining({ caseNumber: response.id }),
      )
    } finally {
      vi.unstubAllEnvs()
    }
  }, 60_000)
})
