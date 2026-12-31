import type { Clinic } from '@/payload-types'
import type { Payload } from 'payload'
import messages from '@findmydoc-platform/ui-copy/en.json'
import { describe, expect, it, vi } from 'vitest'
import type { ClinicReviewQuery } from '@/features/clinicDetail/contracts'
import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { getClinicProfileTranslator } from '@/stories/fixtures/clinicProfileCopy'
import type { ClinicDetailServerDataOptions } from '@/utilities/clinicDetail/serverData'

import {
  buildClinicDetailDataCacheTags,
  buildClinicDetailIdentityCacheTags,
  getClinicDetailServerData as readClinicDetail,
  getCachedPublicClinicDetailServerData,
} from '@/utilities/clinicDetail/serverData'

const { getPayload, cachedResults } = vi.hoisted(() => ({
  getPayload: vi.fn(),
  cachedResults: new Map<string, string>(),
}))

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('next-intl/server', () => ({ getMessages: async () => messages }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload,
}))
vi.mock('next/cache', () => ({
  unstable_cache: (read: () => Promise<unknown>, parts: string[]) => async () => {
    const key = JSON.stringify(parts)
    if (!cachedResults.has(key)) cachedResults.set(key, JSON.stringify(await read()))
    return JSON.parse(cachedResults.get(key)!)
  },
}))

const getClinicDetailServerData = (payload: Payload, slug: string, options: ClinicDetailServerDataOptions) =>
  readClinicDetail(payload, slug, options, getClinicProfileTranslator(options.locale))

type MockData = {
  clinics: Array<Record<string, unknown>>
  clinicMedia: Array<Record<string, unknown>>
  doctorMedia: Array<Record<string, unknown>>
  clinictreatments: Array<Record<string, unknown>>
  doctors: Array<Record<string, unknown>>
  doctorspecialties: Array<Record<string, unknown>>
  doctortreatments?: Array<Record<string, unknown>>
  reviews: Array<Record<string, unknown>>
  reviewResponses: Array<Record<string, unknown>>
  accreditation: Array<Record<string, unknown>>
  cities: Array<Record<string, unknown>>
}

type FindCall = {
  collection: string
  locale?: string
  fallbackLocale?: false
  overrideAccess?: boolean
  select?: Record<string, unknown>
}

function lexicalText(value: string) {
  return {
    root: {
      type: 'root',
      children: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'text',
              text: value,
              version: 1,
            },
          ],
          version: 1,
        },
      ],
      version: 1,
    },
  }
}

const mockData: MockData = {
  clinics: [
    {
      id: 1,
      name: 'Berlin Health Clinic',
      slug: 'berlin-health-clinic',
      averageRating: 4.8,
      description: lexicalText('Transparent pediatric care for international families.'),
      thumbnail: 100,
      profileGallery: [100, 101],
      galleryEntries: [901, 902],
      coordinates: [13.4264519, 52.5168332],
      address: {
        street: 'Lichtenberger Strasse',
        houseNumber: '24',
        zipCode: '10179',
        city: 501,
        country: { id: 601, name: 'Germany' },
      },
      contact: {
        phoneNumber: '+49 30 123 456',
        email: 'info@example.com',
      },
      accreditations: [801],
      status: 'approved',
      verification: 'gold',
      supportedLanguages: ['english', 'german', 'turkish'],
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 2,
      name: 'Hidden Draft Clinic',
      slug: 'hidden-draft-clinic',
      averageRating: 4.3,
      description: lexicalText('Draft clinic profile.'),
      thumbnail: null,
      galleryEntries: [],
      coordinates: null,
      address: {
        street: 'Draft Street',
        houseNumber: '1',
        zipCode: '10000',
        city: 501,
        country: { id: 601, name: 'Germany' },
      },
      contact: {
        phoneNumber: '+49 30 000 000',
        email: 'draft@example.com',
      },
      accreditations: [],
      status: 'pending',
      verification: 'silver',
      supportedLanguages: ['english'],
      updatedAt: '2026-01-03T00:00:00.000Z',
    },
  ],
  clinicMedia: [
    {
      id: 100,
      filename: 'clinic-hero.jpg',
      alt: 'Clinic facade',
      clinic: 1,
      status: 'published',
    },
    {
      id: 101,
      filename: 'private-draft.jpg',
      alt: 'Private draft',
      clinic: 1,
      status: 'draft',
    },
  ],
  doctorMedia: [
    {
      id: 701,
      filename: 'doctor-amelia.jpg',
      alt: 'Professional portrait of Dr. Amelia Carter',
    },
  ],
  clinictreatments: [
    {
      id: 201,
      active: true,
      clinic: 1,
      treatment: {
        id: 301,
        name: 'Routine Checkup',
        medicalSpecialty: {
          id: 401,
          name: 'Pediatrics',
        },
      },
      price: 120,
      updatedAt: '2026-01-11T00:00:00.000Z',
    },
    {
      id: 202,
      active: true,
      clinic: 1,
      treatment: {
        id: 302,
        name: 'Developmental Screening',
        medicalSpecialty: {
          id: 402,
          name: 'Diagnostics',
        },
      },
      price: 180,
      updatedAt: '2026-01-09T00:00:00.000Z',
    },
    {
      id: 203,
      active: false,
      clinic: 1,
      treatment: {
        id: 303,
        name: 'Hidden Treatment',
        medicalSpecialty: {
          id: 403,
          name: 'Hidden Specialty',
        },
      },
      price: 9999,
      updatedAt: '2026-01-12T00:00:00.000Z',
    },
  ],
  doctortreatments: [
    { doctor: 601, treatment: 301, updatedAt: '2026-01-08T00:00:00.000Z' },
    { doctor: 602, treatment: 302, updatedAt: '2026-01-08T00:00:00.000Z' },
  ],
  doctors: [
    {
      id: 601,
      active: true,
      fullName: 'Dr. Amelia Carter',
      firstName: 'Amelia',
      lastName: 'Carter',
      gender: 'female',
      averageRating: 4.6,
      biography: 'Focused on pediatric cardiology and clear communication.\n\nSpecial interest in family education.',
      profileImage: 701,
      clinic: 1,
      qualifications: ['MD', 'FAAP'],
      experienceYears: 9,
      languages: ['english', 'spanish'],
      updatedAt: '2026-01-09T00:00:00.000Z',
    },
    {
      id: 602,
      active: true,
      fullName: 'Dr. Jonas Meyer',
      firstName: 'Jonas',
      lastName: 'Meyer',
      gender: 'male',
      averageRating: 4.2,
      biography: null,
      profileImage: null,
      clinic: 1,
      qualifications: ['MD'],
      experienceYears: 6,
      languages: ['english', 'german'],
      updatedAt: '2026-01-08T00:00:00.000Z',
    },
    {
      id: 603,
      active: false,
      fullName: 'Dr. Hidden Profile',
      firstName: 'Hidden',
      lastName: 'Profile',
      gender: 'female',
      averageRating: 4.9,
      biography: 'This inactive profile must not reach public clinic data.',
      profileImage: null,
      clinic: 1,
      qualifications: ['MD'],
      experienceYears: 12,
      languages: ['english'],
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
  ],
  doctorspecialties: [
    {
      id: 801,
      doctor: 601,
      medicalSpecialty: {
        id: 901,
        name: 'Pediatric Cardiology',
      },
      specializationLevel: 'expert',
      updatedAt: '2026-01-07T00:00:00.000Z',
    },
  ],
  reviews: [
    {
      id: 1001,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 1,
      doctor: 601,
      reviewDate: '2026-01-12T09:15:00.000Z',
      starRating: 5,
      publicAuthorName: 'Maya K.',
      comment: 'Clear explanations and careful aftercare.',
    },
    {
      id: 1002,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 1,
      doctor: 601,
      reviewDate: '2026-01-08T12:30:00.000Z',
      starRating: 5,
      comment: 'Clean facility and good communication.',
    },
    {
      id: 1003,
      status: 'pending',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 1,
      doctor: 601,
      reviewDate: '2026-01-06T12:30:00.000Z',
      starRating: 1,
      comment: 'Pending review should not appear.',
    },
    {
      id: 1005,
      status: 'rejected',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 1,
      doctor: 601,
      reviewDate: '2026-01-04T12:30:00.000Z',
      starRating: 1,
      comment: 'Rejected review should not appear.',
    },
    {
      id: 1004,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 1,
      doctor: 602,
      reviewDate: '2026-01-05T10:00:00.000Z',
      starRating: 4,
      comment: 'The treatment plan matched what was discussed.',
    },
  ],
  reviewResponses: [
    {
      id: 1101,
      review: 1001,
      publishedResponse: {
        body: 'Thank you for the review. We are glad the explanations and aftercare were helpful.',
        approvedAt: '2026-01-13T10:00:00.000Z',
        isBlocked: false,
      },
      updatedAt: '2026-02-01T10:00:00.000Z',
    },
    {
      id: 1102,
      review: 1002,
      publishedResponse: {
        body: 'This blocked response must not reach the public clinic detail.',
        approvedAt: '2026-01-14T10:00:00.000Z',
        isBlocked: true,
      },
      updatedAt: '2026-01-14T10:00:00.000Z',
    },
  ],
  accreditation: [
    { id: 801, name: 'ISO 9001' },
    { id: 802, name: 'JCI' },
  ],
  cities: [{ id: 501, name: 'Berlin' }],
}

function matchesClause(doc: Record<string, unknown>, clause: Record<string, unknown>): boolean {
  return Object.entries(clause).every(([field, rule]) => {
    if (field === 'and' && Array.isArray(rule)) {
      return rule.every((inner) => matchesClause(doc, inner as Record<string, unknown>))
    }
    if (field === 'or' && Array.isArray(rule)) {
      return rule.some((inner) => matchesClause(doc, inner as Record<string, unknown>))
    }

    if (!rule || typeof rule !== 'object') return true

    const sourceValue = field.split('.').reduce<unknown>((value, segment) => {
      if (!value || typeof value !== 'object') return undefined
      return (value as Record<string, unknown>)[segment]
    }, doc)
    const relationValue =
      sourceValue && typeof sourceValue === 'object' && 'id' in sourceValue
        ? (sourceValue as { id?: unknown }).id
        : sourceValue

    if ('equals' in rule) {
      return relationValue === (rule as { equals?: unknown }).equals
    }

    if ('contains' in rule && typeof rule.contains === 'string') {
      return typeof relationValue === 'string' && relationValue.toLowerCase().includes(rule.contains.toLowerCase())
    }

    if ('in' in rule) {
      const options = (rule as { in?: unknown }).in
      return Array.isArray(options) ? options.includes(relationValue) : false
    }

    if ('exists' in rule) {
      return (sourceValue !== null && sourceValue !== undefined) === (rule as { exists?: unknown }).exists
    }

    if ('not_equals' in rule) {
      return relationValue !== (rule as { not_equals?: unknown }).not_equals
    }

    return true
  })
}

function createMockPayload(data: MockData, findCalls: FindCall[] = []): Payload {
  return {
    find: async (args: {
      collection: keyof MockData
      locale?: string
      fallbackLocale?: false
      page?: number
      limit?: number
      select?: Record<string, unknown>
      sort?: string
      where?: Record<string, unknown>
      overrideAccess?: boolean
      pagination?: boolean
    }) => {
      findCalls.push({
        collection: args.collection,
        overrideAccess: args.overrideAccess,
        select: args.select,
        locale: args.locale,
        fallbackLocale: args.fallbackLocale,
      })
      const source = data[args.collection] ?? []

      const accessFiltered =
        args.collection === 'clinics' && !args.overrideAccess
          ? source.filter((doc) => doc.status === 'approved')
          : source

      const whereFiltered = args.where
        ? accessFiltered.filter((doc) => matchesClause(doc, args.where ?? {}))
        : accessFiltered
      const sorted =
        args.sort === '-reviewDate'
          ? [...whereFiltered].sort((a, b) => String(b.reviewDate ?? '').localeCompare(String(a.reviewDate ?? '')))
          : whereFiltered

      const page = args.page ?? 1
      const limit = args.limit ?? (sorted.length || 1)
      const totalDocs = sorted.length
      const totalPages = Math.max(1, Math.ceil(totalDocs / limit))
      const start = (page - 1) * limit
      const docs = args.pagination === false ? sorted : sorted.slice(start, start + limit)

      return {
        docs,
        totalDocs,
        limit,
        page,
        totalPages,
        hasPrevPage: page > 1,
        hasNextPage: page < totalPages,
        prevPage: page > 1 ? page - 1 : null,
        nextPage: page < totalPages ? page + 1 : null,
        pagingCounter: start + 1,
      }
    },
  } as unknown as Payload
}

it('formats catalog-dependent clinic details anew after reading the same warmed public source', async () => {
  const calls: FindCall[] = []
  const published = structuredClone(mockData)
  published.clinicMedia[0]!.alt = '  '
  getPayload.mockResolvedValue(createMockPayload(published, calls))
  const original = messages.website.clinicProfile
  const render = (wording: string) =>
    getCachedPublicClinicDetailServerData(
      'berlin-health-clinic',
      'en',
      createClinicProfileTranslator('en', {
        ...original,
        navigation: { ...original.navigation, home: wording },
        overview: { ...original.overview, mediaAlt: `${wording} {clinic}` },
      }),
    )

  const first = await render('First catalog')
  expect(first?.heroImage.alt).toBe('First catalog Berlin Health Clinic')
  expect(first?.breadcrumbs[0]?.label).toBe('First catalog')
  const callsAfterWarmup = calls.length

  const second = await render('Second catalog')
  expect(second?.heroImage.alt).toBe('Second catalog Berlin Health Clinic')
  expect(second?.breadcrumbs[0]?.label).toBe('Second catalog')
  expect(second?.description).toBe(first?.description)
  expect(callsAfterWarmup).toBeGreaterThan(0)
  expect(calls).toHaveLength(callsAfterWarmup)
})

async function readDirectory(slug: string, filters: Partial<ClinicReviewQuery> = {}, locale: 'de' | 'en' = 'en') {
  const { POST } =
    locale === 'en'
      ? await import('@/app/(frontend)/en/clinics/[slug]/reviews/route')
      : await import('@/app/(frontend)/clinics/[slug]/reviews/route')
  return POST(
    new Request(`https://example.test${locale === 'en' ? '/en' : ''}/clinics/${slug}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        page: 1,
        sort: 'newest',
        query: '',
        doctor: 'all',
        rating: 'all',
        treatment: 'all',
        ...filters,
      }),
    }),
    { params: Promise.resolve({ slug }) },
  )
}

it('rejects invalid review requests and hides unpublished clinic directories', async () => {
  const slug = 'unpublished-review-clinic'
  getPayload.mockResolvedValue(
    createMockPayload({
      ...mockData,
      clinics: [{ ...mockData.clinics[0], status: 'pending', slug }],
    }),
  )
  const invalid = await readDirectory(slug, { page: 0 })
  expect(invalid.status).toBe(400)
  const oversized = await readDirectory(slug, { query: 'x'.repeat(5000) })
  expect(oversized.status).toBe(413)
  const unavailable = await readDirectory(slug)
  expect(unavailable.status).toBe(404)
  expect(unavailable.headers.get('cache-control')).toContain('no-store')
})

it('serves an older published review with its approved response through the clinic directory', async () => {
  const slug = 'clinic-with-older-reviews'
  const recent = Array.from({ length: 18 }, (_, index) => ({
    ...mockData.reviews[1],
    id: 7000 + index,
    treatment: 301,
    reviewDate: `2026-03-${String(20 - index).padStart(2, '0')}T12:00:00.000Z`,
  }))
  getPayload.mockResolvedValue(
    createMockPayload({
      ...mockData,
      clinics: [{ ...mockData.clinics[0], slug }],
      reviews: [...recent, { ...mockData.reviews[0], treatment: 302 }, mockData.reviews[2]!],
    }),
  )
  const response = await readDirectory(slug, { page: 4 })

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.json()).toMatchObject({
    page: 4,
    totalCount: 19,
    items: [
      {
        id: '1001',
        doctor: { id: '601' },
        treatment: { id: '302' },
        response: { body: 'Thank you for the review. We are glad the explanations and aftercare were helpful.' },
      },
    ],
  })
})

it('filters the directory across all pages without revealing a moderated or non-public reference', async () => {
  const slug = 'clinic-with-moderated-reviews'
  const original = { ...mockData.reviews[0], doctor: 602, treatment: 302 }
  getPayload.mockResolvedValue(
    createMockPayload({
      ...mockData,
      clinics: [{ ...mockData.clinics[0], slug }],
      reviews: [
        ...Array.from({ length: 18 }, (_, index) => ({ ...mockData.reviews[1], id: 7000 + index, treatment: 301 })),
        { ...original, id: 9, publicMeasure: 'redaction', publicComment: 'Edited.' },
        { ...original, id: 10, publicMeasure: 'placeholder' },
        { ...original, id: 11, withdrawalState: 'withdrawn' },
        { ...original, id: 12, status: 'pending' },
        { ...original, id: 13, doctor: 603, treatment: 303 },
        { ...original, id: 14, publicMeasure: 'context', publicNotice: 'Public note.' },
      ],
    }),
  )
  const filter = async (doctor: string, treatment: string) =>
    (await readDirectory(slug, { doctor, treatment }, 'de')).json()
  await expect(filter('602', 'all')).resolves.toMatchObject({ totalCount: 1, items: [{ id: '14' }] })
  await expect(filter('all', '302')).resolves.toMatchObject({ totalCount: 1, items: [{ id: '14' }] })
  await expect(filter('603', '303')).resolves.toMatchObject({ totalCount: 0, items: [] })
})

it('searches only the text and notices that moderation made public', async () => {
  const slug = 'clinic-with-redactions'
  const original = { ...mockData.reviews[0], comment: 'Withheld original' }
  getPayload.mockResolvedValue(
    createMockPayload({
      ...mockData,
      clinics: [{ ...mockData.clinics[0], slug }],
      reviews: [
        { ...original, id: 9, publicMeasure: 'redaction', publicComment: 'Patient feedback' },
        { ...original, id: 10, publicMeasure: 'placeholder' },
        { ...original, id: 11, publicMeasure: 'removed' },
        { ...original, id: 12, status: 'pending' },
        {
          ...original,
          id: 13,
          comment: 'Follow-up appointment',
          publicMeasure: 'context',
          publicNotice: 'Correction about the date',
        },
      ],
    }),
  )
  const search = async (query: string) => (await readDirectory(slug, { query })).json()
  await expect(search('Withheld')).resolves.toMatchObject({ totalCount: 0, items: [] })
  await expect(search('feedback')).resolves.toMatchObject({
    totalCount: 1,
    items: [{ id: '9', comment: 'Patient feedback' }],
  })
  await expect(search('correction')).resolves.toMatchObject({ totalCount: 1, items: [{ id: '13' }] })
})

describe('getClinicDetailServerData (contract)', () => {
  it('keeps Wi-Fi and airport transfers independent and omits empty support groups', async () => {
    const load = (visitInformation: NonNullable<Clinic['visitInformation']>) =>
      getClinicDetailServerData(
        createMockPayload({
          ...mockData,
          clinics: [{ ...mockData.clinics[0], visitInformation }],
        }),
        'berlin-health-clinic',
        { draft: false, locale: 'en' },
      )

    const wifi = await load({
      facilities: { attributes: ['wifi'] },
      arrival: { airportTransfer: false, transferConditions: 'Old transfer', directions: '  ' },
      internationalCare: { interpretationAvailable: false, interpretationLanguages: ['arabic'], supportNotes: '  ' },
    })
    expect(wifi?.facilities).toHaveLength(1)
    expect(wifi?.arrival).toBeUndefined()
    expect(wifi?.internationalCare).toBeUndefined()

    const transfer = await load({
      arrival: { airportTransfer: true, transferConditions: 'Reserve ahead', airportTravelMinutes: 0 },
      internationalCare: { writtenPlanLanguages: ['french'] },
    })
    expect(transfer?.facilities).toBeUndefined()
    expect(transfer?.arrival?.map((row) => row.value)).toEqual([expect.stringContaining('0'), 'Reserve ahead'])
    expect(transfer?.internationalCare?.map((row) => row.value)).toEqual(['French'])
  })

  it('sends one page of published reviews with the clinic total and preserves earlier public pairs', async () => {
    const reviews = Array.from({ length: 19 }, (_, index) => ({
      ...mockData.reviews[0],
      id: 7000 + index,
      doctor: index === 18 ? 602 : 601,
      treatment: index === 18 ? 302 : 301,
      reviewDate: `2026-03-${String(20 - index).padStart(2, '0')}T12:00:00.000Z`,
    }))
    const result = await getClinicDetailServerData(
      createMockPayload({
        ...mockData,
        reviews: [
          ...reviews,
          { ...reviews[0], id: 7020, treatment: 302, publicMeasure: 'redaction', publicComment: 'Public.' },
          { ...reviews[0], id: 7021, treatment: 302, publicMeasure: 'placeholder' },
          { ...reviews[0], id: 7022, treatment: 302, status: 'pending' },
          { ...reviews[0], id: 7023, treatment: 302, clinic: 2 },
        ],
      }),
      'berlin-health-clinic',
      { draft: false, locale: 'en' },
    )

    expect(result?.reviews.totalCount).toBe(21)
    expect(result?.reviews.items).toHaveLength(6)
    expect(result?.reviews.hasMore).toBe(true)
    expect(result?.reviews.doctorsByTreatment).toEqual({ '301': ['601'], '302': ['602'] })
  })

  it('associates active clinic offers with their own public doctors', async () => {
    const result = await getClinicDetailServerData(
      createMockPayload({
        ...mockData,
        doctors: [...mockData.doctors, { id: 604, active: true, clinic: 2 }],
        doctortreatments: [
          { doctor: 601, treatment: 301, updatedAt: '2026-01-18T10:00:00.000Z' },
          { doctor: 602, treatment: 301, updatedAt: '2026-01-17T10:00:00.000Z' },
          { doctor: 603, treatment: 301, updatedAt: '2026-01-19T10:00:00.000Z' },
          { doctor: 604, treatment: 302, updatedAt: '2026-01-20T10:00:00.000Z' },
          { doctor: 601, treatment: 303, updatedAt: '2026-01-21T10:00:00.000Z' },
        ],
      }),
      'berlin-health-clinic',
      { draft: false, locale: 'en' },
    )

    expect(result?.treatments.map((entry) => entry.id)).toEqual(['301'])
    expect(result?.treatments.find(({ id }) => id === '301')?.doctorIds).toEqual(['601', '602'])
    expect(result?.doctors.map((entry) => entry.id)).toEqual(['601', '602'])
    expect(result?.freshness.updatedAt).toBe('2026-01-18T10:00:00.000Z')
    expect(result?.freshness.sourceCollections).toContain('doctortreatments')
  })

  it('publishes a complete opening week using local times and explicit closed days', async () => {
    const weekday = { isClosed: false, opensAt: ' 09:30 ', closesAt: '17:45' }
    const closed = { isClosed: true, opensAt: null, closesAt: null }
    const clinic = {
      ...mockData.clinics[0],
      openingHours: {
        monday: weekday,
        tuesday: weekday,
        wednesday: weekday,
        thursday: weekday,
        friday: weekday,
        saturday: closed,
        sunday: closed,
      },
    }
    const load = (openingHours: unknown) =>
      getClinicDetailServerData(
        createMockPayload({ ...mockData, clinics: [{ ...clinic, openingHours }] }),
        'berlin-health-clinic',
        { draft: false, locale: 'de' },
      )

    const result = await load(clinic.openingHours)
    expect(result?.openingHours).toEqual({
      monday: { isClosed: false, opensAt: '09:30', closesAt: '17:45' },
      tuesday: { isClosed: false, opensAt: '09:30', closesAt: '17:45' },
      wednesday: { isClosed: false, opensAt: '09:30', closesAt: '17:45' },
      thursday: { isClosed: false, opensAt: '09:30', closesAt: '17:45' },
      friday: { isClosed: false, opensAt: '09:30', closesAt: '17:45' },
      saturday: { isClosed: true },
      sunday: { isClosed: true },
    })
    expect((await load({ monday: weekday }))?.openingHours).toBeUndefined()
    expect((await load({}))?.openingHours).toBeUndefined()
  })

  it('publishes review references only for active clinic options and keeps a zero treatment estimate', async () => {
    const source = mockData.reviews[0]
    const result = await getClinicDetailServerData(
      createMockPayload({
        ...mockData,
        clinictreatments: [{ ...mockData.clinictreatments[0], price: 0 }, ...mockData.clinictreatments.slice(1)],
        reviews: [
          { ...source, doctor: 601, treatment: 301 },
          {
            ...source,
            id: 1002,
            doctor: { id: 603, fullName: 'Inactive historical doctor' },
            treatment: { id: 303, name: 'Inactive historical treatment' },
          },
          { ...source, id: 1003, doctor: 602, treatment: 302, publicMeasure: 'placeholder' },
          {
            ...source,
            id: 1004,
            doctor: 602,
            treatment: 302,
            publicMeasure: 'redaction',
            publicComment: 'Public text after moderation.',
          },
        ],
      }),
      'berlin-health-clinic',
      { draft: false, locale: 'en' },
    )

    expect(result?.treatments.find((treatment) => treatment.id === '301')?.priceFrom).toBe(0)
    const reviews = result?.reviews.items
    expect(reviews?.find((review) => review.id === '1001')).toMatchObject({
      kind: 'text',
      doctor: { id: '601' },
      treatment: { id: '301' },
    })
    const historical = reviews?.find((review) => review.id === '1002')
    const placeholder = reviews?.find((review) => review.id === '1003')
    expect(historical?.kind).toBe('text')
    expect(placeholder?.kind).toBe('placeholder')
    const redacted = reviews?.find((review) => review.id === '1004')
    expect(redacted).toMatchObject({ kind: 'text', comment: 'Public text after moderation.' })
    for (const review of [historical, placeholder, redacted]) {
      expect(review).not.toHaveProperty('doctor')
      expect(review).not.toHaveProperty('treatment')
    }
  })

  it('defines canonical public Data Cache tags for clinic detail reads', () => {
    expect(buildClinicDetailIdentityCacheTags('berlin-health-clinic')).toEqual([
      'slug:clinics:berlin-health-clinic',
      'surface:clinic-detail',
    ])
    expect(buildClinicDetailDataCacheTags({ id: 1, slug: 'berlin-health-clinic' })).toEqual([
      'entity:clinics:1',
      'slug:clinics:berlin-health-clinic',
      'surface:clinic-detail',
      'surface:clinic-detail:1',
      'collection:clinictreatments',
      'collection:doctors',
      'collection:doctorspecialties',
      'collection:doctortreatments',
      'collection:treatments',
      'collection:medical-specialties',
      'collection:reviews',
      'collection:reviewResponses',
      'collection:accreditation',
      'collection:cities',
      'collection:countries',
    ])
  })

  it('serves the German editorial overview and picture text without reading unpublished images', async () => {
    const profileData: MockData = {
      ...mockData,
      clinics: [{ ...mockData.clinics[0], localizedDescription: lexicalText('Kinderkardiologie für Familien') }],
      clinicMedia: [
        {
          ...mockData.clinicMedia[0],
          localizedAlt: 'Eingang zur Ambulanz',
          localizedCaption: lexicalText('Zugang zum Hof'),
        },
        ...mockData.clinicMedia.slice(1),
      ],
    }
    const result = await getClinicDetailServerData(createMockPayload(profileData), 'berlin-health-clinic', {
      draft: false,
      locale: 'de',
    })

    expect(result?.description).toBe('Kinderkardiologie für Familien')
    expect(result?.galleryImages).toEqual([
      {
        id: '100',
        src: '/api/clinicMedia/file/clinic-hero.jpg',
        alt: 'Eingang zur Ambulanz',
        caption: 'Zugang zum Hof',
      },
    ])
    expect(result?.trust.languages).toEqual(expect.arrayContaining(['Englisch', 'Deutsch', 'Türkisch']))
  })

  it('leaves the clinic introduction empty when its German description is missing', async () => {
    const result = await getClinicDetailServerData(createMockPayload(mockData), 'berlin-health-clinic', {
      draft: false,
      locale: 'de',
    })

    expect(result?.description).toBe('')
  })

  it('exposes the localized city used in the clinic address as a separate location value', async () => {
    const localizedData: MockData = {
      ...mockData,
      cities: [{ id: 501, name: 'Berlin', displayName: '  Teststadt  ' }],
    }
    const result = await getClinicDetailServerData(createMockPayload(localizedData), 'berlin-health-clinic', {
      draft: false,
      locale: 'de',
    })

    expect(result?.location).toMatchObject({
      city: 'Teststadt',
      fullAddress: 'Lichtenberger Strasse 24, 10179 Teststadt, Germany',
    })
  })

  it('projects translated offerings and doctor facts for the requested clinic language', async () => {
    const localizedData: MockData = {
      ...mockData,
      clinictreatments: [
        {
          ...mockData.clinictreatments[0],
          treatment: {
            id: 301,
            name: 'Routine Checkup',
            displayName: 'Vorsorgeuntersuchung',
            medicalSpecialty: { id: 401, name: 'Pediatrics', displayName: 'Kinderheilkunde' },
          },
        },
        ...mockData.clinictreatments.slice(1),
      ],
      doctors: [{ ...mockData.doctors[0], localizedBiography: 'Schwerpunkt Herzgesundheit im Kindesalter.' }],
      doctorspecialties: [
        {
          ...mockData.doctorspecialties[0],
          medicalSpecialty: { id: 411, name: 'Pediatric Cardiology', displayName: 'Kinderkardiologie' },
        },
        ...mockData.doctorspecialties.slice(1),
      ],
      doctorMedia: [{ ...mockData.doctorMedia[0], localizedAlt: 'Ärztin vor dem Untersuchungszimmer' }],
    }
    const result = await getClinicDetailServerData(createMockPayload(localizedData), 'berlin-health-clinic', {
      draft: false,
      locale: 'de',
    })

    expect(result?.treatments[0]).toMatchObject({
      id: '301',
      name: 'Vorsorgeuntersuchung',
      priceFrom: 120,
      category: 'Kinderheilkunde',
      specialtyId: 401,
      comparisonLink: { href: '/listing-comparison?treatment=301' },
    })
    expect(result?.doctors[0]).toMatchObject({
      id: '601',
      specialty: 'Kinderkardiologie',
      description: 'Schwerpunkt Herzgesundheit im Kindesalter.',
      qualifications: ['MD', 'FAAP'],
      languages: ['Englisch', 'Spanisch'],
      image: { alt: 'Ärztin vor dem Untersuchungszimmer', src: '/api/doctorMedia/file/doctor-amelia.jpg' },
    })
  })

  it('translates matching qualification descriptions without changing or reordering credentials', async () => {
    const calls: FindCall[] = []
    const data: MockData = {
      ...mockData,
      doctors: [
        {
          ...mockData.doctors[0],
          qualifications: [
            'MD',
            'Special training',
            'FAAP',
            'MSc Implant Dentistry',
            'MD, PhD',
            'Dr. med.',
            'MBBS',
            'MSc',
            'M.Sc.',
          ],
          qualificationTranslations: [
            { original: 'MD', label: 'Doktor' },
            { original: 'MD, PhD', label: 'Doktortitel' },
            { original: 'Dr. med.', label: 'Arzt' },
            { original: 'MBBS', label: 'Medizinstudium' },
            { original: 'MSc Implant Dentistry', label: 'Master' },
            { original: 'MSc', label: 'Master' },
            { original: 'M.Sc.', label: 'Master' },
            { original: 'Previous qualification', label: 'Alte Erklärung' },
            { original: 'Special training', label: 'Zusatzweiterbildung' },
          ],
        },
      ],
    }
    const result = await getClinicDetailServerData(createMockPayload(data, calls), 'berlin-health-clinic', {
      draft: false,
      locale: 'de',
    })
    expect(calls.find(({ collection }) => collection === 'doctors')).toMatchObject({
      locale: 'de',
      fallbackLocale: false,
      select: { qualificationTranslations: true, qualifications: true },
    })
    expect(result?.doctors[0]?.qualifications).toEqual([
      'MD',
      'Zusatzweiterbildung',
      'FAAP',
      'MSc Implant Dentistry',
      'MD, PhD',
      'Dr. med.',
      'MBBS',
      'MSc',
      'M.Sc.',
    ])
  })

  it('maps approved clinic data without loading the disabled gallery', async () => {
    const findCalls: FindCall[] = []
    const payload = createMockPayload(mockData, findCalls)

    const result = await getClinicDetailServerData(payload, 'berlin-health-clinic', {
      draft: false,
      locale: 'en',
    })

    expect(result).not.toBeNull()
    expect(result?.clinicName).toBe('Berlin Health Clinic')
    expect(result?.contactHref).toBe('/en/contact?clinic=berlin-health-clinic&source=clinic-detail')
    expect(result?.breadcrumbs).toEqual([
      expect.objectContaining({ href: '/en' }),
      expect.objectContaining({ href: '/en/listing-comparison' }),
      { label: 'Berlin Health Clinic', href: '/en/clinics/berlin-health-clinic' },
    ])
    expect(result?.heroImage).toEqual({
      src: '/api/clinicMedia/file/clinic-hero.jpg',
      alt: 'Clinic facade',
    })
    expect(result?.galleryImages).toEqual([
      {
        id: '100',
        src: '/api/clinicMedia/file/clinic-hero.jpg',
        alt: 'Clinic facade',
      },
    ])

    expect(result?.trust.reviewCount).toBe(3)
    expect(result?.trust.ratingValue).toBe(4.8)
    expect(result?.reviews.totalCount).toBe(3)
    expect(result?.reviews.items).toHaveLength(3)
    expect(result?.reviews.items[0]).toMatchObject({
      kind: 'text',
      authorName: 'Maya K.',
      comment: 'Clear explanations and careful aftercare.',
      ratingValue: 5,
      response: {
        body: 'Thank you for the review. We are glad the explanations and aftercare were helpful.',
        clinicName: 'Berlin Health Clinic',
        approvedAt: '2026-01-13T10:00:00.000Z',
      },
    })
    expect(result?.reviews.items[1]).not.toHaveProperty('authorName')
    expect(result?.reviews.items[1]).not.toHaveProperty('response')
    const publicReviewText = result?.reviews.items.flatMap((review) => (review.kind === 'text' ? [review.comment] : []))
    expect(publicReviewText).not.toContain('Pending review should not appear.')
    expect(publicReviewText).not.toContain('Rejected review should not appear.')
    expect(result?.trust.accreditations).toContain('ISO 9001')
    expect(result?.trust.languages).toEqual(expect.arrayContaining(['English', 'German']))
    expect(result?.freshness).toMatchObject({
      updatedAt: '2026-01-13T10:00:00.000Z',
      latestPatientReviewAt: '2026-01-12T09:15:00.000Z',
      verificationTier: 'gold',
    })
    expect(result?.freshness.sourceCollections).toEqual(
      expect.arrayContaining(['clinics', 'clinicMedia', 'clinictreatments', 'reviews', 'reviewResponses']),
    )

    expect(result?.location.fullAddress).toBe('Lichtenberger Strasse 24, 10179 Berlin, Germany')
    expect(result?.location.coordinates).toEqual({
      lat: 52.5168332,
      lng: 13.4264519,
    })

    expect(result?.doctors).toHaveLength(2)
    expect(result?.doctors[0]?.specialty).toBe('Pediatric Cardiology')
    expect(result?.doctors[1]?.specialty).toBeUndefined()
    expect(result?.doctors[0]?.reviewCount).toBe(2)
    expect(result?.doctors[0]?.description).toBe(
      'Focused on pediatric cardiology and clear communication.\n\nSpecial interest in family education.',
    )
    expect(result?.doctors[1]?.description).toBeUndefined()
    expect(result?.doctors[0]?.image).toEqual({
      src: '/api/doctorMedia/file/doctor-amelia.jpg',
      alt: 'Professional portrait of Dr. Amelia Carter',
    })
    expect(result?.doctors[1]?.image.src).toBe('/images/placeholders/doctor-male-placeholder.webp')
    expect(result?.treatments[0]?.comparisonLink?.href).toBe('/en/listing-comparison?treatment=301')
    expect(result?.treatments).toHaveLength(2)
    expect(result?.treatments.map((treatment) => treatment.name)).not.toContain('Hidden Treatment')
    expect(result?.treatments[0]?.priceFrom).toBe(120)

    expect(findCalls.some((call) => call.collection === 'clinicGalleryEntries')).toBe(false)
    expect(findCalls.find((call) => call.collection === 'clinics')?.select).toMatchObject({
      galleryEntries: false,
    })
    expect(findCalls.find((call) => call.collection === 'reviews' && call.select?.comment)?.select).toMatchObject({
      status: true,
      withdrawalState: true,
      publicMeasure: true,
      publicComment: true,
      publicNotice: true,
    })
    expect(findCalls.filter((call) => call.collection === 'reviews').every((call) => call.overrideAccess)).toBe(true)
    expect(result).not.toHaveProperty('beforeAfterEntries')
  })

  it('maps every public moderation measure and excludes removed or withdrawn reviews', async () => {
    const moderatedData: MockData = {
      ...mockData,
      reviews: [
        {
          id: 2001,
          status: 'approved',
          publicMeasure: 'none',
          withdrawalState: 'active',
          clinic: 1,
          doctor: 601,
          reviewDate: '2026-02-06T10:00:00.000Z',
          starRating: 5,
          comment: 'Original visible review.',
        },
        {
          id: 2002,
          status: 'approved',
          publicMeasure: 'context',
          publicNotice: 'The clinic supplied additional factual context.',
          withdrawalState: 'active',
          clinic: 1,
          doctor: 601,
          reviewDate: '2026-02-05T10:00:00.000Z',
          starRating: 4,
          comment: 'Context review remains unchanged.\n\nThe original contains two paragraphs.',
        },
        {
          id: 2003,
          status: 'approved',
          publicMeasure: 'redaction',
          publicComment: 'Readable review after narrow removal.',
          publicNotice:
            'Parts of this review were removed to protect legal rights or personal data. The remaining text is unchanged.',
          withdrawalState: 'active',
          clinic: 1,
          doctor: 601,
          reviewDate: '2026-02-04T10:00:00.000Z',
          starRating: 3,
          comment: 'Original text containing private data must never render.',
        },
        {
          id: 2004,
          status: 'approved',
          publicMeasure: 'placeholder',
          publicNotice: 'Caller-controlled placeholder must be ignored.',
          withdrawalState: 'active',
          clinic: 1,
          doctor: 602,
          reviewDate: '2026-02-03T10:00:00.000Z',
          starRating: 2,
          comment: 'Placeholder original text must never render.',
        },
        {
          id: 2005,
          status: 'approved',
          publicMeasure: 'removed',
          withdrawalState: 'active',
          clinic: 1,
          doctor: 602,
          reviewDate: '2026-02-02T10:00:00.000Z',
          starRating: 1,
          comment: 'Removed review must not be counted.',
        },
        {
          id: 2006,
          status: 'approved',
          publicMeasure: 'none',
          withdrawalState: 'withdrawn',
          clinic: 1,
          doctor: 602,
          reviewDate: '2026-02-01T10:00:00.000Z',
          starRating: 1,
          comment: 'Withdrawn review must not be counted.',
        },
      ],
      reviewResponses: [2001, 2002, 2003, 2004].map((review, index) => ({
        id: 2100 + index,
        review,
        publishedResponse: {
          body: `Response ${review}\n\nOriginal reply.`,
          approvedAt: '2026-02-07T10:00:00.000Z',
          isBlocked: false,
        },
      })),
    }

    const result = await getClinicDetailServerData(createMockPayload(moderatedData), 'berlin-health-clinic', {
      draft: false,
      locale: 'en',
    })

    const germanResult = await getClinicDetailServerData(createMockPayload(moderatedData), 'berlin-health-clinic', {
      draft: false,
      locale: 'de',
    })

    expect(result?.reviews.totalCount).toBe(4)
    expect(result?.reviews.items).toHaveLength(4)
    expect(germanResult?.reviews).toEqual(result?.reviews)
    expect(result?.reviews.items[0]).toMatchObject({ kind: 'text', comment: 'Original visible review.' })
    expect(result?.reviews.items[0]).toHaveProperty('response.body', 'Response 2001\n\nOriginal reply.')
    expect(result?.reviews.items[1]).toMatchObject({
      kind: 'text',
      comment: 'Context review remains unchanged.\n\nThe original contains two paragraphs.',
      notice: { kind: 'context', text: 'The clinic supplied additional factual context.' },
    })
    expect(result?.reviews.items[1]).toHaveProperty('response.body', 'Response 2002\n\nOriginal reply.')
    expect(result?.reviews.items[2]).toMatchObject({
      kind: 'text',
      comment: 'Readable review after narrow removal.',
      notice: { kind: 'redaction' },
    })
    expect(result?.reviews.items[2]).toHaveProperty('response.body', 'Response 2003\n\nOriginal reply.')
    expect(result?.reviews.items[3]).toEqual(
      expect.objectContaining({
        kind: 'placeholder',
      }),
    )
    expect(result?.reviews.items[3]).not.toHaveProperty('comment')
    expect(result?.reviews.items[3]).not.toHaveProperty('response')
    expect(result?.reviews.items[3]).not.toHaveProperty('notice')
    expect(JSON.stringify(result?.reviews.items)).not.toContain('Original text containing private data')
    expect(JSON.stringify(result?.reviews.items)).not.toContain('Removed review')
    expect(JSON.stringify(result?.reviews.items)).not.toContain('Withdrawn review')
  })

  it('rejects approved clinic reviews without an aggregate clinic rating', async () => {
    const dataWithoutAverageRating = {
      ...mockData,
      clinics: mockData.clinics.map((clinic) =>
        clinic.id === 1
          ? {
              ...clinic,
              averageRating: null,
            }
          : clinic,
      ),
    }
    const payload = createMockPayload(dataWithoutAverageRating)

    await expect(
      getClinicDetailServerData(payload, 'berlin-health-clinic', {
        draft: false,
        locale: 'en',
      }),
    ).rejects.toThrow('Clinic 1 has approved reviews but no average rating.')
  })

  it('hides non-approved clinics when draft preview is disabled', async () => {
    const payload = createMockPayload(mockData)

    const result = await getClinicDetailServerData(payload, 'hidden-draft-clinic', {
      draft: false,
      locale: 'en',
    })

    expect(result).toBeNull()
  })

  it('allows non-approved clinics in draft preview mode', async () => {
    const payload = createMockPayload(mockData)

    const result = await getClinicDetailServerData(payload, 'hidden-draft-clinic', {
      draft: true,
      locale: 'en',
    })

    expect(result).not.toBeNull()
    expect(result?.clinicSlug).toBe('hidden-draft-clinic')
  })
})
