import { randomUUID } from 'node:crypto'
import messages from '@findmydoc-platform/ui-copy/en.json'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { getClinicDetailServerData } from '@/utilities/clinicDetail/serverData'
import config from '@payload-config'
import type { PayloadMcpApiKey } from '@/payload-types'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { buildRichText } from '../fixtures/richText'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP clinic treatment offerings', () => {
  let payload: Payload
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const clinicIds: number[] = []
  const treatmentIds: number[] = []
  const offeringIds: number[] = []
  const priceToken = randomUUID()
  const activationToken = randomUUID()
  const readToken = randomUUID()
  const noGrantsToken = randomUUID()
  const workflowToken = randomUUID()
  let activationKeyId: number

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-offerings',
      createdStaffIds: staffIds,
    })
    const keyGrants: Array<[string, PayloadMcpApiKey['clinicTreatmentOfferings']]> = [
      [priceToken, { updatePrice: true }],
      [activationToken, { updatePrice: true, activate: true }],
      [readToken, { read: true }],
      [noGrantsToken, {}],
      [workflowToken, { read: true, create: true, updatePrice: true, activate: true, deactivate: true }],
    ]
    for (const [token, clinicTreatmentOfferings] of keyGrants) {
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        overrideAccess: true,
        data: {
          user: staff.id,
          enableAPIKey: true,
          apiKey: token,
          clinicTreatmentOfferings,
          ...(token === workflowToken ? { referenceData: { treatments: true } } : {}),
        },
      })
      keyIds.push(key.id)
      if (token === activationToken) activationKeyId = key.id
    }
  }, 60_000)

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'clinictreatments', ids: offeringIds },
      { collection: 'clinics', ids: clinicIds },
      { collection: 'treatments', ids: treatmentIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
  })

  async function manageTool(token: string) {
    const reply = await sendMcpRequest(payload, token, { method: 'tools/list' })
    expect(reply.error).toBeUndefined()
    return reply.result?.tools?.find(({ name }) => name === 'manageClinicTreatment')?.inputSchema
  }

  it('advertises only the actions and fields that the current key permits', async () => {
    expect(await manageTool(priceToken)).toMatchObject({
      required: ['action'],
      oneOf: [
        {
          properties: { action: { const: 'updatePrice' }, priceEUR: {} },
          required: expect.arrayContaining(['clinicId', 'offeringId', 'expectedRevision', 'priceEUR']),
        },
      ],
    })
    const activation = await manageTool(activationToken)
    expect(activation?.oneOf?.map((variant) => variant.properties?.action?.const)).toEqual(
      expect.arrayContaining(['updatePrice', 'activate', 'updatePriceAndActivate']),
    )
    expect(activation?.oneOf).toHaveLength(3)
    expect(
      activation?.oneOf?.find((variant) => variant.properties?.action?.const === 'activate')?.properties,
    ).not.toHaveProperty('priceEUR')
    expect(await manageTool(readToken)).toBeUndefined()
    expect(await sendMcpRequest(payload, noGrantsToken, { method: 'tools/list' })).toMatchObject({
      result: { tools: [] },
    })
    expect(await manageTool(priceToken)).toMatchObject({ properties: { action: { enum: ['updatePrice'] } } })
  })

  function call(token: string, name: string, args: Record<string, unknown>) {
    return sendMcpRequest(payload, token, { method: 'tools/call', params: { name, arguments: args } })
  }

  async function createReferenceFixture() {
    await ensureBaseline(payload)
    const {
      docs: [specialty],
    } = await payload.find({
      collection: 'medical-specialties',
      depth: 0,
      limit: 1,
      overrideAccess: true,
    })
    if (!specialty) throw new Error('Expected a baseline medical specialty')

    const {
      docs: [city],
    } = await payload.find({ collection: 'cities', depth: 0, limit: 1 })
    if (!city) throw new Error('Expected a baseline city')
    const name = 'MCP offering ' + randomUUID()
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        status: 'approved',
        address: { country: city.country, city: city.id, street: 'Main St', houseNumber: '1', zipCode: '12345' },
        internalPrimaryContact: {
          firstName: 'Test',
          lastName: 'Contact',
          email: 'mcp-fixture@example.test',
          role: 'Clinic Management',
        },
        supportedLanguages: ['english'],
      },
      overrideAccess: true,
    })
    clinicIds.push(clinic.id)
    const treatment = await payload.create({
      collection: 'treatments',
      data: { description: buildRichText('Synthetic treatment'), name, medicalSpecialty: specialty.id },
      overrideAccess: true,
    })
    treatmentIds.push(treatment.id)
    return { clinic, treatment, name }
  }

  async function createInactiveOffering(clinicId: number, treatmentId: number) {
    const { result } = await call(workflowToken, 'manageClinicTreatment', {
      action: 'createInactive',
      clinicId,
      treatmentId,
      priceEUR: 100,
    })
    const offeringId = result?.structuredContent?.offeringId
    if (typeof offeringId === 'number') offeringIds.push(offeringId)
    expect(result).toMatchObject({
      structuredContent: { clinicId, offeringId: expect.any(Number), treatmentId, active: false, priceEUR: 100 },
    })
    if (typeof offeringId !== 'number') throw new Error('Expected an inactive offering ID')
    return offeringId
  }

  async function readOffering(clinicId: number, offeringId: number) {
    const response = await call(workflowToken, 'readClinicTreatments', { clinicId, offeringId })
    const offerings = response.result?.structuredContent?.offerings
    if (!Array.isArray(offerings) || offerings.length !== 1) throw new Error('Expected one clinic treatment offering')
    return offerings[0] as { revision: string; active: boolean; priceEUR: number }
  }

  async function publicOfferings(clinicSlug: string, treatmentId: number) {
    const translate = createClinicProfileTranslator('en', messages.website.clinicProfile)
    const profile = await getClinicDetailServerData(payload, clinicSlug, { draft: false, locale: 'en' }, translate)
    if (!profile) throw new Error('Expected the approved clinic to have a public detail page')
    return profile.treatments.filter(({ id }) => id === String(treatmentId))
  }

  it('finds a Treatment, creates an inactive offering and commits only the confirmed public price', async () => {
    const { clinic, treatment, name } = await createReferenceFixture()
    expect(
      await call(workflowToken, 'searchReferenceData', { action: 'treatments', query: name, limit: 1 }),
    ).toMatchObject({ result: { structuredContent: { items: [{ id: treatment.id, label: name }], nextPage: null } } })
    expect(
      await call(workflowToken, 'searchReferenceData', { action: 'treatments', collection: 'clinics' }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    const offeringId = await createInactiveOffering(clinic.id, treatment.id)
    const initial = await readOffering(clinic.id, offeringId)
    expect(initial).toMatchObject({
      clinicId: clinic.id,
      offeringId,
      treatmentId: treatment.id,
      active: false,
      priceEUR: 100,
      revision: expect.any(String),
    })
    expect(await publicOfferings(clinic.slug, treatment.id)).toEqual([])

    const target = { clinicId: clinic.id, offeringId, expectedRevision: initial.revision }
    const combined = { ...target, action: 'updatePriceAndActivate', priceEUR: 125.5 }
    expect(await call(priceToken, 'manageClinicTreatment', combined)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })
    expect(
      await call(activationToken, 'manageClinicTreatment', { ...combined, offeringId: 2_000_000_000 }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    expect(
      await call(activationToken, 'manageClinicTreatment', { ...combined, treatmentId: treatment.id }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'invalid_input' } } })
    expect(await readOffering(clinic.id, offeringId)).toEqual(initial)
    expect(await publicOfferings(clinic.slug, treatment.id)).toEqual([])

    expect(await call(activationToken, 'manageClinicTreatment', combined)).toMatchObject({
      result: { structuredContent: { clinicId: clinic.id, offeringId, active: true, priceEUR: 125.5 } },
    })
    expect(await publicOfferings(clinic.slug, treatment.id)).toMatchObject([
      { id: String(treatment.id), priceFrom: 125.5 },
    ])
    const average = () =>
      payload.findByID({ collection: 'treatments', id: treatment.id, depth: 0, overrideAccess: false })
    expect(await average()).toMatchObject({ averagePrice: 125.5 })

    expect(await call(workflowToken, 'manageClinicTreatment', { ...target, action: 'deactivate' })).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })
    const active = await readOffering(clinic.id, offeringId)
    expect(active).toMatchObject({ active: true, priceEUR: 125.5 })
    expect(
      await call(priceToken, 'manageClinicTreatment', {
        ...target,
        action: 'updatePrice',
        expectedRevision: active.revision,
        priceEUR: 135.5,
      }),
    ).toMatchObject({ result: { structuredContent: { offeringId, active: true, priceEUR: 135.5 } } })
    expect(await publicOfferings(clinic.slug, treatment.id)).toMatchObject([
      { id: String(treatment.id), priceFrom: 135.5 },
    ])

    const repriced = await readOffering(clinic.id, offeringId)
    expect(
      await call(workflowToken, 'manageClinicTreatment', {
        ...target,
        action: 'deactivate',
        expectedRevision: repriced.revision,
      }),
    ).toMatchObject({
      result: { structuredContent: { clinicId: clinic.id, offeringId, active: false, priceEUR: 135.5 } },
    })
    expect(await publicOfferings(clinic.slug, treatment.id)).toEqual([])
    expect((await average()).averagePrice ?? null).toBeNull()
  })

  it('publishes the final average for concurrent price changes in two clinics sharing a Treatment', async () => {
    const { clinic: first, treatment } = await createReferenceFixture()
    const name = 'Second offering clinic ' + randomUUID()
    const second = await payload.create({
      collection: 'clinics',
      data: {
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        status: 'approved',
        address: first.address,
        internalPrimaryContact: first.internalPrimaryContact,
        supportedLanguages: ['english'],
      },
    })
    clinicIds.push(second.id)
    const firstId = await createInactiveOffering(first.id, treatment.id)
    const secondId = await createInactiveOffering(second.id, treatment.id)
    const firstPreview = await readOffering(first.id, firstId)
    const secondPreview = await readOffering(second.id, secondId)
    const change = (clinicId: number, offeringId: number, expectedRevision: string, priceEUR: number) =>
      call(workflowToken, 'manageClinicTreatment', {
        action: 'updatePriceAndActivate',
        clinicId,
        offeringId,
        expectedRevision,
        priceEUR,
      })

    function signal() {
      let release!: () => void
      const promise = new Promise<void>((resolve) => {
        release = resolve
      })
      return { promise, resolve: release }
    }
    const firstRead = { reached: signal(), finish: signal() }
    const secondRead = { reached: signal(), finish: signal() }
    const remaining = [firstRead, secondRead]
    const read = payload.find.bind(payload)
    const probe = vi.spyOn(payload, 'find').mockImplementation((async (options: Parameters<typeof payload.find>[0]) => {
      const result = await read(options)
      const conditions = options.where?.and
      if (
        options.collection === 'clinictreatments' &&
        options.req?.payloadAPI === 'MCP' &&
        Array.isArray(conditions) &&
        conditions.some(
          ({ treatment: filter }) => filter && !Array.isArray(filter) && filter.equals === treatment.id,
        ) &&
        conditions.some(({ active }) => active && !Array.isArray(active) && active.equals === true)
      ) {
        const gate = remaining.shift()
        gate?.reached.resolve()
        if (gate) await gate.finish.promise
      }
      return result
    }) as typeof payload.find)
    const firstWrite = change(first.id, firstId, firstPreview.revision, 140)
    let secondResult: Awaited<ReturnType<typeof change>>
    try {
      // Both first aggregate reads run before either commit. Let the first command finish before the
      // second resumes its write of the first aggregate result. Any legitimate retry reads afresh.
      await Promise.race([
        firstRead.reached.promise,
        firstWrite.then(() => {
          throw new Error('Expected the first average read')
        }),
      ])
      const secondWrite = change(second.id, secondId, secondPreview.revision, 260)
      await Promise.race([
        secondRead.reached.promise,
        secondWrite.then(() => {
          throw new Error('Expected the second average read')
        }),
      ])
      firstRead.finish.resolve()
      expect(await firstWrite).toMatchObject({
        result: { structuredContent: { offeringId: firstId, active: true, priceEUR: 140 } },
      })
      secondRead.finish.resolve()
      secondResult = await secondWrite
    } finally {
      firstRead.finish.resolve()
      secondRead.finish.resolve()
      probe.mockRestore()
    }

    const average = () =>
      payload.findByID({ collection: 'treatments', id: treatment.id, overrideAccess: false, depth: 0 })
    if (secondResult.result?.isError) {
      expect(secondResult.result.structuredContent?.code).toBeOneOf(['conflict', 'write_indeterminate'])
      const persisted = await readOffering(second.id, secondId)
      expect(persisted).toMatchObject({ active: false, priceEUR: 100 })
      expect(await publicOfferings(second.slug, treatment.id)).toEqual([])
      expect(await average()).toMatchObject({ averagePrice: 140 })
      expect(await change(second.id, secondId, persisted.revision, 260)).toMatchObject({
        result: { structuredContent: { offeringId: secondId, active: true, priceEUR: 260 } },
      })
    } else {
      expect(secondResult).toMatchObject({
        result: { structuredContent: { offeringId: secondId, active: true, priceEUR: 260 } },
      })
    }
    expect(await publicOfferings(first.slug, treatment.id)).toMatchObject([{ priceFrom: 140 }])
    expect(await publicOfferings(second.slug, treatment.id)).toMatchObject([{ priceFrom: 260 }])
    expect(await average()).toMatchObject({ averagePrice: 200 })
  }, 60_000)

  it('allows only one write from the same revision and enforces a grant change made after discovery', async () => {
    const { clinic, treatment } = await createReferenceFixture()
    const offeringId = await createInactiveOffering(clinic.id, treatment.id)
    const initial = await readOffering(clinic.id, offeringId)
    const target = { clinicId: clinic.id, offeringId, expectedRevision: initial.revision }
    const results = await Promise.all(
      [111, 222].map((priceEUR) =>
        call(activationToken, 'manageClinicTreatment', { ...target, action: 'updatePriceAndActivate', priceEUR }),
      ),
    )
    expect(results.filter(({ result }) => result?.isError === true)).toEqual([
      expect.objectContaining({
        result: expect.objectContaining({ structuredContent: expect.objectContaining({ code: 'conflict' }) }),
      }),
    ])
    const winner = results.find(({ result }) => !result?.isError)?.result?.structuredContent
    expect(winner?.priceEUR).toBeOneOf([111, 222])
    expect(await publicOfferings(clinic.slug, treatment.id)).toMatchObject([
      { id: String(treatment.id), priceFrom: winner?.priceEUR },
    ])

    expect((await manageTool(activationToken))?.properties?.action?.enum).toContain('updatePriceAndActivate')
    await payload.update({
      collection: 'payload-mcp-api-keys',
      id: activationKeyId,
      data: { clinicTreatmentOfferings: { activate: false } },
      overrideAccess: true,
    })
    const current = await readOffering(clinic.id, offeringId)
    expect(
      await call(activationToken, 'manageClinicTreatment', {
        ...target,
        action: 'updatePriceAndActivate',
        expectedRevision: current.revision,
        priceEUR: 333,
      }),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'forbidden' } } })
    expect(await readOffering(clinic.id, offeringId)).toEqual(current)
  })
})
