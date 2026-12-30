import { publicPairAccess } from '@/features/clinicPairs/eligibility'
import type { Payload, PayloadRequest } from 'payload'
import { describe, expect, it, vi } from 'vitest'

vi.mock('node:fs/promises', () => ({
  default: {
    readdir: async () => {
      throw Object.assign(new Error('No static clinic media fixture directory'), { code: 'ENOENT' })
    },
  },
}))

import {
  buildListingComparisonDataCacheKey,
  buildListingComparisonResolvedDataCacheKey,
  buildListingComparisonDataCacheTags,
} from '@/utilities/listingComparison/serverData/getListingComparisonServerData'
import { getListingComparisonServerData } from '@/utilities/listingComparison/serverData'

type MockCollectionData = {
  doctors?: Array<Record<string, unknown>>
  doctortreatments?: Array<Record<string, unknown>>
  cities: Array<Record<string, unknown>>
  treatments: Array<Record<string, unknown>>
  'medical-specialties': Array<Record<string, unknown>>
  clinics: Array<Record<string, unknown>>
  clinictreatments: Array<Record<string, unknown>>
  reviews: Array<Record<string, unknown>>
  clinicMedia?: Array<Record<string, unknown>>
}

const baseData: MockCollectionData = {
  cities: [
    { id: 10, stableId: 'berlin', name: 'Berlin', updatedAt: '2026-01-13T00:00:00.000Z' },
    { id: 11, stableId: 'munich', name: 'Munich' },
  ],
  treatments: [
    { id: 101, stableId: 'nose', name: 'Nose job', medicalSpecialty: 2 },
    { id: 102, stableId: 'breast', name: 'Breast augmentation', medicalSpecialty: 1 },
    { id: 103, stableId: 'implant', name: 'Dental implant', medicalSpecialty: 3 },
  ],
  'medical-specialties': [
    { id: 1, stableId: 'plastic', name: 'Plastic Surgery', parentSpecialty: null },
    { id: 2, stableId: 'facial', name: 'Facial Surgery', parentSpecialty: 1 },
    { id: 3, stableId: 'dental', name: 'Dental', parentSpecialty: null },
  ],
  clinics: [
    {
      id: 201,
      status: 'approved',
      name: 'Alpha Clinic',
      slug: 'alpha-clinic',
      averageRating: 4.7,
      verification: 'gold',
      coordinates: [13.405, 52.52],
      address: {
        city: { id: 10, name: 'Berlin' },
        country: { id: 20, name: 'Germany' },
      },
      thumbnail: {
        id: 501,
        filename: 'test-clinics-creation-test-thumbnail.png',
        alt: 'Alpha clinic exterior',
      },
      tags: [{ name: 'Premium' }],
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 202,
      status: 'approved',
      name: 'Bravo Clinic',
      slug: 'bravo-clinic',
      averageRating: 4.4,
      verification: 'silver',
      coordinates: [11.575, 48.137],
      address: {
        city: { id: 11, name: 'Munich' },
        country: { id: 20, name: 'Germany' },
      },
      thumbnail: null,
      tags: [{ name: 'Modern' }],
      updatedAt: '2026-01-09T00:00:00.000Z',
    },
    {
      id: 203,
      status: 'approved',
      name: 'Charlie Clinic',
      slug: 'charlie-clinic',
      averageRating: 3.8,
      verification: 'unverified',
      coordinates: null,
      address: {
        city: { id: 10, name: 'Berlin' },
        country: { id: 20, name: 'Germany' },
      },
      thumbnail: null,
      tags: [{ name: 'Dental' }],
      updatedAt: '2026-01-07T00:00:00.000Z',
    },
    {
      id: 204,
      status: 'pending',
      name: 'Draft Clinic',
      slug: 'draft-clinic',
      averageRating: 5,
      verification: 'bronze',
      coordinates: null,
      address: {
        city: { id: 10, name: 'Berlin' },
        country: { id: 20, name: 'Germany' },
      },
      thumbnail: null,
      tags: [{ name: 'Draft' }],
      updatedAt: '2026-01-06T00:00:00.000Z',
    },
  ],
  clinictreatments: [
    { id: 301, active: true, clinic: 201, treatment: 101, price: 5000, updatedAt: '2026-01-11T00:00:00.000Z' },
    { id: 302, active: true, clinic: 201, treatment: 102, price: 7000, updatedAt: '2026-01-08T00:00:00.000Z' },
    { id: 303, active: true, clinic: 202, treatment: 101, price: 5200, updatedAt: '2026-01-07T00:00:00.000Z' },
    { id: 304, active: true, clinic: 202, treatment: 102, price: 6000, updatedAt: '2026-01-06T00:00:00.000Z' },
    { id: 305, active: true, clinic: 203, treatment: 103, price: 2000, updatedAt: '2026-01-05T00:00:00.000Z' },
  ],
  reviews: [
    {
      id: 401,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 201,
      reviewDate: '2026-01-12T00:00:00.000Z',
    },
    {
      id: 402,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 201,
      reviewDate: '2026-01-04T00:00:00.000Z',
    },
    {
      id: 403,
      status: 'pending',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 201,
      reviewDate: '2026-01-20T00:00:00.000Z',
    },
    {
      id: 404,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 202,
      reviewDate: '2026-01-03T00:00:00.000Z',
    },
    {
      id: 405,
      status: 'approved',
      publicMeasure: 'none',
      withdrawalState: 'active',
      clinic: 203,
      reviewDate: '2026-01-02T00:00:00.000Z',
    },
  ],
}

function matchesClause(doc: Record<string, unknown>, clause: Record<string, unknown>): boolean {
  return Object.entries(clause).every(([field, rule]) => {
    if (field === 'and' && Array.isArray(rule)) {
      return rule.every((inner) => matchesClause(doc, inner as Record<string, unknown>))
    }

    if (!rule || typeof rule !== 'object') return true

    const value = doc[field]
    const relationValue = value && typeof value === 'object' && 'id' in value ? (value as { id?: unknown }).id : value

    if ('equals' in rule) {
      return relationValue === (rule as { equals?: unknown }).equals
    }

    if ('in' in rule) {
      const options = (rule as { in?: unknown }).in
      return Array.isArray(options) ? options.includes(relationValue) : false
    }

    return true
  })
}

type MockPayload = Payload & {
  find: ReturnType<typeof vi.fn>
}

function createMockPayload(data: MockCollectionData): MockPayload {
  const find = vi.fn(
    async (args: {
      collection: keyof MockCollectionData
      context?: Record<string, unknown>
      overrideAccess?: boolean
      page?: number
      limit?: number
      sort?: string
      where?: Record<string, unknown>
    }) => {
      if (data.doctors && args.collection === 'clinictreatments' && !args.overrideAccess) {
        await publicPairAccess(
          { payload: { find }, context: args.context } as unknown as PayloadRequest,
          'clinictreatments',
        )
      }
      const source = data[args.collection] ?? []
      const filtered = args.where ? source.filter((doc) => matchesClause(doc, args.where ?? {})) : source
      const sorted =
        args.sort === '-reviewDate'
          ? [...filtered].sort((left, right) =>
              String(right.reviewDate ?? '').localeCompare(String(left.reviewDate ?? '')),
            )
          : filtered

      const page = args.page ?? 1
      const limit = args.limit ?? (sorted.length || 1)
      const totalDocs = sorted.length
      const totalPages = Math.max(1, Math.ceil(totalDocs / limit))
      const start = (page - 1) * limit
      const docs = sorted.slice(start, start + limit)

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
  )

  return {
    find,
  } as unknown as MockPayload
}

describe('getListingComparisonServerData (contract)', () => {
  it.each(['de', 'en'] as const)('shows localized tag names and keeps shared-only tags in %s', async (locale) => {
    const displayName = { de: 'Testplanung', en: 'Test planning' }
    const payload = createMockPayload({
      ...baseData,
      clinics: baseData.clinics.map((clinic) =>
        clinic.id === 201
          ? {
              ...clinic,
              tags: [
                { name: 'Shared', displayName: displayName[locale] },
                { name: 'Fallback' },
                { name: 'Another tag', displayName: displayName[locale] },
              ],
            }
          : clinic,
      ),
    })
    const result = await getListingComparisonServerData(payload, {}, locale)
    expect(result.results.find(({ id }) => id === 201)?.tags).toEqual([displayName[locale], 'Fallback'])
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'clinics', locale, fallbackLocale: false }),
    )
  })

  it.each([
    ['de', 'Klinikeingang', 501],
    ['de', 'Klinikeingang', { id: 501, filename: 'clinic.webp', alt: 'Default entrance' }],
    ['en', 'Clinic entrance', 501],
    ['en', 'Clinic entrance', { id: 501, filename: 'clinic.webp', alt: 'Default entrance' }],
  ] as const)('uses the %s thumbnail description for a relation (%s)', async (locale, localizedAlt, thumbnail) => {
    const payload = createMockPayload({
      ...baseData,
      clinics: baseData.clinics.map((clinic) => (clinic.id === 201 ? { ...clinic, thumbnail } : clinic)),
      clinicMedia: [{ id: 501, filename: 'clinic.webp', alt: 'Default entrance', localizedAlt }],
    })
    const result = await getListingComparisonServerData(payload, {}, locale)
    expect(result.results.find(({ id }) => id === 201)?.media.alt).toBe(localizedAlt)
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'clinicMedia', locale, fallbackLocale: false }),
    )
  })

  it('defines stable public Data Cache keys and canonical listing tags', () => {
    const cacheFacets = {
      cityDocs: baseData.cities,
      treatmentDocs: baseData.treatments,
      specialtyDocs: baseData['medical-specialties'],
    } as unknown as Parameters<typeof buildListingComparisonResolvedDataCacheKey>[1]

    expect(
      buildListingComparisonResolvedDataCacheKey(
        {
          city: ['11', '10', 'unknown-city'],
          treatment: '102,101,unknown-treatment',
          specialty: '2,unknown-specialty',
          sort: 'price-asc',
        },
        cacheFacets,
      ),
    ).toBe(
      buildListingComparisonResolvedDataCacheKey(
        {
          city: '10,11',
          treatment: ['101', '102'],
          specialty: '2',
          sort: 'price-asc',
        },
        cacheFacets,
      ),
    )
    expect(buildListingComparisonResolvedDataCacheKey({ location: 'Berlin' }, cacheFacets)).toBe(
      buildListingComparisonResolvedDataCacheKey({ city: '10' }, cacheFacets),
    )
    expect(buildListingComparisonResolvedDataCacheKey({ service: 'Facial Surgery' }, cacheFacets)).toBe(
      buildListingComparisonResolvedDataCacheKey({ specialty: '2' }, cacheFacets),
    )
    expect(buildListingComparisonResolvedDataCacheKey({ service: 'Nose job' }, cacheFacets)).toBe(
      buildListingComparisonResolvedDataCacheKey({ treatment: '101' }, cacheFacets),
    )
    expect(buildListingComparisonResolvedDataCacheKey({ city: 'unknown-city' }, cacheFacets)).toBe(
      buildListingComparisonResolvedDataCacheKey({}, cacheFacets),
    )
    expect(
      buildListingComparisonDataCacheKey({
        page: 1,
        sort: 'rank',
        cities: ['10'],
        treatments: ['101'],
        specialties: ['2'],
        ratingMin: null,
        priceMin: 0,
        priceMax: null,
      }),
    ).toBe(
      buildListingComparisonResolvedDataCacheKey(
        {
          city: '10',
          treatment: '101',
          specialty: '2',
        },
        cacheFacets,
      ),
    )
    const explicitPriceLimitKey = buildListingComparisonResolvedDataCacheKey({ priceMax: '20000' }, cacheFacets)
    expect(explicitPriceLimitKey).not.toBe(buildListingComparisonResolvedDataCacheKey({}, cacheFacets))
    expect(explicitPriceLimitKey).toBe(buildListingComparisonResolvedDataCacheKey({ budget: '20000' }, cacheFacets))
    expect(buildListingComparisonDataCacheTags()).toEqual([
      'surface:listing-comparison',
      'collection:clinics',
      'collection:clinictreatments',
      'collection:doctors',
      'collection:doctortreatments',
      'collection:reviews',
      'collection:treatments',
      'collection:medical-specialties',
      'collection:cities',
      'collection:countries',
      'collection:tags',
      'surface:sitemap:pages',
    ])
  })

  it.each(['de', 'en'] as const)('leaves the upper price open unless it is requested (%s)', async (locale) => {
    const payload = createMockPayload({
      ...baseData,
      clinictreatments: [
        { id: 301, active: true, clinic: 201, treatment: 101, price: 15000 },
        { id: 303, active: true, clinic: 202, treatment: 101, price: 25000 },
      ],
    })

    const comparison = await getListingComparisonServerData(payload, {}, locale)
    expect(comparison.results.map(({ id }) => id)).toEqual([201, 202, 203])
    expect(comparison.queryState.priceMax).toBe(25000)

    for (const searchParams of [{ priceMax: '20000' }, { budget: '20000' }]) {
      const limited = await getListingComparisonServerData(payload, searchParams, locale)
      expect(limited.results.map(({ id }) => id)).toEqual([201])
      expect(limited.queryState.priceMax).toBe(20000)
    }
  })

  it('includes the assignment change time in listing freshness', async () => {
    const payload = createMockPayload({
      ...baseData,
      doctors: [{ id: 44, clinic: 201, active: true, updatedAt: '2026-03-01T00:00:00.000Z' }],
      doctortreatments: [{ id: 55, doctor: 44, treatment: 101, updatedAt: '2026-03-02T00:00:00.000Z' }],
    })
    const listing = await getListingComparisonServerData(payload, {})
    expect(listing.freshness.updatedAt).toBe('2026-03-02T00:00:00.000Z')
  })

  it('computes specialty-scoped prices, global pagination totals, and clinic review counts', async () => {
    const payload = createMockPayload(baseData)

    const result = await getListingComparisonServerData(payload, {
      specialty: '2',
      sort: 'rank',
    })

    expect(result.priceBounds).toEqual({ min: 0, max: 5200 })
    expect(result.pagination.totalResults).toBe(2)
    expect(result.pagination.totalAvailableResults).toBe(3)
    expect(result.pagination.totalPages).toBe(1)
    expect(result.metrics.verifiedClinics).toBe(2)
    expect(result.metrics.treatmentTypes).toBe(3)
    expect(result.metrics.cities).toBe(2)
    expect(result.metrics.priceEntries).toBe(5)
    expect(result.freshness).toMatchObject({
      updatedAt: '2026-01-13T00:00:00.000Z',
      latestPatientReviewAt: '2026-01-12T00:00:00.000Z',
      sourceCollections: [
        'cities',
        'clinics',
        'clinictreatments',
        'doctors',
        'doctortreatments',
        'medical-specialties',
        'reviews',
        'treatments',
      ],
    })
    expect(
      payload.find.mock.calls
        .map(([args]) => args as { collection?: string; overrideAccess?: boolean })
        .filter((args) => args.collection === 'reviews')
        .every((args) => args.overrideAccess === true),
    ).toBe(true)
    expect(result.queryState.specialties).toEqual(['2'])
    expect(result.results.map((clinic) => clinic.name)).toEqual(['Alpha Clinic', 'Bravo Clinic'])
    expect(result.results[0]?.rating.count).toBe(2)
    expect(result.results[0]?.locationHref).toBe('https://www.google.com/maps?q=52.52%2C13.405')
    expect(result.results[0]?.media).toEqual({
      src: '/api/clinicMedia/file/test-clinics-creation-test-thumbnail.png',
      alt: 'Alpha clinic exterior',
    })
    expect(result.results[0]?.priceFrom?.currency).toBe('EUR')

    const cityLabels = result.filterOptions.cities.map((option) => option.label)
    expect(cityLabels).toContain('Berlin (1)')
    expect(cityLabels).toContain('Munich (1)')

    const facialSpecialty = result.filterOptions.specialties.find((option) => option.value === '2')
    expect(facialSpecialty?.label).toBe('Facial Surgery')
    expect(facialSpecialty?.depth).toBe(1)
    expect(facialSpecialty?.parentValue).toBe('1')

    expect(result.filterOptions.treatments.map((group) => group.specialty.label)).toEqual(['Facial Surgery'])
    expect(result.filterOptions.treatments[0]?.options.map((option) => option.label)).toEqual(['Nose job (2)'])
    expect(result.filterOptions.treatments[0]?.options.map((option) => option.plainLabel)).toEqual(['Nose job'])
    expect(result.specialtyContext.breadcrumbs.map((item) => item.label)).toEqual(['Plastic Surgery', 'Facial Surgery'])
  })

  it('keeps selected zero-count facets while counting each facet against the proper dimension', async () => {
    const payload = createMockPayload(baseData)

    const result = await getListingComparisonServerData(payload, {
      city: '10',
      treatment: '102',
      priceMax: '6500',
    })

    expect(result.pagination.totalResults).toBe(0)
    expect(result.pagination.totalAvailableResults).toBe(3)
    expect(result.metrics.verifiedClinics).toBe(2)
    expect(result.metrics.treatmentTypes).toBe(3)
    expect(result.metrics.cities).toBe(2)
    expect(result.metrics.priceEntries).toBe(5)

    const cityLabels = result.filterOptions.cities.map((option) => option.label)
    expect(cityLabels).toContain('Berlin (0)')
    expect(cityLabels).toContain('Munich (1)')

    const treatmentLabels = result.filterOptions.treatments.flatMap((group) =>
      group.options.map((option) => option.label),
    )
    const treatmentPlainLabels = result.filterOptions.treatments.flatMap((group) =>
      group.options.map((option) => option.plainLabel),
    )
    expect(treatmentLabels).toContain('Breast augmentation (0)')
    expect(treatmentLabels).toContain('Nose job (1)')
    expect(treatmentPlainLabels).toContain('Breast augmentation')
    expect(treatmentPlainLabels).toContain('Nose job')
  })

  it('counts price entries from unique approved clinic-treatment prices only', async () => {
    const payload = createMockPayload({
      ...baseData,
      clinictreatments: [
        ...baseData.clinictreatments,
        { id: 306, active: true, clinic: 201, treatment: 101, price: 5500 },
        { id: 307, active: true, clinic: 202, treatment: 103, price: null },
        { id: 308, active: true, clinic: 204, treatment: 103, price: 1800 },
        { id: 309, active: false, clinic: 201, treatment: 103, price: 1 },
      ],
    })

    const result = await getListingComparisonServerData(payload)

    expect(result.metrics.priceEntries).toBe(5)
    expect(result.metrics.cities).toBe(2)
    expect(result.specialtyContext.breadcrumbs).toEqual([])
  })

  it('counts placeholders but excludes removed and withdrawn reviews from listing totals and freshness', async () => {
    const payload = createMockPayload({
      ...baseData,
      reviews: [
        ...baseData.reviews,
        {
          id: 406,
          status: 'approved',
          publicMeasure: 'placeholder',
          withdrawalState: 'active',
          clinic: 201,
          reviewDate: '2026-01-15T00:00:00.000Z',
        },
        {
          id: 407,
          status: 'approved',
          publicMeasure: 'removed',
          withdrawalState: 'active',
          clinic: 201,
          reviewDate: '2026-01-30T00:00:00.000Z',
        },
        {
          id: 408,
          status: 'approved',
          publicMeasure: 'none',
          withdrawalState: 'withdrawn',
          clinic: 202,
          reviewDate: '2026-01-31T00:00:00.000Z',
        },
      ],
    })

    const result = await getListingComparisonServerData(payload)
    const alpha = result.results.find((clinic) => clinic.name === 'Alpha Clinic')
    const bravo = result.results.find((clinic) => clinic.name === 'Bravo Clinic')

    expect(alpha?.rating.count).toBe(3)
    expect(bravo?.rating.count).toBe(1)
    expect(result.freshness.latestPatientReviewAt).toBe('2026-01-15T00:00:00.000Z')
  })

  it('keeps direct uncached server data calls free of a separate in-process freshness authority', async () => {
    const payload = createMockPayload(baseData)

    await getListingComparisonServerData(payload, { specialty: '2' })
    await getListingComparisonServerData(payload, { city: '10' })

    const catalogCollections = ['cities', 'treatments', 'medical-specialties', 'clinics']
    const catalogCalls = payload.find.mock.calls.filter(([args]) =>
      catalogCollections.includes(String(args.collection)),
    )
    const dynamicCalls = payload.find.mock.calls.filter(([args]) =>
      ['clinictreatments', 'reviews'].includes(String(args.collection)),
    )

    expect(catalogCalls.map(([args]) => args.collection).sort()).toEqual(
      [...catalogCollections, ...catalogCollections].sort(),
    )
    expect(dynamicCalls.length).toBeGreaterThan(2)
  })
})

describe('German and English comparison catalog', () => {
  it('resolves shared filter values and displays the same clinic and taxonomy records in both languages', async () => {
    const data: MockCollectionData = {
      ...baseData,
      cities: baseData.cities.map((record) =>
        record.id === 11 ? { ...record, displayName: { de: 'München', en: 'Munich' } } : record,
      ),
      treatments: baseData.treatments.map((record) =>
        record.id === 101 ? { ...record, displayName: { de: 'Nasenkorrektur', en: 'Rhinoplasty' } } : record,
      ),
      'medical-specialties': baseData['medical-specialties'].map((record) =>
        record.id === 2 ? { ...record, displayName: { de: 'Gesichtschirurgie', en: 'Facial surgery' } } : record,
      ),
      clinics: baseData.clinics.map((record) =>
        record.id === 202
          ? {
              ...record,
              address: { city: { id: 11, name: 'Munich' }, country: { id: 20, name: 'Germany', isoCode: 'DE' } },
            }
          : record,
      ),
    }
    const payload = createMockPayload(data)
    const filters = { location: 'Munich', service: 'Nose job' }

    const german = await getListingComparisonServerData(payload, filters, 'de')
    const english = await getListingComparisonServerData(payload, filters, 'en')

    expect(german.queryState).toEqual(english.queryState)
    expect(german.queryState).toMatchObject({ cities: ['11'], treatments: ['101'] })
    expect(german.results).toMatchObject([{ id: 202, location: 'München, Deutschland' }])
    expect(english.results).toMatchObject([{ id: 202, location: 'Munich, Germany' }])
    expect(german.filterOptions.treatments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          specialty: expect.objectContaining({ value: '2', label: 'Gesichtschirurgie' }),
          options: expect.arrayContaining([expect.objectContaining({ value: '101', plainLabel: 'Nasenkorrektur' })]),
        }),
      ]),
    )
    expect(english.filterOptions.treatments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          specialty: expect.objectContaining({ value: '2', label: 'Facial surgery' }),
          options: expect.arrayContaining([expect.objectContaining({ value: '101', plainLabel: 'Rhinoplasty' })]),
        }),
      ]),
    )
  })
})
