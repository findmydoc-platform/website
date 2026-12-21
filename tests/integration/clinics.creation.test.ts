import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { changeClinicPair } from '@/features/clinicPairs/changes'
import { createLocalReq, getPayload, ValidationError } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'
import { createClinicFixture, createInactiveDoctor } from '../fixtures/createClinicFixture'
import { createActiveClinicPair, createClinicPair } from '../fixtures/clinicPair'
import { prepareClinicGalleryAndHours } from '../fixtures/createPublicClinicFixture'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { testSlug } from '../fixtures/testSlug'
import { asClinicScopedPayloadUser, createClinicTestUser } from '../fixtures/testUsers'
import type { Clinic, ClinicMedia, Accreditation, PlatformStaff } from '@/payload-types'

const buildOpeningHours = (): NonNullable<Clinic['openingHours']> => ({
  monday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  tuesday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  wednesday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  thursday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  friday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
  saturday: { isClosed: false, opensAt: '10:00', closesAt: '14:00' },
  sunday: { isClosed: true, opensAt: null, closesAt: null },
})

const getRelationshipId = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (value && typeof value === 'object' && 'id' in value) {
    return getRelationshipId((value as { id?: unknown }).id)
  }
  return null
}

describe('Clinic Creation Integration Tests', () => {
  let payload: Payload
  const slugPrefix = testSlug('clinics.creation.test.ts')
  let cityId: number
  let countryId: number
  let tagId: number
  let treatmentId: number
  const createdClinicMediaIds: Array<number> = []
  const createdAccreditationIds: Array<number> = []
  const createdPlatformStaffIds: Array<number> = []
  const createdClinicStaffIds: Array<number> = []

  const createPlatformUser = async (emailPrefix: string, role: NonNullable<PlatformStaff['role']> = 'admin') => {
    const platformStaff = await payload.create({
      collection: 'platformStaff',
      data: {
        email: `${emailPrefix}@findmydoc.eu`,
        firstName: 'Platform',
        lastName: 'Tester',
        supabaseUserId: `sb-${emailPrefix}`,
        role,
      },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
    })

    createdPlatformStaffIds.push(platformStaff.id)
    return { ...platformStaff, collection: 'platformStaff' as const }
  }

  const createClinicUser = async (emailPrefix: string, clinicId: number) => {
    const clinicStaff = await createClinicTestUser(payload, { emailPrefix })
    createdClinicStaffIds.push(clinicStaff.id)
    return asClinicScopedPayloadUser(payload, clinicStaff, clinicId)
  }

  const buildInternalPrimaryContact = (suffix: string): NonNullable<Clinic['internalPrimaryContact']> => ({
    firstName: 'Internal',
    lastName: 'Coordinator',
    email: `${slugPrefix}-${suffix}-primary@test.com`,
    role: 'Clinic Management',
  })

  const prepareApproval = async (id: number) => {
    await createActiveClinicPair(payload, id)
    await prepareClinicGalleryAndHours(payload, id)
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)

    const cityRes = await payload.find({ collection: 'cities', limit: 1, overrideAccess: true, depth: 0 })
    const cityDoc = cityRes.docs[0]
    if (!cityDoc) throw new Error('Expected baseline city for clinic creation tests')
    cityId = cityDoc.id as number
    const resolvedCountryId = getRelationshipId(cityDoc.country)
    if (resolvedCountryId === null) throw new Error('Expected baseline city to reference a country')
    countryId = resolvedCountryId

    const tagRes = await payload.find({ collection: 'tags', limit: 1, overrideAccess: true, depth: 0 })
    const tagDoc = tagRes.docs[0]
    if (!tagDoc) throw new Error('Expected baseline tag for clinic creation tests')
    tagId = tagDoc.id as number

    const treatmentRes = await payload.find({ collection: 'treatments', limit: 1, overrideAccess: true, depth: 0 })
    const treatmentDoc = treatmentRes.docs[0]
    if (!treatmentDoc) throw new Error('Expected baseline treatment for clinic creation tests')
    treatmentId = treatmentDoc.id as number
  }, 60000)

  afterEach(async () => {
    while (createdAccreditationIds.length) {
      const id = createdAccreditationIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'accreditation', id, overrideAccess: true })
      } catch {}
    }

    while (createdPlatformStaffIds.length) {
      const id = createdPlatformStaffIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'platformStaff', id, overrideAccess: true })
      } catch {}
    }

    while (createdClinicStaffIds.length) {
      const id = createdClinicStaffIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'clinicStaff', id, overrideAccess: true })
      } catch {}
    }

    await cleanupTestEntities(payload, 'clinictreatments', slugPrefix)
    await cleanupTestEntities(payload, 'clinics', slugPrefix)

    while (createdClinicMediaIds.length) {
      const id = createdClinicMediaIds.pop()
      if (!id) continue
      try {
        await payload.delete({ collection: 'clinicMedia', id, overrideAccess: true })
      } catch {}
    }
  })

  it('creates a clinic with all required fields', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-basic-clinic`,
        address: {
          street: 'Test Street',
          houseNumber: '123',
          zipCode: '34000',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 1234567',
          email: `${slugPrefix}@test.com`,
          website: 'https://example.com',
        },
        internalPrimaryContact: buildInternalPrimaryContact('basic'),
        supportedLanguages: ['english', 'turkish'],
        status: 'draft',
        slug: `${slugPrefix}-basic-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.id).toBeDefined()
    expect(clinic.name).toBe(`${slugPrefix}-basic-clinic`)
    expect(clinic.address?.country).toBe(countryId)
    expect(clinic.address?.city).toBe(cityId)
    expect(clinic.contact?.email).toBe(`${slugPrefix}@test.com`)
    expect(clinic.status).toBe('draft')
    expect(clinic.supportedLanguages).toEqual(['english', 'turkish'])
    expect(clinic.openingHours).toBeUndefined()
  })

  it('stores trimmed international postal codes and rejects invalid postal values', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-postal-code-clinic`,
        address: {
          zipCode: '  SW1A 1AA  ',
        },
        slug: `${slugPrefix}-postal-code-clinic`,
        status: 'draft',
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.address?.zipCode).toBe('SW1A 1AA')

    for (const [index, zipCode] of ['---', '10115/2', 6420].entries()) {
      await expect(
        payload.create({
          collection: 'clinics',
          data: {
            name: `${slugPrefix}-invalid-postal-${index}`,
            address: {
              zipCode,
            },
            slug: `${slugPrefix}-invalid-postal-${index}`,
            status: 'draft',
          } as never,
          draft: false,
          overrideAccess: true,
          depth: 0,
        }),
      ).rejects.toThrow()
    }
  })

  it('stores a complete opening-hours week and clears times for closed days', async () => {
    const openingHours = buildOpeningHours()
    openingHours.sunday = {
      isClosed: true,
      opensAt: '08:00',
      closesAt: '12:00',
    }

    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-opening-hours`,
        openingHours,
        slug: `${slugPrefix}-opening-hours`,
        status: 'draft',
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.openingHours).toMatchObject({
      monday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
      sunday: { isClosed: true, opensAt: null, closesAt: null },
    })
  })

  it.each([null, undefined])('saves an open day when the untouched closed checkbox is %s', async (isClosed) => {
    const openingHours = buildOpeningHours()
    openingHours.monday = { isClosed, opensAt: '08:00', closesAt: '17:30' }
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-unchecked-opening-hours`,
        openingHours,
        slug: `${slugPrefix}-unchecked-opening-hours`,
        status: 'draft',
      },
      overrideAccess: true,
      depth: 0,
    })

    const saved = await payload.findByID({ collection: 'clinics', id: clinic.id, overrideAccess: true, depth: 0 })
    expect(saved.openingHours?.monday).toMatchObject({ isClosed: false, opensAt: '08:00', closesAt: '17:30' })
  })

  it.each([
    {
      label: 'a partial week',
      openingHours: {
        monday: { isClosed: false, opensAt: '09:00', closesAt: '17:00' },
      },
    },
    {
      label: 'a malformed time',
      openingHours: {
        ...buildOpeningHours(),
        monday: { isClosed: false, opensAt: '9:00', closesAt: '17:00' },
      },
    },
    {
      label: 'an open day with a missing time',
      openingHours: {
        ...buildOpeningHours(),
        monday: { isClosed: false, opensAt: '09:00', closesAt: null },
      },
    },
    {
      label: 'a closing time equal to opening',
      openingHours: {
        ...buildOpeningHours(),
        monday: { isClosed: false, opensAt: '17:00', closesAt: '17:00' },
      },
    },
    {
      label: 'a closing time before opening',
      openingHours: {
        ...buildOpeningHours(),
        monday: { isClosed: false, opensAt: '17:00', closesAt: '16:59' },
      },
    },
  ])('rejects $label', async ({ label, openingHours }) => {
    const invalidSlug = `${slugPrefix}-invalid-${label.replace(/[^a-z0-9]+/giu, '-')}`

    await expect(
      payload.create({
        collection: 'clinics',
        data: {
          name: invalidSlug,
          openingHours: openingHours as Clinic['openingHours'],
          slug: invalidSlug,
          status: 'draft',
        },
        draft: false,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('creates a clinic with description and tags', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-tagged-clinic`,
        description: {
          root: {
            type: 'root',
            children: [
              {
                type: 'paragraph',
                version: 1,
                children: [{ type: 'text', text: 'A test clinic with description' }],
              },
            ],
            direction: 'ltr',
            format: '',
            indent: 0,
            version: 1,
          },
        },
        tags: [tagId],
        address: {
          street: 'Tagged Street',
          houseNumber: '456',
          zipCode: '34100',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 9876543',
          email: `${slugPrefix}-tagged@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('tagged'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-tagged-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.id).toBeDefined()
    expect(clinic.description).toBeDefined()
    expect(clinic.tags).toHaveLength(1)
    expect(clinic.tags).toContain(tagId)
  })

  it('creates a clinic with coordinates', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-geo-clinic`,
        coordinates: [28.9784, 41.0082],
        address: {
          street: 'Geo Street',
          houseNumber: '789',
          zipCode: '34200',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 1111111',
          email: `${slugPrefix}-geo@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('geo'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-geo-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.id).toBeDefined()
    expect(clinic.coordinates).toEqual([28.9784, 41.0082])
  })

  it('creates a clinic with accreditations', async () => {
    const accreditation = (await payload.create({
      collection: 'accreditation',
      data: {
        name: `${slugPrefix}-accreditation`,
        abbreviation: 'ISO',
        country: 'Türkiye',
        description: {
          root: {
            type: 'root',
            children: [
              {
                type: 'paragraph',
                version: 1,
                children: [{ type: 'text', text: 'Accreditation description' }],
              },
            ],
            direction: 'ltr',
            format: '',
            indent: 0,
            version: 1,
          },
        },
      },
      overrideAccess: true,
      depth: 0,
    })) as Accreditation

    createdAccreditationIds.push(accreditation.id)

    const clinic = (await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-accredited-clinic`,
        address: {
          street: 'Accredited Street',
          houseNumber: '101',
          zipCode: '34900',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 1112222',
          email: `${slugPrefix}-accredited@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('accredited'),
        accreditations: [accreditation.id],
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-accredited-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })) as Clinic

    expect(clinic.accreditations).toEqual([accreditation.id])
  })

  it('creates a clinic with a thumbnail upload', async () => {
    const platformUser = await createPlatformUser(`${slugPrefix}-thumbnail-platform`)

    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-thumbnail-clinic`,
        address: {
          street: 'Thumbnail Street',
          houseNumber: '202',
          zipCode: '35000',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 8889999',
          email: `${slugPrefix}-thumbnail@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('thumbnail'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-thumbnail-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    const clinicMedia = (await payload.create({
      collection: 'clinicMedia',
      data: {
        alt: 'Clinic thumbnail image',
        clinic: clinic.id,
      } as Partial<ClinicMedia>,
      file: createTinyPngFile(`${slugPrefix}-thumbnail.png`),
      user: platformUser,
      draft: false,
      overrideAccess: false,
    } as Parameters<Payload['create']>[0])) as ClinicMedia

    createdClinicMediaIds.push(clinicMedia.id)

    await payload.update({
      collection: 'clinicMedia',
      id: clinicMedia.id,
      data: { status: 'published' },
      overrideAccess: true,
      depth: 0,
    })

    const updatedClinic = (await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: {
        profileGallery: [clinicMedia.id],
      },
      overrideAccess: true,
      depth: 0,
    })) as Clinic

    const thumbnailId =
      typeof updatedClinic.thumbnail === 'object' ? (updatedClinic.thumbnail?.id ?? null) : updatedClinic.thumbnail

    expect(thumbnailId).toBe(clinicMedia.id)
    expect(updatedClinic.profileGallery).toEqual([clinicMedia.id])
  })

  it('allows an incomplete pending clinic during onboarding', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-pending-clinic`,
        contact: { website: 'https://pending-clinic.example' },
        status: 'pending',
        slug: `${slugPrefix}-pending-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.status).toBe('pending')
    expect(clinic.address).toEqual({
      city: null,
      country: null,
      houseNumber: null,
      street: null,
      zipCode: null,
    })
  })

  it('requires complete operational data before a clinic can be approved', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-incomplete-approval`,
        contact: { website: 'https://incomplete-approval.example' },
        status: 'pending',
        slug: `${slugPrefix}-incomplete-approval`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    const incompleteApproval = payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { status: 'approved' },
      overrideAccess: true,
      depth: 0,
    })

    await expect(incompleteApproval).rejects.toBeInstanceOf(ValidationError)
    await expect(incompleteApproval).rejects.toMatchObject({
      data: {
        errors: expect.arrayContaining([
          expect.objectContaining({ path: 'address.country' }),
          expect.objectContaining({ path: 'address.street' }),
          expect.objectContaining({ path: 'address.houseNumber' }),
          expect.objectContaining({ path: 'address.zipCode' }),
          expect.objectContaining({ path: 'address.city' }),
          expect.objectContaining({ path: 'internalPrimaryContact.firstName' }),
          expect.objectContaining({ path: 'internalPrimaryContact.lastName' }),
          expect.objectContaining({ path: 'internalPrimaryContact.email' }),
          expect.objectContaining({ path: 'internalPrimaryContact.role' }),
          expect.objectContaining({ path: 'supportedLanguages' }),
        ]),
      },
      status: 400,
    })

    await prepareApproval(clinic.id)
    const approved = await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: {
        address: {
          country: countryId,
          street: 'Approval Street',
          houseNumber: '10',
          zipCode: '34000',
          city: cityId,
        },
        internalPrimaryContact: buildInternalPrimaryContact('approval'),
        status: 'approved',
        supportedLanguages: ['english'],
      },
      overrideAccess: true,
      depth: 0,
    })

    expect(approved.status).toBe('approved')

    await expect(
      payload.update({
        collection: 'clinics',
        id: clinic.id,
        data: { name: `${slugPrefix}-approved-partial-update` },
        overrideAccess: true,
        depth: 0,
      }),
    ).resolves.toMatchObject({ name: `${slugPrefix}-approved-partial-update` })

    await expect(
      payload.update({
        collection: 'clinics',
        id: clinic.id,
        data: { internalPrimaryContact: { ...buildInternalPrimaryContact('approval-cleared'), firstName: '' } },
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toMatchObject({
      data: {
        errors: [expect.objectContaining({ path: 'internalPrimaryContact.firstName' })],
      },
      status: 400,
    })
  })

  it('validates email format in contact information', async () => {
    await expect(
      payload.create({
        collection: 'clinics',
        data: {
          name: `${slugPrefix}-invalid-email`,
          address: {
            street: 'Test Street',
            houseNumber: '123',
            zipCode: '34000',
            country: countryId,
            city: cityId,
          },
          contact: {
            phoneNumber: '+90 555 1234567',
            email: 'invalid-email-format',
          },
          internalPrimaryContact: buildInternalPrimaryContact('invalid-email'),
          supportedLanguages: ['english'],
          status: 'draft',
          slug: `${slugPrefix}-invalid-email`,
        },
        draft: false,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('validates website URL format', async () => {
    await expect(
      payload.create({
        collection: 'clinics',
        data: {
          name: `${slugPrefix}-invalid-url`,
          address: {
            street: 'Test Street',
            houseNumber: '123',
            zipCode: '34000',
            country: countryId,
            city: cityId,
          },
          contact: {
            phoneNumber: '+90 555 1234567',
            email: `${slugPrefix}@test.com`,
            website: 'not-a-valid-url',
          },
          internalPrimaryContact: buildInternalPrimaryContact('invalid-url'),
          supportedLanguages: ['english'],
          status: 'draft',
          slug: `${slugPrefix}-invalid-url`,
        },
        draft: false,
        overrideAccess: true,
        depth: 0,
      }),
    ).rejects.toThrow()
  })

  it('generates slug automatically from clinic name', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix} Auto Slug Clinic`,
        address: {
          street: 'Slug Street',
          houseNumber: '999',
          zipCode: '34300',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 2222222',
          email: `${slugPrefix}-slug@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('slug'),
        supportedLanguages: ['english'],
        status: 'draft',
      } as unknown as Clinic,
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.id).toBeDefined()
    expect(clinic.slug).toBeDefined()
    expect(typeof clinic.slug).toBe('string')
    expect(clinic.slug).toContain('auto-slug-clinic')
  })

  it('updates clinic information', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-update-clinic`,
        address: {
          street: 'Update Street',
          houseNumber: '111',
          zipCode: '34400',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 3333333',
          email: `${slugPrefix}-update@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('update'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-update-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    const updatedClinic = await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: {
        name: `${slugPrefix}-updated-clinic`,
        contact: {
          phoneNumber: '+90 555 4444444',
          email: `${slugPrefix}-updated@test.com`,
          website: 'https://updated.example.com',
        },
      },
      overrideAccess: true,
      depth: 0,
    })

    expect(updatedClinic.id).toBe(clinic.id)
    expect(updatedClinic.name).toBe(`${slugPrefix}-updated-clinic`)
    expect(updatedClinic.contact?.phoneNumber).toBe('+90 555 4444444')
    expect(updatedClinic.contact?.website).toBe('https://updated.example.com')
  })

  it('blocks clinic staff from changing trust fields', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-status-clinic`,
        address: {
          street: 'Status Street',
          houseNumber: '505',
          zipCode: '35100',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 0001111',
          email: `${slugPrefix}-status@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('status'),
        supportedLanguages: ['english'],
        status: 'pending',
        participationStatus: 'approved',
        slug: `${slugPrefix}-status-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    await prepareApproval(clinic.id)
    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { status: 'approved' },
      overrideAccess: true,
      depth: 0,
    })

    const clinicUser = await createClinicUser(`${slugPrefix}-clinic-user`, clinic.id as number)

    const updatedClinic = (await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: {
        address: {
          country: null,
        },
        status: 'rejected',
        verification: 'gold',
      },
      user: clinicUser,
      overrideAccess: false,
      depth: 0,
    })) as Clinic

    expect(updatedClinic.status).toBe('approved')
    expect(updatedClinic.verification).toBe('unverified')
    expect(updatedClinic.address?.country).toBe(countryId)
  })

  it.each([['admin' as const], ['support' as const]])(
    'allows platform %s to manage clinic trust fields and the internal primary contact',
    async (role) => {
      const clinic = await payload.create({
        collection: 'clinics',
        data: {
          name: `${slugPrefix}-${role}-trust-clinic`,
          address: {
            street: 'Trust Street',
            houseNumber: '707',
            zipCode: '35170',
            country: countryId,
            city: cityId,
          },
          contact: {
            phoneNumber: '+90 555 0002222',
            email: `${slugPrefix}-${role}-trust@test.com`,
          },
          internalPrimaryContact: buildInternalPrimaryContact(`${role}-trust`),
          supportedLanguages: ['english'],
          status: 'draft',
          slug: `${slugPrefix}-${role}-trust-clinic`,
        },
        draft: false,
        overrideAccess: true,
        depth: 0,
      })

      await prepareApproval(clinic.id)
      const platformUser = await createPlatformUser(`${slugPrefix}-${role}-trust-user`, role)

      const updatedClinic = (await payload.update({
        collection: 'clinics',
        id: clinic.id,
        data: {
          status: 'approved',
          verification: 'silver',
          internalPrimaryContact: {
            firstName: 'Ivy',
            lastName: 'Tester',
            email: `${slugPrefix}-${role}-primary@test.com`,
            role: 'Clinic Management',
          },
        },
        user: platformUser,
        overrideAccess: false,
        depth: 0,
      })) as Clinic

      expect(updatedClinic.status).toBe('approved')
      expect(updatedClinic.verification).toBe('silver')
      expect(updatedClinic.internalPrimaryContact?.firstName).toBe('Ivy')
      expect(updatedClinic.internalPrimaryContact?.email).toBe(`${slugPrefix}-${role}-primary@test.com`)
    },
  )

  it('blocks platform content managers from changing clinic trust fields or internal primary contacts', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-content-manager-trust-clinic`,
        address: {
          street: 'Content Manager Street',
          houseNumber: '808',
          zipCode: '35180',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 0003333',
          email: `${slugPrefix}-content-manager-trust@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('content-manager'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-content-manager-trust-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    const contentManagerUser = await createPlatformUser(`${slugPrefix}-content-manager-user`, 'content-manager')
    const adminUser = await createPlatformUser(`${slugPrefix}-content-manager-admin-reader`, 'admin')

    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: {
        status: 'approved',
        verification: 'gold',
        internalPrimaryContact: {
          firstName: 'Blocked',
          lastName: 'Manager',
          email: `${slugPrefix}-blocked-primary@test.com`,
          role: 'Clinic Management',
        },
      },
      user: contentManagerUser,
      overrideAccess: false,
      depth: 0,
    })

    const adminRead = (await payload.findByID({
      collection: 'clinics',
      id: clinic.id,
      user: adminUser,
      overrideAccess: false,
      depth: 0,
    })) as Clinic

    expect(adminRead.status).toBe('draft')
    expect(adminRead.verification).toBe('unverified')
    expect(adminRead.internalPrimaryContact?.email).toBe(`${slugPrefix}-content-manager-primary@test.com`)
  })

  it('hides the internal primary contact from public clinic reads', async () => {
    const adminUser = await createPlatformUser(`${slugPrefix}-public-contact-admin`, 'admin')
    const clinic = (await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-public-contact-clinic`,
        address: {
          street: 'Public Contact Street',
          houseNumber: '909',
          zipCode: '35190',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 0004444',
          email: `${slugPrefix}-public-contact@test.com`,
        },
        internalPrimaryContact: {
          firstName: 'Private',
          lastName: 'Contact',
          email: `${slugPrefix}-private-contact@test.com`,
          role: 'International Office',
        },
        supportedLanguages: ['english'],
        status: 'pending',
        verification: 'bronze',
        slug: `${slugPrefix}-public-contact-clinic`,
      },
      draft: false,
      user: adminUser,
      overrideAccess: false,
      depth: 0,
    })) as Clinic

    await prepareApproval(clinic.id)
    await payload.update({
      collection: 'clinics',
      id: clinic.id,
      data: { status: 'approved' },
      user: adminUser,
      overrideAccess: false,
    })
    const publicRead = await payload.find({
      collection: 'clinics',
      where: {
        id: {
          equals: clinic.id,
        },
      },
      overrideAccess: false,
      depth: 0,
    })

    const publicClinic = publicRead.docs[0] as Record<string, unknown> | undefined
    expect(publicClinic).toBeDefined()
    expect(publicClinic).not.toHaveProperty('internalPrimaryContact')
  })

  it('soft deletes a clinic (trash functionality)', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-trash-clinic`,
        address: {
          street: 'Trash Street',
          houseNumber: '222',
          zipCode: '34500',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 5555555',
          email: `${slugPrefix}-trash@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('trash'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-trash-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    const deletedClinic = await payload.delete({
      collection: 'clinics',
      id: clinic.id,
      overrideAccess: true,
    })

    expect(deletedClinic).toBeDefined()

    const findResult = await payload.find({
      collection: 'clinics',
      where: { id: { equals: clinic.id } },
      overrideAccess: true,
      depth: 0,
    })

    expect(findResult.docs).toHaveLength(0)

    await expect(
      payload.findByID({
        collection: 'clinics',
        id: clinic.id,
        overrideAccess: true,
      }),
    ).rejects.toThrow()
  })

  it('creates a clinic with multiple supported languages', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-multilang-clinic`,
        address: {
          street: 'Multi Lang Street',
          houseNumber: '333',
          zipCode: '34600',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 6666666',
          email: `${slugPrefix}-multilang@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('multilang'),
        supportedLanguages: ['english', 'turkish', 'german', 'arabic'],
        status: 'draft',
        slug: `${slugPrefix}-multilang-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    expect(clinic.id).toBeDefined()
    expect(clinic.supportedLanguages).toHaveLength(4)
    expect(clinic.supportedLanguages).toContain('english')
    expect(clinic.supportedLanguages).toContain('turkish')
    expect(clinic.supportedLanguages).toContain('german')
    expect(clinic.supportedLanguages).toContain('arabic')
  })

  it('reports missing public approval requirements on a direct platform create', async () => {
    const user = await createPlatformUser(`${slugPrefix}-approval-user`)
    const approval = payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-approved-clinic`,
        address: {
          street: 'Approved Street',
          houseNumber: '444',
          zipCode: '34700',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 7777777',
          email: `${slugPrefix}-approved@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('approved'),
        supportedLanguages: ['english'],
        status: 'approved',
        slug: `${slugPrefix}-approved-clinic`,
      },
      draft: false,
      user,
      overrideAccess: false,
      depth: 0,
    })

    await expect(approval).rejects.toMatchObject({
      status: 400,
      data: {
        errors: expect.arrayContaining([
          expect.objectContaining({ path: 'openingHours', message: expect.stringMatching(/opening hours/i) }),
          expect.objectContaining({ path: 'profileGallery', message: expect.stringMatching(/published.*image/i) }),
          expect.objectContaining({ path: 'status', message: expect.stringMatching(/active doctor.*active offer/i) }),
        ]),
      },
    })
  })

  it('requires an active local assignment even when an active doctor and an active offer exist', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix })
    const user = await createPlatformUser(`${slugPrefix}-pair`)
    const clinicId = clinic.id
    await prepareClinicGalleryAndHours(payload, clinicId)
    const first = await createClinicPair(payload, { clinicId, doctorId: doctor.id, treatmentId, active: 'doctor' })
    const secondDoctor = await createInactiveDoctor(payload, clinicId, `${slugPrefix}-second`)
    const otherTreatment = await payload.find({
      collection: 'treatments',
      where: { id: { not_equals: treatmentId } },
      limit: 1,
      depth: 0,
    })
    await createClinicPair(payload, {
      clinicId,
      doctorId: secondDoctor.id,
      treatmentId: otherTreatment.docs[0]!.id,
      active: 'offer',
    })
    const approve = () =>
      payload.update({
        collection: 'clinics',
        id: clinicId,
        data: { status: 'approved' },
        user,
        overrideAccess: false,
        depth: 0,
      })
    await expect(approve()).rejects.toMatchObject({
      status: 400,
      data: {
        errors: [
          expect.objectContaining({ path: 'status', message: expect.stringMatching(/active doctor.*active offer/i) }),
        ],
      },
    })
    await expect(payload.findByID({ collection: 'clinics', id: clinicId, depth: 0 })).resolves.toMatchObject({
      status: 'pending',
    })
    await payload.update({ collection: 'clinictreatments', id: first.offer.id, data: { active: true } })
    await expect(approve()).resolves.toMatchObject({ status: 'approved' })
  })

  it('checks current gallery publication and opening hours on approval without blocking ordinary edits', async () => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix })
    const id = clinic.id
    await createClinicPair(payload, { clinicId: id, doctorId: doctor.id, active: 'both' })
    const user = await createPlatformUser(`${slugPrefix}-image`)
    const approve = (fields: Partial<Clinic> = {}) =>
      payload.update({
        collection: 'clinics',
        id,
        data: { ...fields, status: 'approved' },
        user,
        overrideAccess: false,
        depth: 0,
      })
    const media = await payload.create({
      collection: 'clinicMedia',
      data: { clinic: id, alt: 'Clinic entrance', status: 'published', storagePath: '' },
      file: createTinyPngFile(`${slugPrefix}-image.png`),
      depth: 0,
    })
    await expect(approve({ profileGallery: [media.id] })).rejects.toMatchObject({
      data: { errors: [expect.objectContaining({ path: 'openingHours' })] },
    })
    await expect(approve({ openingHours: buildOpeningHours() })).rejects.toMatchObject({
      data: { errors: [expect.objectContaining({ path: 'profileGallery' })] },
    })
    await prepareClinicGalleryAndHours(payload, id, media.id)
    await payload.update({ collection: 'clinicMedia', id: media.id, data: { status: 'draft' } })
    await expect(approve()).rejects.toMatchObject({
      data: { errors: [expect.objectContaining({ path: 'profileGallery' })] },
    })
    await payload.update({ collection: 'clinicMedia', id: media.id, data: { status: 'published' } })
    await expect(approve()).resolves.toMatchObject({ status: 'approved' })
    await expect(approve({ profileGallery: [] })).resolves.toMatchObject({ status: 'approved', profileGallery: [] })
    await payload.update({ collection: 'clinics', id, data: { status: 'pending' } })
    await expect(approve()).rejects.toMatchObject({
      data: { errors: [expect.objectContaining({ path: 'profileGallery' })] },
    })
    await expect(approve({ profileGallery: [media.id] })).resolves.toMatchObject({ status: 'approved' })
  })

  it.each([
    ['unlink', 'approval'],
    ['unlink', 'removal'],
    ['deactivateDoctor', 'approval'],
    ['deactivateDoctor', 'removal'],
    ['deactivateOffer', 'approval'],
    ['deactivateOffer', 'removal'],
  ] as const)('orders %s against public clinic approval with %s first', async (kind, first) => {
    const { clinic, doctor } = await createClinicFixture(payload, cityId, { slugPrefix })
    const clinicId = clinic.id
    const { assignment, offer } = await createClinicPair(payload, { clinicId, doctorId: doctor.id, active: 'both' })
    await prepareClinicGalleryAndHours(payload, clinicId)
    const user = await createPlatformUser(`${slugPrefix}-race`)
    const change =
      kind === 'unlink'
        ? { kind, doctorId: doctor.id, assignmentId: assignment.id, offeringId: offer.id }
        : kind === 'deactivateOffer'
          ? { kind, offeringId: offer.id, expectedRevision: offer.updatedAt }
          : { kind, doctorId: doctor.id }
    const preview = await changeClinicPair({ req: await createLocalReq({ user }, payload), clinicId, change })
    if (preview.status !== 'preview') throw new Error('Expected the remaining active entries to need confirmation.')

    const controls = payload.collections.clinicNotificationControls.config.hooks
    const { beforeChange, afterChange } = controls
    const controlKey = `notification-authorization:clinic:${clinicId}`
    let entered!: () => void
    let release!: () => void
    const firstHasLock = new Promise<void>((resolve) => {
      entered = resolve
    })
    const secondWantsLock = new Promise<void>((resolve) => {
      release = resolve
    })
    const timer = setTimeout(release, 10000)
    let contended = false
    controls.beforeChange = [
      ...(beforeChange ?? []),
      ({ data, originalDoc, req }) => {
        if (req.context.approvalRace === 'second' && (data.key ?? originalDoc?.key) === controlKey) {
          contended = true
          release()
        }
        return data
      },
    ]
    controls.afterChange = [
      ...(afterChange ?? []),
      async ({ doc, req }) => {
        if (req.context.approvalRace === 'first' && doc.key === controlKey) {
          entered()
          await secondWantsLock
        }
        return doc
      },
    ]
    const run = async (command: 'approval' | 'removal') => {
      const req = await createLocalReq(
        { user, context: { approvalRace: command === first ? 'first' : 'second' } },
        payload,
      )
      if (command === 'approval') {
        return payload.update({
          collection: 'clinics',
          id: clinicId,
          data: { status: 'approved' },
          req,
          overrideAccess: false,
        })
      }
      return changeClinicPair({ req, clinicId, change, confirmation: preview.revision })
    }
    const approved = first === 'approval'
    try {
      const winner = run(first)
      await Promise.race([firstHasLock, winner])
      const [won, lost] = await Promise.allSettled([winner, run(approved ? 'removal' : 'approval')])
      expect(contended).toBe(true)
      expect(won.status).toBe('fulfilled')
      expect(lost).toMatchObject({ status: 'rejected', reason: { status: approved ? 409 : 400 } })
    } finally {
      clearTimeout(timer)
      release()
      controls.beforeChange = beforeChange
      controls.afterChange = afterChange
    }
    const stored = await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0 })
    expect(stored.status).toBe(approved ? 'approved' : 'pending')
    expect((await payload.findByID({ collection: 'doctors', id: doctor.id, depth: 0 })).active).toBe(approved)
    expect((await payload.findByID({ collection: 'clinictreatments', id: offer.id, depth: 0 })).active).toBe(approved)
    const links = await payload.count({ collection: 'doctortreatments', where: { id: { equals: assignment.id } } })
    expect(links.totalDocs).toBe(!approved && kind === 'unlink' ? 0 : 1)
  })

  it('exposes clinic treatments through the join field', async () => {
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: `${slugPrefix}-join-clinic`,
        address: {
          street: 'Join Street',
          houseNumber: '606',
          zipCode: '35200',
          country: countryId,
          city: cityId,
        },
        contact: {
          phoneNumber: '+90 555 2223333',
          email: `${slugPrefix}-join@test.com`,
        },
        internalPrimaryContact: buildInternalPrimaryContact('join'),
        supportedLanguages: ['english'],
        status: 'draft',
        slug: `${slugPrefix}-join-clinic`,
      },
      draft: false,
      overrideAccess: true,
      depth: 0,
    })

    const clinicTreatment = await payload.create({
      collection: 'clinictreatments',
      data: {
        clinic: clinic.id,
        treatment: treatmentId,
        price: 1250,
        active: false,
      },
      overrideAccess: true,
      depth: 0,
    })

    const hydratedClinic = (await payload.findByID({
      collection: 'clinics',
      id: clinic.id,
      overrideAccess: true,
      depth: 2,
      joins: {
        treatments: {
          limit: 10,
        },
      },
    })) as Clinic

    const treatmentDocs = hydratedClinic.treatments?.docs ?? []
    const treatmentIds = treatmentDocs.map((doc) => (typeof doc === 'object' ? doc.id : doc))

    expect(treatmentIds).toContain(clinicTreatment.id)
    expect(treatmentIds.length).toBeGreaterThan(0)
  })
})
