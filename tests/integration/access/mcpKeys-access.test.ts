import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createLocalReq, getPayload, type Payload } from 'payload'

import config from '@payload-config'
import {
  asPayloadStaffUser,
  cleanupTrackedUsers,
  createPlatformTestUser,
  type PayloadRequestUser,
} from '../../fixtures/testUsers'
import { postMcpBody, sendMcpRequest } from '../../fixtures/mcpRequest'
import { testSlug } from '../../fixtures/testSlug'
import { createActiveClinicPair } from '../../fixtures/clinicPair'
import { prepareClinicGalleryAndHours } from '../../fixtures/createPublicClinicFixture'
import { ensureBaseline } from '../../fixtures/ensureBaseline'

describe('MCP key management and client access', () => {
  let payload: Payload
  let admin: PayloadRequestUser
  let support: PayloadRequestUser
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const prefix = testSlug('mcpKeys-access.test.ts')

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
    const first = await createPlatformTestUser(payload, { emailPrefix: `${prefix}-admin`, createdStaffIds: staffIds })
    admin = asPayloadStaffUser(
      await payload.update({
        collection: 'platformStaff',
        id: first.id,
        data: { role: 'admin' },
        context: { trustedPlatformStaffOps: true },
        overrideAccess: true,
      }),
    )
    support = asPayloadStaffUser(
      await createPlatformTestUser(payload, {
        emailPrefix: `${prefix}-support`,
        createdStaffIds: staffIds,
      }),
    )
  }, 60000)

  afterAll(async () => {
    for (const id of keyIds) await payload.delete({ collection: 'payload-mcp-api-keys', id, overrideAccess: true })
    await cleanupTrackedUsers(payload, { staffIds })
  })

  it('accepts a single MCP message and rejects a batch of ordinary tool listings', async () => {
    const token = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      data: { user: admin.id, apiKey: token, enableAPIKey: true },
    })
    keyIds.push(key.id)
    expect(await sendMcpRequest(payload, token, { method: 'tools/list' })).toMatchObject({ result: { tools: [] } })
    const response = await postMcpBody(
      payload,
      token,
      [1, 2].map((id) => ({
        jsonrpc: '2.0',
        id,
        method: 'tools/list',
      })),
    )
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32600 }, id: null })
  })

  it('accepts a 4 MiB MCP request and rejects one additional UTF-8 byte', async () => {
    const token = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      data: { user: admin.id, apiKey: token, enableAPIKey: true },
    })
    keyIds.push(key.id)

    const limit = 4 * 1024 * 1024
    const listing = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: { _meta: { padding: 'ä' } },
    }
    const bodyBytes = () => Buffer.byteLength(JSON.stringify(listing), 'utf8')
    listing.params._meta.padding += 'x'.repeat(limit - bodyBytes())
    expect(bodyBytes()).toBe(limit)
    const accepted = await postMcpBody(payload, token, listing)
    expect(accepted.status).toBe(200)
    await accepted.text()

    listing.params._meta.padding += 'x'
    expect(bodyBytes()).toBe(limit + 1)
    const rejected = await postMcpBody(payload, token, listing)
    expect(rejected.status).toBe(413)
    expect(await rejected.json()).toMatchObject({ jsonrpc: '2.0', error: { code: -32600 }, id: null })
  })

  it('advertises exactly the task catalog and rejects retired calls for both current and old keys', async () => {
    const legacyGrants = {
      ...Object.fromEntries(
        ['pages', 'clinicGroups', 'clinicMedia', 'doctorMedia', 'cities', 'reviews'].map((name) => [
          name,
          { find: true },
        ]),
      ),
      ...Object.fromEntries(
        [
          'posts',
          'clinics',
          'doctors',
          'treatments',
          'medicalSpecialties',
          'accreditation',
          'categories',
          'tags',
          'countries',
          'clinictreatments',
          'doctortreatments',
          'doctorspecialties',
        ].map((name) => [name, { find: true, create: true, update: true }]),
      ),
      clinicOnboarding: { read: true, create: true, correct: true, decide: true },
      blogMedia: { upload: true },
      'payload-mcp-tool': {
        trashClinic: true,
        trashDoctor: true,
        deleteClinicTreatment: true,
        deleteDoctorTreatment: true,
        deleteDoctorSpecialty: true,
        publishClinicGalleryImage: true,
        uploadClinicGalleryImage: true,
        uploadDoctorImage: true,
        readDoctorImage: true,
        updateDoctorImage: true,
        deleteClinicImage: true,
        deleteDoctorImage: true,
        readClinicGallery: true,
        saveClinicGallery: true,
      },
    }
    const taskGrants = {
      clinicOnboardingTasks: { read: true, create: true, correct: true, decide: true },
      clinicProfiles: { read: true, edit: true, accreditation: true },
      clinicGallery: { read: true, upload: true, update: true, publish: true, delete: true },
      clinicTreatmentOfferings: { read: true, create: true, updatePrice: true, activate: true, deactivate: true },
      doctorProfiles: { read: true, create: true, edit: true, visibility: true },
      doctorAssignments: {
        read: true,
        manageSpecialty: true,
        manageTreatment: true,
        removeSpecialty: true,
        removeTreatment: true,
      },
      doctorImages: { read: true, readFile: true, select: true, editAlt: true, upload: true, delete: true },
      referenceData: { countries: true },
      postEditorial: { read: true, createDraft: true, editDraft: true, publish: true, uploadImage: true },
      reviewSearch: { read: true },
      reviewCases: { read: true },
    }
    const approved = [
      'stageClinicOnboarding',
      'readClinicOnboarding',
      'findEligibleClinicOnboardingStaff',
      'correctClinicOnboarding',
      'approveClinicOnboarding',
      'rejectClinicOnboarding',
      'readClinicProfiles',
      'updateClinicProfile',
      'readClinicGallery',
      'uploadClinicGalleryImage',
      'updateClinicGallery',
      'deleteClinicImage',
      'readClinicDoctors',
      'manageDoctorProfile',
      'uploadDoctorImage',
      'removeDoctorAssignment',
      'deleteDoctorImage',
      'readClinicTreatments',
      'manageClinicTreatment',
      'searchReferenceData',
      'readPosts',
      'managePostDraft',
      'publishPost',
      'uploadEditorialImage',
      'searchReviews',
      'listReviewCases',
    ]
    const unavailable = [
      'findPages',
      'findClinicGroups',
      'findClinicMedia',
      'findDoctorMedia',
      'findCities',
      'findReviews',
      ...[
        'Posts',
        'Clinics',
        'Doctors',
        'Treatments',
        'MedicalSpecialties',
        'Accreditation',
        'Categories',
        'Tags',
        'Countries',
        'Clinictreatments',
        'Doctortreatments',
        'Doctorspecialties',
      ].flatMap((suffix) => ['find', 'create', 'update'].map((verb) => verb + suffix)),
      'readClinicProfile',
      'saveClinicGallery',
      'publishClinicGalleryImage',
      'readDoctorImage',
      'updateDoctorImage',
      'deleteDoctorTreatment',
      'deleteDoctorSpecialty',
      'createPostDraft',
      'updatePostDraft',
      'trashClinic',
      'trashDoctor',
      'deleteClinicTreatment',
      'deleteClinics',
      'deleteDoctors',
      'deleteClinictreatments',
      'publishClinic',
      'reassignClinicTreatment',
      'updateReviews',
      'moderateReview',
    ]
    const cases = [
      { label: 'mixed', grants: { ...legacyGrants, ...taskGrants }, names: approved, denied: unavailable },
      { label: 'legacy', grants: legacyGrants, names: [], denied: [...unavailable, ...approved] },
      { label: 'default-off', grants: {}, names: [], denied: ['managePostDraft', 'updateClinicGallery'] },
    ]
    for (const { label, grants, names, denied } of cases) {
      const token = randomUUID()
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        overrideAccess: true,
        data: { user: admin.id, label: `${prefix}-${label}`, enableAPIKey: true, apiKey: token, ...grants },
      })
      keyIds.push(key.id)
      const listing = await sendMcpRequest(payload, token, { method: 'tools/list' })
      expect(listing.error, label).toBeUndefined()
      expect(listing.result?.tools?.map(({ name }) => name).sort(), label).toEqual([...names].sort())
      for (const name of denied) {
        const call = await sendMcpRequest(payload, token, {
          method: 'tools/call',
          params: { name, arguments: {} },
        })
        expect(call.result?.structuredContent, name).toBeUndefined()
        expect(call.error?.message ?? call.result?.content?.[0]?.text, name).toContain(
          names.length ? `Tool ${name} not found` : 'Tool not found',
        )
      }
    }
  }, 30000)

  it('keeps a staged clinic editable while protecting participation, first contact, and publication', async () => {
    const token = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: {
        user: support.id,
        label: `${prefix}-staged-clinic`,
        enableAPIKey: true,
        apiKey: token,
        clinicProfiles: { read: true, edit: true },
        clinicOnboardingTasks: { create: true, decide: true },
      },
    })
    keyIds.push(key.id)
    const call = (name: string, args: Record<string, unknown>) =>
      sendMcpRequest(payload, token, { method: 'tools/call', params: { name, arguments: args } })
    const {
      docs: [specialty],
    } = await payload.find({
      collection: 'medical-specialties',
      where: { parentSpecialty: { exists: false } },
      depth: 0,
      limit: 1,
    })
    const clinicName = `${prefix}-staged-${randomUUID()}`
    const staged = await call('stageClinicOnboarding', {
      requestKey: randomUUID(),
      staffMode: 'new_account',
      clinicName,
      clinicWebsite: 'https://example.org',
      medicalSpecialtyIds: [specialty!.id],
      contactFirstName: 'Initial',
      contactLastName: 'Contact',
      contactEmail: `${clinicName}@example.com`,
      contactRole: 'Clinic Management',
    })
    expect(staged.result?.structuredContent).toMatchObject({
      applicationId: expect.any(Number),
      applicationRevision: expect.any(String),
      clinicId: expect.any(Number),
    })
    const { applicationId, applicationRevision, clinicId } = staged.result?.structuredContent as {
      applicationId: number
      applicationRevision: string
      clinicId: number
    }

    const city = (await payload.find({ collection: 'cities', depth: 0, limit: 1 })).docs[0]!
    const country = typeof city.country === 'object' ? city.country.id : city.country
    const address = { city: city.id, country, street: 'Staged clinic street', houseNumber: '7', zipCode: '34000' }
    const update = await call('updateClinicProfile', {
      action: 'update',
      clinicId,
      profile: { address, supportedLanguages: ['english'] },
    })
    expect(update.result?.structuredContent).toEqual({ clinicId })
    const read = await call('readClinicProfiles', { action: 'read', clinicId, locale: 'de' })
    expect(read.result?.structuredContent).toMatchObject({
      clinicId,
      address,
      supportedLanguages: ['english'],
      isPubliclyVisible: false,
    })
    expect(read.result?.structuredContent).not.toHaveProperty('internalPrimaryContact')
    const onboardingRead = await call('readClinicOnboarding', { applicationId })
    expect(onboardingRead.result?.content?.[0]?.text ?? onboardingRead.error?.message).toContain(
      'Tool readClinicOnboarding not found',
    )

    for (const forbidden of [
      { status: 'approved' },
      { participationStatus: 'approved' },
      { internalPrimaryContact: { email: 'unrelated@example.com' } },
    ]) {
      expect(
        (await call('updateClinicProfile', { action: 'update', clinicId, profile: forbidden })).result,
      ).toMatchObject({
        isError: true,
        structuredContent: { code: 'invalid_input' },
      })
    }
    const adminReq = await createLocalReq({ user: support, req: { payloadAPI: 'REST' } }, payload)
    for (const forbidden of [
      { participationStatus: 'approved' },
      { internalPrimaryContact: { email: 'unrelated@example.com' } },
    ] as const) {
      await expect(
        payload.update({ collection: 'clinics', id: clinicId, data: forbidden, overrideAccess: false, req: adminReq }),
      ).rejects.toMatchObject({ status: 403 })
    }
    expect(
      (await payload.find({ collection: 'clinics', where: { id: { equals: clinicId } }, overrideAccess: false })).docs,
    ).toHaveLength(0)

    await createActiveClinicPair(payload, clinicId)
    await prepareClinicGalleryAndHours(payload, clinicId)
    const publicationReq = await createLocalReq({ user: support, req: { payloadAPI: 'REST' } }, payload)
    await payload.update({
      collection: 'clinics',
      id: clinicId,
      data: { status: 'approved' },
      overrideAccess: false,
      req: publicationReq,
    })
    expect(
      (
        await payload.find({
          collection: 'clinics',
          where: { id: { equals: clinicId } },
          depth: 0,
          overrideAccess: false,
        })
      ).docs,
    ).toMatchObject([{ status: 'approved', address }])
    expect(
      await payload.findByID({ collection: 'clinics', id: clinicId, user: support, overrideAccess: false }),
    ).toMatchObject({
      participationStatus: 'pending',
      internalPrimaryContact: { email: `${clinicName}@example.com` },
    })
    const deleteReq = await createLocalReq({ user: support, req: { payloadAPI: 'REST' } }, payload)
    await expect(
      payload.update({
        collection: 'clinics',
        id: clinicId,
        data: { deletedAt: new Date().toISOString() },
        overrideAccess: false,
        req: deleteReq,
      }),
    ).rejects.toMatchObject({ status: 409 })
    await expect(
      payload.delete({ collection: 'clinics', id: clinicId, overrideAccess: false, req: deleteReq }),
    ).rejects.toMatchObject({ status: 409 })
    const approval = await call('approveClinicOnboarding', { applicationId, applicationRevision })
    expect(approval.result?.structuredContent).toMatchObject({
      applicationId,
      clinicId,
      decisionStatus: 'approved',
      participationStatus: 'approved',
      publicStatus: 'approved',
    })
    for (const participationStatus of ['disabled', 'approved'] as const) {
      expect(
        await payload.update({
          collection: 'clinics',
          id: clinicId,
          data: { participationStatus },
          overrideAccess: false,
          req: await createLocalReq({ user: support, req: { payloadAPI: 'REST' } }, payload),
        }),
      ).toMatchObject({ participationStatus, status: 'approved' })
      expect(
        (await payload.find({ collection: 'clinics', where: { id: { equals: clinicId } }, overrideAccess: false }))
          .docs,
      ).toMatchObject([{ id: clinicId, status: 'approved' }])
    }
  })

  it('lets an administrator manage their bound key and denies a stale administrator after role removal', async () => {
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      user: admin,
      overrideAccess: false,
      data: { user: support.id, label: `${prefix}-managed`, enableAPIKey: true, apiKey: randomUUID() },
    })
    keyIds.push(key.id)
    expect(key.user).toMatchObject({ id: admin.id })
    expect(
      (
        await payload.findByID({
          collection: 'payload-mcp-api-keys',
          id: key.id,
          user: admin,
          overrideAccess: false,
        })
      ).id,
    ).toBe(key.id)
    const updated = await payload.update({
      collection: 'payload-mcp-api-keys',
      id: key.id,
      data: { user: support.id, label: `${prefix}-updated` },
      user: admin,
      overrideAccess: false,
    })
    expect(updated).toMatchObject({ label: `${prefix}-updated`, user: { id: admin.id } })
    await payload.update({
      collection: 'platformStaff',
      id: admin.id,
      data: { role: 'content-manager' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })

    for (const user of [admin, support]) {
      await expect(
        payload.find({ collection: 'payload-mcp-api-keys', user, overrideAccess: false }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.create({
          collection: 'payload-mcp-api-keys',
          user,
          overrideAccess: false,
          data: { user: user.id, label: 'Blocked' },
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.update({
          collection: 'payload-mcp-api-keys',
          id: key.id,
          user,
          overrideAccess: false,
          data: { user: user.id, label: 'Blocked' },
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.delete({ collection: 'payload-mcp-api-keys', id: key.id, user, overrideAccess: false }),
      ).rejects.toMatchObject({ status: 403 })
    }
  })

  it('uses an existing support-owned key through the real MCP endpoint while management stays forbidden', async () => {
    const apiKey = randomUUID()
    const key = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: {
        user: support.id,
        label: `${prefix}-existing`,
        enableAPIKey: true,
        apiKey,
        postEditorial: { read: true },
      },
    })
    keyIds.push(key.id)
    await expect(
      payload.findByID({
        collection: 'payload-mcp-api-keys',
        id: key.id,
        user: support,
        overrideAccess: false,
      }),
    ).rejects.toMatchObject({ status: 403 })

    const endpoint = payload.config.endpoints.find((entry) => entry.path === '/mcp' && entry.method === 'post')
    if (!endpoint) throw new Error('Expected the MCP POST endpoint')
    const request = new Request('http://localhost:3000/api/mcp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'readPosts', arguments: { action: 'search', locale: 'de', limit: 1 } },
      }),
    })
    const req = await createLocalReq(
      {
        req: {
          method: request.method,
          url: request.url,
          headers: request.headers,
          body: request.body,
        },
      },
      payload,
    )
    const response = await endpoint.handler(req)
    expect(response.status).toBe(200)
    const text = await response.text()
    const result = JSON.parse(
      text.startsWith('data:') || text.includes('\ndata:')
        ? text
            .split('\n')
            .find((line) => line.startsWith('data:'))!
            .slice(5)
            .trim()
        : text,
    )
    expect(result.error).toBeUndefined()
    expect(result.result.structuredContent).toMatchObject({ locale: 'de', items: expect.any(Array) })
    expect(req.user).toMatchObject({ id: support.id, collection: 'platformStaff', role: 'support' })
  })
})
