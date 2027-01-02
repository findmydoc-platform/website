import { randomUUID } from 'node:crypto'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { createClinicPair } from '../fixtures/clinicPair'
import { createPublicClinicFixture } from '../fixtures/createPublicClinicFixture'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP doctor profiles', () => {
  let payload: Payload
  let clinicId: number
  let publicDoctorId: number
  let offerId: number
  let treatmentId: number
  let otherClinicId: number
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const clinicIds: number[] = []
  const workflowToken = randomUUID()
  const editToken = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-doctors',
      createdStaffIds: staffIds,
    })
    for (const [token, doctorProfiles] of [
      [workflowToken, { read: true, create: true, edit: true, visibility: true }],
      [editToken, { edit: true }],
    ] as const) {
      const data = { user: staff.id, enableAPIKey: true, apiKey: token, doctorProfiles }
      const key = await payload.create({ collection: 'payload-mcp-api-keys', overrideAccess: true, data })
      keyIds.push(key.id)
    }
    await ensureBaseline(payload)
    const {
      docs: [city],
    } = await payload.find({ collection: 'cities', depth: 0, limit: 1 })
    if (!city) throw new Error('Expected a baseline city')
    const {
      clinic,
      doctor,
      offer,
      treatmentId: publicTreatmentId,
    } = await createPublicClinicFixture(payload, city.id, { slugPrefix: randomUUID() })
    publicDoctorId = doctor.id
    offerId = offer.id
    treatmentId = publicTreatmentId
    clinicId = clinic.id
    clinicIds.push(clinicId)
    const otherClinic = await payload.create({
      collection: 'clinics',
      data: { name: 'Second MCP doctor clinic', slug: randomUUID() },
    })
    otherClinicId = otherClinic.id
    clinicIds.push(otherClinicId)
  }, 60_000)

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'clinics', ids: clinicIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
  })

  function call(name: string, args: Record<string, unknown>, token = workflowToken) {
    return sendMcpRequest(payload, token, { method: 'tools/call', params: { name, arguments: args } })
  }

  async function createInactiveDoctor(firstName = 'Ada', linkedOfferId = offerId) {
    const { result } = await call('manageDoctorProfile', {
      action: 'createInactive',
      clinicId,
      firstName,
      lastName: 'Example',
      gender: 'female',
      qualifications: ['Example qualification'],
      languages: ['german'],
    })
    const doctorId = result?.structuredContent?.doctorId
    expect(result).toMatchObject({
      structuredContent: { clinicId, doctorId: expect.any(Number), fullName: `${firstName} Example`, active: false },
    })
    if (typeof doctorId !== 'number') throw new Error('Expected the inactive doctor ID')
    await createClinicPair(payload, { clinicId, doctorId, offerId: linkedOfferId })
    return doctorId
  }

  it('creates an inactive doctor and finds the doctor only within the selected clinic', async () => {
    const doctorId = await createInactiveDoctor()
    const { result } = await call('readClinicDoctors', { action: 'list', clinicId })
    expect(result).toMatchObject({
      structuredContent: {
        clinicId,
        doctors: expect.arrayContaining([
          expect.objectContaining({ doctorId, clinicId, fullName: 'Ada Example', active: false }),
          expect.objectContaining({ doctorId: publicDoctorId, clinicId, active: true }),
        ]),
      },
    })
    expect(result?.structuredContent?.doctors).toHaveLength(2)
    expect(await call('readClinicDoctors', { action: 'list', clinicId: otherClinicId })).toMatchObject({
      result: { structuredContent: { clinicId: otherClinicId, doctors: [] } },
    })
    const publicDoctors = await payload.find({
      collection: 'doctors',
      where: { id: { equals: doctorId } },
      overrideAccess: false,
      depth: 0,
    })
    expect(publicDoctors.docs).toEqual([])
  })

  async function readDoctor(doctorId: number, locale: 'de' | 'en') {
    const { result } = await call('readClinicDoctors', { action: 'read', clinicId, doctorId, locale })
    expect(result).toMatchObject({
      structuredContent: { clinicId, doctorId, locale, revision: expect.stringMatching(/^[0-9a-f]{64}$/) },
    })
    return result?.structuredContent as { revision: string }
  }

  it('prepares inactive profiles directly and requires current localized state for changes to a visible profile', async () => {
    const doctorId = await createInactiveDoctor('Bea')
    const target = { clinicId, doctorId, locale: 'de' }
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'updateProfile',
        biography: 'Deutsche Biografie',
      }),
    ).toMatchObject({ result: { structuredContent: { clinicId, doctorId, active: false, locale: 'de' } } })
    const german = await readDoctor(doctorId, 'de')
    const english = await readDoctor(doctorId, 'en')
    expect(german).toMatchObject({ biography: 'Deutsche Biografie', isPubliclyVisible: false })
    expect(english).toMatchObject({ biography: null })
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'setVisibility',
        active: true,
        expectedRevision: german.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { clinicId, doctorId, active: true, isPubliclyVisible: true } } })
    const visible = await readDoctor(doctorId, 'de')
    expect(visible).toMatchObject({ biography: 'Deutsche Biografie', active: true, isPubliclyVisible: true })
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'updateProfile',
        biography: 'Prepared too early',
      }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'updateProfile',
        biography: 'Prepared with the wrong language',
        expectedRevision: (await readDoctor(doctorId, 'en')).revision,
      }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'conflict' } } })
    expect(
      await call(
        'manageDoctorProfile',
        {
          ...target,
          action: 'updateProfile',
          firstName: 'Beatrice',
          title: 'dr',
          qualifications: ['New qualification'],
          experienceYears: 17,
          biography: 'Aktuelle Biografie',
          expectedRevision: visible.revision,
        },
        editToken,
      ),
    ).toMatchObject({ result: { structuredContent: { clinicId, doctorId, locale: 'de' } } })
    const revised = await readDoctor(doctorId, 'de')
    expect(revised).toMatchObject({
      biography: 'Aktuelle Biografie',
      title: 'dr',
      qualifications: ['New qualification'],
      experienceYears: 17,
      firstName: 'Beatrice',
      lastName: 'Example',
      fullName: 'Dr. Beatrice Example',
    })
    expect(await readDoctor(doctorId, 'en')).toMatchObject({ biography: null })
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'setVisibility',
        active: false,
        expectedRevision: visible.revision,
      }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'conflict' } } })
    expect(await readDoctor(doctorId, 'de')).toEqual(revised)
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'setVisibility',
        active: false,
        expectedRevision: revised.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { clinicId, doctorId, active: false, isPubliclyVisible: false } } })
  })

  it('lets an edit-only key correct languages without granting creation, visibility or record reassignment', async () => {
    const {
      docs: [alternative],
    } = await payload.find({
      collection: 'treatments',
      where: { id: { not_equals: treatmentId } },
      limit: 1,
      depth: 0,
    })
    if (!alternative) throw new Error('Expected a second baseline treatment')
    const offer = await payload.create({
      collection: 'clinictreatments',
      data: { clinic: clinicId, treatment: alternative.id, active: false, price: 180 },
    })
    const doctorId = await createInactiveDoctor('Cora', offer.id)
    const target = { clinicId, doctorId }
    const before = await readDoctor(doctorId, 'en')
    const tools = (await sendMcpRequest(payload, editToken, { method: 'tools/list' })).result?.tools
    expect(tools?.map(({ name }) => name)).toEqual(['manageDoctorProfile'])
    expect(tools?.[0]?.inputSchema?.properties?.action?.enum).toEqual(['updateProfile', 'updateLanguages'])
    expect(
      await call(
        'manageDoctorProfile',
        {
          action: 'createInactive',
          clinicId,
        },
        editToken,
      ),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'forbidden' } } })
    expect(
      await call(
        'manageDoctorProfile',
        {
          ...target,
          action: 'setVisibility',
          active: true,
          locale: 'en',
          expectedRevision: before.revision,
        },
        editToken,
      ),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'forbidden' } } })

    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'setVisibility',
        locale: 'en',
        active: true,
        expectedRevision: before.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { active: true, isPubliclyVisible: false } } })
    expect(await readDoctor(doctorId, 'en')).toMatchObject({ active: true, isPubliclyVisible: false })
    await payload.update({ collection: 'clinictreatments', id: offer.id, data: { active: true } })
    const active = await readDoctor(doctorId, 'en')
    expect(active).toMatchObject({ active: true, isPubliclyVisible: true })
    const correction = { ...target, action: 'updateLanguages', languages: ['german', 'english'] }
    for (const extra of [
      { clinicId: otherClinicId },
      { clinic: otherClinicId },
      { active: false },
      { deletedAt: new Date().toISOString() },
      { languages: ['unsupported-language'] },
    ]) {
      expect(await call('manageDoctorProfile', { ...correction, ...extra }, editToken)).toMatchObject({
        result: { isError: true, structuredContent: { code: 'invalid_input' } },
      })
    }
    expect(
      await call('readClinicDoctors', {
        action: 'read',
        clinicId: otherClinicId,
        doctorId,
        locale: 'en',
      }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    expect(await readDoctor(doctorId, 'en')).toEqual(active)
    expect(await call('manageDoctorProfile', correction, editToken)).toMatchObject({
      result: { structuredContent: { clinicId, doctorId, active: true, languages: ['german', 'english'] } },
    })
    expect(await readDoctor(doctorId, 'en')).toMatchObject({ active: true, languages: ['german', 'english'] })
  })

  it('reports a conflict when two writes use the same visible profile revision', async () => {
    const doctorId = await createInactiveDoctor('Dora')
    const target = { clinicId, doctorId, locale: 'en' }
    const inactive = await readDoctor(doctorId, 'en')
    expect(
      await call('manageDoctorProfile', {
        ...target,
        action: 'setVisibility',
        active: true,
        expectedRevision: inactive.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { active: true } } })
    const visible = await readDoctor(doctorId, 'en')
    const edits = [
      { firstName: 'Dorothy', biography: 'First update' },
      { firstName: 'Dorothea', biography: 'Second update' },
    ]
    const outcomes = await Promise.all(
      edits.map((edit) =>
        call('manageDoctorProfile', {
          ...target,
          ...edit,
          action: 'updateProfile',
          expectedRevision: visible.revision,
        }),
      ),
    )
    expect(outcomes.filter(({ result }) => result?.isError)).toEqual([
      expect.objectContaining({
        result: expect.objectContaining({
          structuredContent: expect.objectContaining({ code: 'conflict' }),
        }),
      }),
    ])
    const winner = outcomes.findIndex(({ result }) => result?.isError !== true)
    expect(winner).toBeGreaterThanOrEqual(0)
    expect(await readDoctor(doctorId, 'en')).toMatchObject({ ...edits[winner], active: true })
  })
})
