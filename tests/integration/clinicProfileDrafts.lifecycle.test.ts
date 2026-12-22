import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { revalidatePath, revalidateTag } from 'next/cache'
import sharp from 'sharp'

import config from '@payload-config'
import type { Clinic } from '@/payload-types'
import { createActiveClinicPair } from '../fixtures/clinicPair'
import { cleanupClinicFixture } from '../fixtures/cleanupTestEntities'
import { prepareClinicGalleryAndHours } from '../fixtures/createPublicClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'
import {
  ClinicProfileServiceError,
  createClinicProfileDraft,
  discardClinicProfileDraft,
  publishClinicProfileDraft,
  readClinicProfileSnapshot,
  saveClinicProfileDraft,
} from '@/features/clinicDashboard/profile/service'

vi.mock('@payloadcms/storage-s3', () => ({
  s3Storage: () => (incomingConfig: unknown) => incomingConfig,
}))

const openingHours = {
  monday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  tuesday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  wednesday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  thursday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  friday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  saturday: { isClosed: true, opensAt: '', closesAt: '' },
  sunday: { isClosed: true, opensAt: '', closesAt: '' },
} as const

const structuredDescription = {
  root: {
    type: 'root',
    children: [
      {
        type: 'paragraph',
        version: 1,
        children: [
          { type: 'text', text: 'Structured ' },
          {
            type: 'link',
            fields: { url: 'https://example.com' },
            children: [{ type: 'text', text: 'description' }],
          },
        ],
      },
    ],
    direction: 'ltr' as const,
    format: '' as const,
    indent: 0,
    version: 1,
  },
}

describe('clinic profile draft lifecycle', () => {
  let payload: Payload
  let req: PayloadRequest
  let clinic: Clinic
  let doctorId: number
  let cityId: number
  let countryId: number
  const slug = `${testSlug('clinicProfileDrafts.lifecycle.test.ts')}-clinic`

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)

    const countryResult = await payload.find({
      collection: 'countries',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      where: { isoCode: { equals: 'TR' } },
    })
    const country = countryResult.docs[0]
    if (!country) throw new Error('Expected Türkiye baseline country')
    countryId = country.id

    const cityResult = await payload.find({
      collection: 'cities',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      where: { country: { equals: countryId } },
    })
    const city = cityResult.docs[0]
    if (!city) throw new Error('Expected Türkiye baseline city')
    cityId = city.id
  })
  beforeEach(async () => {
    clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: 'Published clinic',
        description: structuredDescription,
        coordinates: [29.1, 41.1],
        address: {
          country: countryId,
          city: cityId,
          street: 'Published street',
          houseNumber: '5',
          zipCode: '00123',
        },
        contact: {
          email: 'profile-draft@example.com',
          phoneNumber: '+905550000000',
        },
        internalPrimaryContact: {
          firstName: 'Profile',
          lastName: 'Owner',
          email: 'profile-owner@example.com',
          role: 'Clinic Management',
        },
        supportedLanguages: ['english'],
        status: 'pending',
        slug,
      },
      depth: 0,
      overrideAccess: true,
    })
    expect(clinic.profileRevision).toBe(0)
    const pair = await createActiveClinicPair(payload, clinic.id)
    doctorId = pair.doctor.id
    await prepareClinicGalleryAndHours(payload, clinic.id)
    clinic = await payload.update({ collection: 'clinics', id: clinic.id, data: { status: 'approved' }, depth: 0 })
    req = await createLocalReq({}, payload)
  })

  afterEach(async () => {
    if (!payload || !clinic) return
    await payload.delete({
      collection: 'clinicProfileDrafts',
      overrideAccess: true,
      where: { clinic: { equals: clinic.id } },
    })
    await cleanupClinicFixture(payload, clinic.id)
  })

  it('invalidates the public clinic page when its doctor portrait changes', async () => {
    const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#778899' } })
      .png()
      .toBuffer()
    const media = await payload.create({
      collection: 'doctorMedia',
      overrideAccess: true,
      data: { doctor: doctorId, clinic: clinic.id, alt: 'Original portrait' },
      file: { name: `${slug}-doctor.png`, data: bytes, size: bytes.length, mimetype: 'image/png' },
    } as Parameters<Payload['create']>[0])
    try {
      await payload.update({
        collection: 'doctors',
        id: doctorId,
        data: { profileImage: media.id },
        overrideAccess: true,
      })
      vi.clearAllMocks()
      await payload.update({
        collection: 'doctorMedia',
        id: media.id,
        data: { alt: 'Updated portrait' },
        overrideAccess: true,
      })
      expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith(`/clinics/${slug}`)
      expect(vi.mocked(revalidateTag)).toHaveBeenCalledWith(`surface:clinic-detail:${clinic.id}`, { expire: 0 })
      await payload.update({ collection: 'doctors', id: doctorId, data: { profileImage: null }, overrideAccess: true })
      vi.clearAllMocks()
      await payload.update({
        collection: 'doctorMedia',
        id: media.id,
        data: { alt: 'Unreferenced portrait' },
        overrideAccess: true,
      })
      expect(revalidatePath).not.toHaveBeenCalled()
      expect(revalidateTag).not.toHaveBeenCalled()
    } finally {
      await payload.update({ collection: 'doctors', id: doctorId, data: { profileImage: null }, overrideAccess: true })
      await payload.delete({ collection: 'doctorMedia', id: media.id, overrideAccess: true, trash: true })
    }
  })

  it('saves, conflicts, discards, and atomically publishes only the owned fields', async () => {
    const initial = await readClinicProfileSnapshot(req, clinic.id)
    const baseRevision = initial.published.revision
    expect(baseRevision).toBe(clinic.profileRevision)
    expect(initial.draft).toBeUndefined()

    vi.clearAllMocks()
    const created = await createClinicProfileDraft(req, clinic.id, {
      expectedPublishedRevision: baseRevision,
    })
    expect(created.draft).toMatchObject({
      address: {
        city: { id: String(cityId) },
        country: { code: 'TR', name: 'Türkiye' },
        houseNumber: '5',
        street: 'Published street',
        zipCode: '00123',
      },
      basePublishedRevision: baseRevision,
      descriptionText: 'Structured description',
      name: 'Published clinic',
      openingHours,
      revision: 1,
      supportedLanguages: ['english'],
    })
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(revalidateTag).not.toHaveBeenCalled()

    const storedFirstDraft = await payload.find({
      collection: 'clinicProfileDrafts',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      where: { clinic: { equals: clinic.id } },
    })
    expect(storedFirstDraft.docs[0]?.description).toEqual(clinic.description)
    expect(storedFirstDraft.docs[0]).not.toHaveProperty('coordinates')

    for (const role of ['admin', 'support', 'content-manager'] as const) {
      const user = { id: 100000001, collection: 'platformStaff', role } as NonNullable<
        Parameters<typeof createLocalReq>[0]['user']
      >
      await expect(
        payload.find({
          collection: 'clinicProfileDrafts',
          user,
          overrideAccess: false,
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.create({
          collection: 'clinicProfileDrafts',
          user,
          overrideAccess: false,
          data: {
            clinic: clinic.id,
            revision: 1,
            basePublishedRevision: baseRevision,
            address: { country: countryId },
          },
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.update({
          collection: 'clinicProfileDrafts',
          id: storedFirstDraft.docs[0]!.id,
          data: { revision: 999 },
          user,
          overrideAccess: false,
        }),
      ).rejects.toMatchObject({ status: 403 })
      await expect(
        payload.delete({
          collection: 'clinicProfileDrafts',
          id: storedFirstDraft.docs[0]!.id,
          user,
          overrideAccess: false,
        }),
      ).rejects.toMatchObject({ status: 403 })
    }

    await expect(
      createClinicProfileDraft(req, clinic.id, {
        expectedPublishedRevision: baseRevision,
      }),
    ).rejects.toMatchObject({ kind: 'conflict' } satisfies Partial<ClinicProfileServiceError>)

    await expect(
      payload.create({
        collection: 'clinicProfileDrafts',
        data: {
          clinic: clinic.id,
          basePublishedRevision: baseRevision,
          revision: 1,
          address: { country: countryId },
        },
        overrideAccess: true,
      }),
    ).rejects.toThrow()

    vi.clearAllMocks()
    const afterIncompleteSave = await saveClinicProfileDraft(req, clinic.id, {
      draft: {
        address: { houseNumber: '', street: '', zipCode: '' },
        descriptionText: '',
        name: '',
        supportedLanguages: [],
      },
      expectedDraftRevision: 1,
      expectedPublishedRevision: baseRevision,
    })
    expect(afterIncompleteSave.draft?.revision).toBe(2)

    await expect(
      saveClinicProfileDraft(req, clinic.id, {
        draft: {
          address: { houseNumber: '', street: '', zipCode: '' },
          descriptionText: '',
          name: '',
          supportedLanguages: [],
        },
        expectedDraftRevision: 1,
        expectedPublishedRevision: baseRevision,
      }),
    ).rejects.toMatchObject({ kind: 'conflict' } satisfies Partial<ClinicProfileServiceError>)

    const discarded = await discardClinicProfileDraft(req, clinic.id, {
      expectedDraftRevision: 2,
    })
    expect(discarded.draft).toBeUndefined()
    expect(discarded.published.revision).toBe(baseRevision)
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(revalidateTag).not.toHaveBeenCalled()

    const unchangedPublished = await payload.findByID({
      collection: 'clinics',
      id: clinic.id,
      depth: 0,
      overrideAccess: true,
    })
    expect(unchangedPublished).toMatchObject({
      name: 'Published clinic',
      profileRevision: baseRevision,
    })
    expect(unchangedPublished.coordinates).toEqual([29.1, 41.1])

    await expect(
      saveClinicProfileDraft(req, clinic.id, {
        draft: {
          address: { houseNumber: '', street: '', zipCode: '' },
          descriptionText: '',
          name: '',
          supportedLanguages: [],
        },
        expectedDraftRevision: 2,
        expectedPublishedRevision: baseRevision,
      }),
    ).rejects.toMatchObject({ kind: 'not-found' } satisfies Partial<ClinicProfileServiceError>)

    const changedPublished = await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { name: 'Concurrent published name' },
      depth: 0,
      overrideAccess: true,
    })
    expect(changedPublished.profileRevision).toBe(baseRevision + 1)

    await expect(
      createClinicProfileDraft(req, clinic.id, {
        expectedPublishedRevision: baseRevision,
      }),
    ).rejects.toMatchObject({ kind: 'conflict' } satisfies Partial<ClinicProfileServiceError>)

    const recreated = await createClinicProfileDraft(req, clinic.id, {
      expectedPublishedRevision: baseRevision + 1,
    })
    expect(recreated.draft?.revision).toBe(1)
    expect(recreated.draft?.name).toBe('Concurrent published name')

    const invalidPostalCodeDraft = await saveClinicProfileDraft(req, clinic.id, {
      draft: {
        address: {
          cityId: String(cityId),
          houseNumber: '8A',
          street: 'Draft street',
          zipCode: '@@@',
        },
        descriptionText: 'First paragraph\n\nSecond paragraph',
        name: 'Published from draft',
        openingHours,
        supportedLanguages: ['english', 'turkish'],
      },
      expectedDraftRevision: 1,
      expectedPublishedRevision: baseRevision + 1,
    })
    expect(invalidPostalCodeDraft.draft?.revision).toBe(2)

    await expect(
      publishClinicProfileDraft(req, clinic.id, {
        expectedDraftRevision: 2,
        expectedPublishedRevision: baseRevision + 1,
      }),
    ).rejects.toMatchObject({ kind: 'invalid-input' } satisfies Partial<ClinicProfileServiceError>)

    await saveClinicProfileDraft(req, clinic.id, {
      draft: {
        address: {
          cityId: String(cityId),
          houseNumber: '8A',
          street: 'Draft street',
          zipCode: '00999',
        },
        descriptionText: 'First paragraph\n\nSecond paragraph',
        name: 'Published from draft',
        openingHours,
        supportedLanguages: ['english', 'turkish'],
      },
      expectedDraftRevision: 2,
      expectedPublishedRevision: baseRevision + 1,
    })

    await expect(
      publishClinicProfileDraft(req, clinic.id, {
        expectedDraftRevision: 3,
        expectedPublishedRevision: baseRevision,
      }),
    ).rejects.toMatchObject({ kind: 'conflict' } satisfies Partial<ClinicProfileServiceError>)

    vi.clearAllMocks()
    const published = await publishClinicProfileDraft(req, clinic.id, {
      expectedDraftRevision: 3,
      expectedPublishedRevision: baseRevision + 1,
    })

    expect(published.draft).toBeUndefined()
    expect(published.published).toMatchObject({
      descriptionText: 'First paragraph\n\nSecond paragraph',
      name: 'Published from draft',
      revision: baseRevision + 2,
      supportedLanguages: ['english', 'turkish'],
    })
    expect(vi.mocked(revalidatePath)).toHaveBeenCalledWith(`/clinics/${slug}`)
    expect(vi.mocked(revalidateTag)).toHaveBeenCalledWith('collection:clinics', { expire: 0 })

    const persisted = await payload.findByID({
      collection: 'clinics',
      id: clinic.id,
      depth: 0,
      overrideAccess: true,
    })
    expect(persisted.status).toBe('approved')
    expect(persisted.coordinates).toEqual([29.1, 41.1])
    expect(persisted.contact).toMatchObject({
      email: 'profile-draft@example.com',
      phoneNumber: '+905550000000',
    })
    expect(persisted.description?.root.children).toHaveLength(2)

    const remainingDrafts = await payload.find({
      collection: 'clinicProfileDrafts',
      depth: 0,
      limit: 1,
      overrideAccess: true,
      where: { clinic: { equals: clinic.id } },
    })
    expect(remainingDrafts.docs).toHaveLength(0)
  })

  it('keeps facilities, arrival and international care private until publication, copies them into a new draft and supports explicit removal', async () => {
    const current = await createLocalReq({}, payload)
    current.headers.set('X-Findmydoc-Clinic-Profile-Contract', 'clinic-profile-v2')
    const { published } = await readClinicProfileSnapshot(req, clinic.id)
    const expectedPublishedRevision = published.revision
    const visitInformation = {
      arrival: {
        airportTravelMinutes: 0,
        directions: 'Use exit B',
        airportTransfer: true,
        transferConditions: 'Book one day ahead',
      },
      internationalCare: {
        coordinationLanguages: ['french' as const],
        writtenPlanLanguages: ['spanish' as const],
        interpretationAvailable: true,
        interpretationLanguages: ['arabic' as const],
        supportNotes: 'Ask at reception',
      },
      facilities: {
        attributes: ['wifi' as const],
        accessibility: ['stepFreeEntrance' as const, 'accessibleToilet' as const],
        inpatientBeds: 0,
      },
    }
    const input = {
      address: {
        cityId: String(cityId),
        street: published.address.street,
        houseNumber: published.address.houseNumber,
        zipCode: published.address.zipCode,
      },
      descriptionText: published.descriptionText,
      name: published.name,
      openingHours: published.openingHours,
      supportedLanguages: published.supportedLanguages,
    }
    vi.clearAllMocks()
    await createClinicProfileDraft(req, clinic.id, { expectedPublishedRevision })
    const saved = await saveClinicProfileDraft(current, clinic.id, {
      draft: { ...input, visitInformation },
      expectedDraftRevision: 1,
      expectedPublishedRevision,
    })
    expect(saved.draft?.visitInformation).toEqual(visitInformation)
    expect(saved.published.visitInformation).toBeUndefined()
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()

    const revisions = { expectedDraftRevision: 2, expectedPublishedRevision }
    await expect(publishClinicProfileDraft(req, clinic.id, revisions)).rejects.toMatchObject({ kind: 'conflict' })
    await expect(discardClinicProfileDraft(req, clinic.id, { expectedDraftRevision: 2 })).rejects.toMatchObject({
      kind: 'conflict',
    })
    expect(await readClinicProfileSnapshot(current, clinic.id)).toEqual(saved)
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()

    const result = await publishClinicProfileDraft(current, clinic.id, revisions)
    expect(result.published.visitInformation).toEqual(visitInformation)
    expect(result.published.revision).toBe(expectedPublishedRevision + 1)
    expect(revalidateTag).toHaveBeenCalledWith(`surface:clinic-detail:${clinic.id}`, { expire: 0 })
    expect(revalidateTag).toHaveBeenCalledWith(`slug:clinics:${slug}`, { expire: 0 })
    expect(revalidatePath).toHaveBeenCalledWith(`/clinics/${slug}`)
    expect(revalidatePath).toHaveBeenCalledWith(`/en/clinics/${slug}`)

    const next = { expectedPublishedRevision: result.published.revision }
    const copied = await createClinicProfileDraft(req, clinic.id, next)
    expect(copied.draft?.visitInformation).toEqual(visitInformation)
    const legacy = await saveClinicProfileDraft(req, clinic.id, {
      draft: { ...input, name: 'Updated by a legacy client' },
      expectedDraftRevision: 1,
      ...next,
    })
    expect(legacy.draft?.visitInformation).toEqual(visitInformation)
    const renamed = await publishClinicProfileDraft(req, clinic.id, { expectedDraftRevision: 2, ...next })
    expect(renamed.published.visitInformation).toEqual(visitInformation)
    const base = { expectedPublishedRevision: renamed.published.revision }
    await createClinicProfileDraft(req, clinic.id, base)
    const discarded = await discardClinicProfileDraft(req, clinic.id, { expectedDraftRevision: 1 })
    expect(discarded.draft).toBeUndefined()

    await createClinicProfileDraft(current, clinic.id, base)
    const clear = {
      draft: { ...input, visitInformation: {} },
      expectedDraftRevision: 1,
      ...base,
    }
    const cleared = await saveClinicProfileDraft(current, clinic.id, clear)
    expect(cleared.draft?.visitInformation).toBeUndefined()
    expect(cleared.published.visitInformation).toEqual(visitInformation)
    await expect(discardClinicProfileDraft(req, clinic.id, { expectedDraftRevision: 2 })).rejects.toMatchObject({
      kind: 'conflict',
    })
    await discardClinicProfileDraft(current, clinic.id, { expectedDraftRevision: 2 })
    await createClinicProfileDraft(current, clinic.id, base)
    await saveClinicProfileDraft(current, clinic.id, clear)
    const removed = await publishClinicProfileDraft(current, clinic.id, { expectedDraftRevision: 2, ...base })
    expect(removed.published.visitInformation).toBeUndefined()
  })
})
