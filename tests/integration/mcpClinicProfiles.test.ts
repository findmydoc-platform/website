import { randomUUID } from 'node:crypto'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { revalidateTag } from 'next/cache'

import config from '@payload-config'
import { createActiveClinicPair } from '../fixtures/clinicPair'
import { prepareClinicGalleryAndHours } from '../fixtures/createPublicClinicFixture'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { buildRichText } from '../fixtures/richText'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP clinic profile care', () => {
  let payload: Payload
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const clinicIds: number[] = []
  const accreditationIds: number[] = []
  const treatmentIds: number[] = []
  const specialtyIds: number[] = []
  const cityIds: number[] = []
  const countryIds: number[] = []
  const token = randomUUID()
  const editToken = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, { emailPrefix: 'mcp-profile', createdStaffIds: staffIds })
    const data = {
      user: staff.id,
      enableAPIKey: true,
      apiKey: token,
      clinicProfiles: { read: true, edit: true, accreditation: true },
      referenceData: { countries: true, cities: true, accreditations: true },
    }
    const key = await payload.create({ collection: 'payload-mcp-api-keys', overrideAccess: true, data })
    keyIds.push(key.id)
    const editKey = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: { user: staff.id, enableAPIKey: true, apiKey: editToken, clinicProfiles: { edit: true } },
    })
    keyIds.push(editKey.id)
  })

  afterAll(async () => {
    if (!payload) return
    await cleanupTrackedDocs(payload, [
      { collection: 'clinics', ids: clinicIds },
      { collection: 'accreditation', ids: accreditationIds },
      { collection: 'treatments', ids: treatmentIds },
      { collection: 'medical-specialties', ids: specialtyIds },
      { collection: 'cities', ids: cityIds },
      { collection: 'countries', ids: countryIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
  })

  function call(name: string, args: Record<string, unknown>, key = token) {
    return sendMcpRequest(payload, key, { method: 'tools/call', params: { name, arguments: args } })
  }

  async function createClinic(german = buildRichText('Beschreibung im deutschen Profil')) {
    const name = 'Clinic ' + randomUUID()
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        localizedDescription: german,
        internalPrimaryContact: { firstName: 'Private contact' },
      },
      locale: 'de',
      overrideAccess: true,
    })
    clinicIds.push(clinic.id)
    return clinic
  }

  it('finds the selected clinic by name and reads only the explicitly selected description', async () => {
    const german = buildRichText('Beschreibung im deutschen Profil')
    const clinic = await createClinic(german)
    const { name } = clinic
    const discovery = await sendMcpRequest(payload, token, { method: 'tools/list' })
    expect(discovery.result?.tools?.find(({ name }) => name === 'readClinicProfiles')?.inputSchema).toMatchObject({
      properties: { action: { enum: ['search', 'read'] } },
    })
    expect(await call('readClinicProfiles', { action: 'search', query: name, limit: 1 })).toMatchObject({
      result: { structuredContent: { clinics: [{ clinicId: clinic.id, name }], nextPage: null } },
    })
    const read = (locale: 'de' | 'en') => call('readClinicProfiles', { action: 'read', clinicId: clinic.id, locale })
    expect(await read('de')).toMatchObject({
      result: { structuredContent: { clinicId: clinic.id, locale: 'de', description: german } },
    })
    const english = await read('en')
    expect(english).toMatchObject({
      result: { structuredContent: { clinicId: clinic.id, locale: 'en', description: null } },
    })
    expect(english.result?.structuredContent).not.toHaveProperty('internalPrimaryContact')
    expect(english.result?.structuredContent).not.toHaveProperty('status')
  })
  it('sets only the requested description language, keeps omitted fields and enforces native field access', async () => {
    const german = buildRichText('Eine vorhandene deutsche Beschreibung')
    const english = buildRichText('New English description')
    const clinic = await createClinic(german)
    const clinicId = clinic.id
    const action = { action: 'update', clinicId }

    for (const profile of [
      { description: english },
      { status: 'approved' },
      { internalPrimaryContact: { firstName: 'Changed' } },
    ]) {
      expect(await call('updateClinicProfile', { ...action, profile })).toMatchObject({
        result: { isError: true, structuredContent: { code: 'invalid_input' } },
      })
    }

    expect(
      await call('updateClinicProfile', {
        ...action,
        locale: 'en',
        profile: {
          description: english,
          supportedLanguages: ['english', 'german'],
          contact: { phoneNumber: '+49 30 555 0100' },
        },
      }),
    ).toMatchObject({ result: { structuredContent: { clinicId, locale: 'en' } } })
    expect(
      await call('updateClinicProfile', {
        ...action,
        profile: { contact: { website: 'https://example.com' } },
      }),
    ).toMatchObject({ result: { structuredContent: { clinicId } } })

    const read = (locale: 'de' | 'en') => call('readClinicProfiles', { action: 'read', clinicId, locale })
    expect(await read('en')).toMatchObject({
      result: {
        structuredContent: {
          description: english,
          supportedLanguages: ['english', 'german'],
          contact: { phoneNumber: '+49 30 555 0100', website: 'https://example.com' },
        },
      },
    })
    expect(await read('de')).toMatchObject({ result: { structuredContent: { description: german } } })

    const editor = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-profile-editor',
      createdStaffIds: staffIds,
    })
    await payload.update({
      collection: 'platformStaff',
      id: editor.id,
      data: { role: 'content-manager' },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })
    const editorToken = randomUUID()
    const editorKey = await payload.create({
      collection: 'payload-mcp-api-keys',
      overrideAccess: true,
      data: { user: editor.id, enableAPIKey: true, apiKey: editorToken, clinicProfiles: { edit: true } },
    })
    keyIds.push(editorKey.id)
    expect(
      await call(
        'updateClinicProfile',
        {
          ...action,
          locale: 'en',
          profile: {
            description: buildRichText('Denied change'),
            contact: { phoneNumber: '+49 30 555 0101' },
          },
        },
        editorToken,
      ),
    ).toMatchObject({ result: { isError: true, structuredContent: { code: 'forbidden' } } })
    expect(await read('en')).toMatchObject({
      result: {
        structuredContent: {
          description: english,
          contact: { phoneNumber: '+49 30 555 0100' },
        },
      },
    })
  })

  async function createAccreditation(name: string, abbreviation: string) {
    const accreditation = await payload.create({
      collection: 'accreditation',
      data: { name, abbreviation, country: 'DE', description: buildRichText('Synthetic qualification') },
      overrideAccess: true,
    })
    accreditationIds.push(accreditation.id)
    return accreditation
  }

  it('requires the assignment grant and rejects a stale change without deleting the accreditation', async () => {
    const { id: clinicId } = await createClinic()
    const first = await createAccreditation('MCP clinic accreditation', 'MCP-QA')
    const second = await createAccreditation('MCP second accreditation', 'MCP-QB')
    const read = () => call('readClinicProfiles', { action: 'read', clinicId, locale: 'de', limit: 1 })
    const initial = await read()
    expect(initial).toMatchObject({
      result: { structuredContent: { accreditations: [], revision: expect.any(String), isPubliclyVisible: false } },
    })
    const change = {
      action: 'assignAccreditation',
      clinicId,
      accreditationId: first.id,
      expectedRevision: initial.result?.structuredContent?.revision,
    }
    const limitedTools = await sendMcpRequest(payload, editToken, { method: 'tools/list' })
    const write = limitedTools.result?.tools?.find(({ name }) => name === 'updateClinicProfile')
    expect(write?.inputSchema.properties?.action?.enum).toEqual(['update'])
    expect(await call('updateClinicProfile', change, editToken)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'forbidden' } },
    })
    expect(await read()).toEqual(initial)
    expect(await call('updateClinicProfile', change)).toMatchObject({
      result: {
        structuredContent: { assigned: true, changed: true, accreditation: { id: first.id, label: first.name } },
      },
    })

    const firstAssigned = (await read()).result?.structuredContent
    expect(firstAssigned).toMatchObject({ accreditations: [{ id: first.id, label: first.name }] })
    const remove = { ...change, action: 'removeAccreditation' }
    expect(await call('updateClinicProfile', remove)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'conflict' } },
    })

    expect(
      await call('updateClinicProfile', {
        ...change,
        accreditationId: second.id,
        expectedRevision: firstAssigned?.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { assigned: true } } })
    const both = (await read()).result?.structuredContent
    expect(both).toMatchObject({
      accreditations: [{ id: first.id, label: first.name }],
      nextAccreditationPage: 2,
    })
    expect(
      await call('readClinicProfiles', { action: 'read', clinicId, locale: 'de', limit: 1, page: 2 }),
    ).toMatchObject({
      result: {
        structuredContent: { accreditations: [{ id: second.id, label: second.name }], nextAccreditationPage: null },
      },
    })
    const results = await Promise.all(
      [first.id, second.id].map((accreditationId) =>
        call('updateClinicProfile', { ...remove, accreditationId, expectedRevision: both?.revision }),
      ),
    )
    expect(results.filter(({ result }) => result?.isError)).toMatchObject([
      { result: { structuredContent: { code: 'conflict' } } },
    ])
    const winner = results.find(({ result }) => result?.structuredContent?.changed === true)?.result?.structuredContent
    expect(winner).toMatchObject({ assigned: false, accreditation: { id: expect.any(Number) } })
    const [remaining] = [first, second].filter(
      ({ id }) => id !== (winner?.accreditation as { id?: number } | undefined)?.id,
    )
    expect(await read()).toMatchObject({
      result: {
        structuredContent: {
          accreditations: [{ id: remaining?.id, label: remaining?.name }],
          nextAccreditationPage: null,
        },
      },
    })
    await expect(
      payload.findByID({ collection: 'accreditation', id: first.id, overrideAccess: false }),
    ).resolves.toMatchObject({
      id: first.id,
      name: first.name,
    })
  })

  async function createCountry(name: string, isoCode: string) {
    const country = await payload.create({
      collection: 'countries',
      data: { name, isoCode, language: 'n/a', currency: 'EUR' },
      overrideAccess: true,
    })
    countryIds.push(country.id)
    return country
  }

  it('finds available location and accreditation references and applies only a consistent address', async () => {
    const { id: clinicId } = await createClinic()
    const germany = await createCountry('Germany', 'DE')
    const italy = await createCountry('Italy', 'IT')
    const berlin = await payload.create({
      collection: 'cities',
      data: { name: 'Berlin', displayName: 'Berlin am Teststandort', country: germany.id, coordinates: [13.4, 52.52] },
      locale: 'de',
      overrideAccess: true,
    })
    cityIds.push(berlin.id)
    const accreditation = await createAccreditation('MCP test quality mark', 'MCP-QZ')

    expect(await call('searchReferenceData', { action: 'countries', id: germany.id, query: 'DE' })).toMatchObject({
      result: { structuredContent: { items: [{ id: germany.id, label: 'Germany', isoCode: 'DE' }] } },
    })
    expect(
      await call('searchReferenceData', {
        action: 'cities',
        query: 'Teststandort',
        countryId: germany.id,
        locale: 'de',
      }),
    ).toMatchObject({
      result: {
        structuredContent: { items: [{ id: berlin.id, label: 'Berlin am Teststandort', countryId: germany.id }] },
      },
    })
    expect(await call('searchReferenceData', { action: 'accreditations', query: 'MCP-QZ' })).toMatchObject({
      result: {
        structuredContent: { items: [{ id: accreditation.id, label: accreditation.name, abbreviation: 'MCP-QZ' }] },
      },
    })
    expect(await call('searchReferenceData', { action: 'cities', query: 'Berlin', countryId: italy.id })).toMatchObject(
      {
        result: { structuredContent: { items: [] } },
      },
    )

    const updateAddress = (countryId: number) =>
      call('updateClinicProfile', {
        action: 'update',
        clinicId,
        profile: { address: { country: countryId, city: berlin.id, street: 'MCP test street' } },
      })
    expect(await updateAddress(italy.id)).toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    expect(await updateAddress(germany.id)).toMatchObject({ result: { structuredContent: { clinicId } } })
    const specialty = await payload.create({
      collection: 'medical-specialties',
      data: { name: 'Profile specialty', iconKey: 'fallback' },
    })
    specialtyIds.push(specialty.id)
    const treatment = await payload.create({
      collection: 'treatments',
      data: { name: 'Profile treatment', description: buildRichText('Clinic service'), medicalSpecialty: specialty.id },
    })
    treatmentIds.push(treatment.id)
    await createActiveClinicPair(payload, clinicId, treatment.id)
    await prepareClinicGalleryAndHours(payload, clinicId)
    const openingHours = {
      monday: { isClosed: false, opensAt: '09:00', closesAt: '18:00' },
      tuesday: { isClosed: true },
      wednesday: { isClosed: true },
      thursday: { isClosed: true },
      friday: { isClosed: true },
      saturday: { isClosed: true },
      sunday: { isClosed: true },
    }
    expect(await call('updateClinicProfile', { action: 'update', clinicId, profile: { openingHours } })).toMatchObject({
      result: { structuredContent: { clinicId } },
    })
    expect(await call('readClinicProfiles', { action: 'read', clinicId, locale: 'de' })).toMatchObject({
      result: {
        structuredContent: {
          address: { country: germany.id, city: berlin.id, street: 'MCP test street' },
          openingHours,
        },
      },
    })

    await payload.update({
      collection: 'clinics',
      id: clinicId,
      overrideAccess: true,
      data: {
        status: 'approved',
        address: { houseNumber: '10', zipCode: '10119' },
        internalPrimaryContact: {
          firstName: 'First',
          lastName: 'Contact',
          email: 'primary@example.com',
          role: 'Clinic Management',
        },
        supportedLanguages: ['german'],
      },
    })
    const published = await call('readClinicProfiles', { action: 'read', clinicId, locale: 'de' })
    expect(published).toMatchObject({ result: { structuredContent: { isPubliclyVisible: true, accreditations: [] } } })
    vi.mocked(revalidateTag).mockClear()
    expect(
      await call('updateClinicProfile', {
        action: 'assignAccreditation',
        clinicId,
        accreditationId: accreditation.id,
        expectedRevision: published.result?.structuredContent?.revision,
      }),
    ).toMatchObject({ result: { structuredContent: { assigned: true, isPubliclyVisible: true } } })
    expect(vi.mocked(revalidateTag).mock.calls.map(([tag]) => tag)).toEqual(
      expect.arrayContaining([
        `entity:clinics:${clinicId}`,
        `surface:clinic-detail:${clinicId}`,
        'surface:listing-comparison',
      ]),
    )
  })
})
