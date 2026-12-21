import { randomUUID } from 'node:crypto'
import messages from '@findmydoc-platform/ui-copy/en.json'
import { createLocalReq, getPayload, type Payload, type TypedUser } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { reviewModerationPostHandler } from '@/collections/reviews/endpoints'
import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import type { Review, ReviewResponse } from '@/payload-types'
import { getClinicDetailServerData } from '@/utilities/clinicDetail/serverData'
import { createActiveClinicPair, createClinicPair } from '../fixtures/clinicPair'
import { prepareClinicGalleryAndHours } from '../fixtures/createPublicClinicFixture'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { createClinicFixture } from '../fixtures/createClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { testSlug } from '../fixtures/testSlug'
import {
  asClinicScopedPayloadUser,
  asPayloadStaffUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPatientTestUser,
  createPlatformTestUser,
} from '../fixtures/testUsers'

const visibleText = 'The clinic explained the treatment clearly.'
const removedText = 'Private text removed by the moderator.'
const privateReason = 'Synthetic moderation decision.'
const publicReply = 'Thank you for sharing your experience.'
const pendingReply = 'This reply revision is still being reviewed.'
const hiddenText = 'This review belongs to an unpublished clinic.'

describe('MCP review search', () => {
  let payload: Payload
  let platformUser: TypedUser
  let clinicUser: TypedUser
  let visibleClinic: Awaited<ReturnType<typeof createClinicFixture>>
  let hiddenClinic: Awaited<ReturnType<typeof createClinicFixture>>
  let treatmentId: number
  let offeringId: number
  let ordinaryReview: Review
  let redactedReview: Review
  let pendingReview: Review
  let hiddenReview: Review

  const keyIds: number[] = []
  const clinicIds: number[] = []
  const reviewIds: number[] = []
  const responseIds: number[] = []
  const staffIds: Array<number | string> = []
  const patientIds: Array<number | string> = []
  const searchToken = randomUUID()
  const unrelatedToken = randomUUID()
  const slugPrefix = testSlug('mcpReviewSearch.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: slugPrefix + '-platform',
      createdStaffIds: staffIds,
    })
    platformUser = asPayloadStaffUser(staff)
    for (const [token, grants] of [
      [searchToken, { reviewSearch: { read: true } }],
      [unrelatedToken, { clinicOnboardingTasks: { read: true } }],
    ] as const) {
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        overrideAccess: true,
        data: { user: staff.id, enableAPIKey: true, apiKey: token, ...grants },
      })
      keyIds.push(key.id)
    }
    await createReviewScenario()
  }, 60_000)

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'reviewResponses', ids: responseIds },
      { collection: 'reviews', ids: reviewIds },
      { collection: 'clinics', ids: clinicIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds, patientIds })
  })

  function call(args: Record<string, unknown>, token = searchToken) {
    return sendMcpRequest(payload, token, {
      method: 'tools/call',
      params: { name: 'searchReviews', arguments: args },
    })
  }

  async function createReview(
    { clinic, doctor }: Awaited<ReturnType<typeof createClinicFixture>>,
    comment: string,
    status: Review['status'],
    reviewDate: string,
  ) {
    const patient = await createPatientTestUser(payload, {
      emailPrefix: slugPrefix + '-patient-' + reviewIds.length,
      createdPatientIds: patientIds,
    })
    const review = await payload.create({
      collection: 'reviews',
      overrideAccess: true,
      depth: 0,
      data: {
        clinic: clinic.id,
        doctor: doctor.id,
        treatment: treatmentId,
        patient: patient.id,
        comment,
        status,
        reviewDate,
        starRating: 5,
        authorVisibility: 'anonymous',
        publicMeasure: 'none',
        withdrawalState: 'active',
      },
    })
    reviewIds.push(review.id)
    return review
  }

  async function createResponse(review: Review, body: string) {
    const response = await payload.create({
      collection: 'reviewResponses',
      data: { review: review.id, pendingResponse: { body } } as ReviewResponse,
      user: clinicUser,
      overrideAccess: false,
      depth: 0,
    })
    responseIds.push(response.id)
    return response
  }

  async function createReviewScenario() {
    await ensureBaseline(payload)
    const [city, treatment] = await Promise.all([
      payload.find({ collection: 'cities', limit: 1 }),
      payload.find({ collection: 'treatments', limit: 2 }),
    ])
    if (!city.docs[0] || !treatment.docs[0] || !treatment.docs[1])
      throw new Error('Expected baseline city and Treatment')
    treatmentId = treatment.docs[0].id
    visibleClinic = await createClinicFixture(payload, city.docs[0].id, { slugPrefix: slugPrefix + '-public' })
    const clinicId = visibleClinic.clinic.id
    clinicIds.push(clinicId)
    const { offer } = await createClinicPair(payload, {
      clinicId,
      doctorId: visibleClinic.doctor.id,
      treatmentId,
      active: 'both',
      price: 250,
    })
    offeringId = offer.id
    const second = await createActiveClinicPair(payload, clinicId, treatment.docs[1].id)
    await createClinicPair(payload, { clinicId, doctorId: second.doctor.id, offerId: offeringId })
    await prepareClinicGalleryAndHours(payload, clinicId)
    await payload.update({ collection: 'clinics', id: clinicId, data: { status: 'approved' } })

    hiddenClinic = await createClinicFixture(payload, city.docs[0].id, { slugPrefix: slugPrefix + '-hidden' })
    clinicIds.push(hiddenClinic.clinic.id)
    await createClinicPair(payload, {
      clinicId: hiddenClinic.clinic.id,
      doctorId: hiddenClinic.doctor.id,
      treatmentId,
      active: 'both',
    })
    await payload.update({ collection: 'clinics', id: hiddenClinic.clinic.id, data: { status: 'draft' } })
    const clinicStaff = await createClinicTestUser(payload, {
      emailPrefix: slugPrefix + '-clinic',
      createdStaffIds: staffIds,
    })
    clinicUser = await asClinicScopedPayloadUser(payload, clinicStaff, visibleClinic.clinic.id)

    ordinaryReview = await createReview(
      visibleClinic,
      'The consultation answered my questions.',
      'approved',
      '2026-03-01T10:00:00.000Z',
    )
    redactedReview = await createReview(
      visibleClinic,
      visibleText + ' ' + removedText,
      'approved',
      '2026-03-01T10:00:00.000Z',
    )
    pendingReview = await createReview(
      visibleClinic,
      'Private review awaiting publication.',
      'pending',
      '2026-03-01T11:00:00.000Z',
    )
    hiddenReview = await createReview(hiddenClinic, hiddenText, 'approved', '2026-03-01T12:00:00.000Z')

    await createResponse(ordinaryReview, pendingReply)
    const response = await createResponse(redactedReview, publicReply)
    await payload.update({
      collection: 'reviewResponses',
      id: response.id,
      data: { moderationStatus: 'approved' },
      user: platformUser,
      overrideAccess: false,
    })
    await payload.update({
      collection: 'reviewResponses',
      id: response.id,
      data: { pendingResponse: { body: pendingReply } } as ReviewResponse,
      user: clinicUser,
      overrideAccess: false,
    })

    const req = await createLocalReq({ user: platformUser }, payload)
    req.routeParams = { id: redactedReview.id }
    req.json = async () => ({ measure: 'redaction', reason: privateReason, publicComment: visibleText })
    expect((await reviewModerationPostHandler(req)).status).toBe(200)
  }

  it('advertises and invokes review search only for the current key with the review search grant', async () => {
    const listing = await sendMcpRequest(payload, searchToken, { method: 'tools/list' })
    expect(listing.result?.tools?.find(({ name }) => name === 'searchReviews')).toMatchObject({
      inputSchema: {
        properties: { reviewId: {}, clinicId: {}, status: {}, page: {}, limit: {} },
        additionalProperties: false,
      },
    })
    const unrelated = await sendMcpRequest(payload, unrelatedToken, { method: 'tools/list' })
    expect(unrelated.result?.tools?.map(({ name }) => name)).toContain('readClinicOnboarding')
    expect(unrelated.result?.tools?.map(({ name }) => name)).not.toContain('searchReviews')
    const denied = await call({}, unrelatedToken)
    expect(denied.error !== undefined || denied.result?.isError === true).toBe(true)
    expect(denied.result?.structuredContent?.reviews).toBeUndefined()
  })

  it('shows authorized review states and the Website projection without private review or response data', async () => {
    const { result } = await call({ clinicId: visibleClinic.clinic.id })
    expect(result?.isError).toBeUndefined()
    expect(result?.structuredContent).toEqual({
      page: 1,
      totalDocs: 3,
      totalPages: 1,
      hasNextPage: false,
      reviews: [
        {
          reviewId: pendingReview.id,
          clinicId: visibleClinic.clinic.id,
          status: 'pending',
          reviewDate: pendingReview.reviewDate,
          starRating: 5,
          isPubliclyVisible: false,
        },
        {
          reviewId: ordinaryReview.id,
          clinicId: visibleClinic.clinic.id,
          status: 'approved',
          reviewDate: ordinaryReview.reviewDate,
          starRating: 5,
          isPubliclyVisible: true,
          publicReview: {
            kind: 'text',
            comment: ordinaryReview.comment,
            doctor: { id: String(visibleClinic.doctor.id) },
            treatment: { id: String(treatmentId) },
          },
        },
        {
          reviewId: redactedReview.id,
          clinicId: visibleClinic.clinic.id,
          status: 'approved',
          reviewDate: redactedReview.reviewDate,
          starRating: 5,
          isPubliclyVisible: true,
          publicReview: {
            kind: 'text',
            comment: visibleText,
            notice: { kind: 'redaction' },
            response: { body: publicReply, approvedAt: expect.any(String) },
          },
        },
      ],
    })
    expect(JSON.stringify(result)).not.toContain(removedText)
    expect(JSON.stringify(result)).not.toContain(privateReason)
    expect(JSON.stringify(result)).not.toContain(pendingReply)

    const translate = createClinicProfileTranslator('en', messages.website.clinicProfile)
    const website = await getClinicDetailServerData(
      payload,
      visibleClinic.clinic.slug,
      { draft: false, locale: 'en' },
      translate,
    )
    expect(website?.reviews.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: String(ordinaryReview.id),
          comment: ordinaryReview.comment,
          doctor: { id: String(visibleClinic.doctor.id) },
          treatment: { id: String(treatmentId) },
        }),
        expect.objectContaining({
          id: String(redactedReview.id),
          comment: visibleText,
          response: expect.objectContaining({ body: publicReply }),
        }),
      ]),
    )
    expect(
      await getClinicDetailServerData(payload, hiddenClinic.clinic.slug, { draft: false, locale: 'en' }, translate),
    ).toBeNull()
    const hidden = await call({ reviewId: hiddenReview.id })
    expect(hidden.result?.structuredContent?.reviews).toEqual([
      {
        reviewId: hiddenReview.id,
        clinicId: hiddenClinic.clinic.id,
        status: 'approved',
        reviewDate: hiddenReview.reviewDate,
        starRating: 5,
        isPubliclyVisible: false,
      },
    ])
    expect(JSON.stringify(hidden.result)).not.toContain(hiddenText)

    await payload.update({ collection: 'doctors', id: visibleClinic.doctor.id, data: { active: false } })
    await payload.update({ collection: 'clinictreatments', id: offeringId, data: { active: false } })
    const withoutReferences = await call({ reviewId: ordinaryReview.id })
    expect(withoutReferences.result?.structuredContent?.reviews).toEqual([
      {
        reviewId: ordinaryReview.id,
        clinicId: visibleClinic.clinic.id,
        status: 'approved',
        reviewDate: ordinaryReview.reviewDate,
        starRating: 5,
        isPubliclyVisible: true,
        publicReview: { kind: 'text', comment: ordinaryReview.comment },
      },
    ])
  }, 60_000)

  it('rejects private predicates and ordering controls and bounds pagination over projected metadata', async () => {
    const clinicId = visibleClinic.clinic.id
    for (const privateInput of [
      { where: { comment: { contains: removedText } } },
      { query: removedText },
      { sort: 'moderationReason' },
      { select: ['patient'] },
      { depth: 1 },
      { limit: 51 },
    ]) {
      expect((await call({ clinicId, ...privateInput })).result).toMatchObject({
        isError: true,
        structuredContent: { code: 'invalid_input' },
      })
    }
    const secondPage = await call({ clinicId, status: 'approved', page: 2, limit: 1 })
    expect(secondPage.result?.structuredContent).toMatchObject({
      reviews: [{ reviewId: redactedReview.id }],
      totalDocs: 2,
      totalPages: 2,
      page: 2,
      hasNextPage: false,
    })
    expect(JSON.stringify(secondPage.result)).not.toContain(removedText)
  })
})
