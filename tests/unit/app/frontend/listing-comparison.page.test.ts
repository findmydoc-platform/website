import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { createTranslator } from 'next-intl'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ListingComparisonPageClient } from '@/app/(frontend)/listing-comparison/ListingComparisonPage.client'

const routeMocks = vi.hoisted(() => ({
  buildListingComparisonJsonLd: vi.fn(() => [{ '@type': 'ItemList' }]),
  findFavoriteClinicStateRecord: vi.fn(),
  getCachedListingComparisonServerData: vi.fn(),
  getPayload: vi.fn(),
  headers: vi.fn(),
  copyRevision: '',
  jsonLdScriptComponent: vi.fn(() => null),
  listingComparisonPageClient: vi.fn<
    (props: React.ComponentProps<typeof ListingComparisonPageClient>) => React.ReactNode
  >(() => null),
  resolveFavoriteClinicAuthContext: vi.fn(),
}))

vi.mock('@payload-config', () => ({
  default: {},
}))

function selectedMessages(locale: string) {
  const messages = locale === 'en' ? englishMessages : germanMessages
  if (!routeMocks.copyRevision) return messages

  return {
    ...messages,
    website: {
      ...messages.website,
      savedClinics: {
        ...messages.website.savedClinics,
        saveClinic: routeMocks.copyRevision + ' save {clinic}',
        title: routeMocks.copyRevision + ' favorites',
      },
      listingComparison: {
        ...messages.website.listingComparison,
        title: routeMocks.copyRevision + ' comparison',
        searchTreatments: routeMocks.copyRevision + ' treatment search',
        clinicImage: routeMocks.copyRevision + ' image of {clinic}',
        home: routeMocks.copyRevision + ' home',
        clinics: routeMocks.copyRevision + ' clinic directory',
      },
    },
  }
}

vi.mock('next-intl/server', () => ({
  getMessages: async ({ locale }: { locale: string }) => selectedMessages(locale),
  getTranslations: async ({ locale, namespace }: { locale: string; namespace: 'website.listingComparison' }) =>
    createTranslator({ locale, namespace, messages: selectedMessages(locale) }),
}))

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/ui-copy-review/example/revision/listing-comparison',
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams('sort=name-asc'),
}))

vi.mock('next/headers', () => ({
  headers: routeMocks.headers,
}))

vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return {
    ...actual,
    getPayload: routeMocks.getPayload,
  }
})

vi.mock('@/features/favorites/server', () => ({
  findFavoriteClinicStateRecord: routeMocks.findFavoriteClinicStateRecord,
  resolveFavoriteClinicAuthContext: routeMocks.resolveFavoriteClinicAuthContext,
}))

vi.mock('@/utilities/listingComparison/serverData', () => ({
  getCachedListingComparisonServerData: routeMocks.getCachedListingComparisonServerData,
}))

vi.mock('@/app/(frontend)/listing-comparison/ListingComparisonPage.client', () => ({
  ListingComparisonPageClient: routeMocks.listingComparisonPageClient,
}))

vi.mock('@/utilities/structuredData', () => ({
  buildListingComparisonJsonLd: routeMocks.buildListingComparisonJsonLd,
  JsonLdScript: routeMocks.jsonLdScriptComponent,
}))

type ReactNodeLike = React.ReactNode

const findElementByType = (node: ReactNodeLike, type: unknown): React.ReactElement<Record<string, unknown>> | null => {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElementByType(child, type)
      if (match) {
        return match
      }
    }

    return null
  }

  if (!React.isValidElement(node)) {
    return null
  }

  const element = node as React.ReactElement<{ children?: ReactNodeLike }>

  if (element.type === type) {
    return element as React.ReactElement<Record<string, unknown>>
  }

  return findElementByType(element.props.children, type)
}

function buildListingData() {
  return {
    freshness: {
      sourceCollections: [],
    },
    filterOptions: {
      cities: [],
      waitTimes: [],
      specialties: [],
      treatments: [],
    },
    priceBounds: { min: 0, max: 20000 },
    queryState: {
      page: 1,
      sort: 'rank',
      cities: [],
      treatments: [],
      specialties: [],
      ratingMin: null,
      priceMin: 0,
      priceMax: 20000,
    },
    pagination: {
      page: 1,
      perPage: 24,
      totalPages: 1,
      totalResults: 0,
      totalAvailableResults: 0,
    },
    specialtyContext: { selected: [], breadcrumbs: [] },
    results: [],
    metrics: {
      verifiedClinics: 0,
      treatmentTypes: 0,
      cities: 0,
      priceEntries: 0,
    },
  }
}

describe('listing comparison page route metadata', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    routeMocks.listingComparisonPageClient.mockReset()
    routeMocks.copyRevision = ''
    routeMocks.getPayload.mockResolvedValue({})
    routeMocks.getCachedListingComparisonServerData.mockResolvedValue(buildListingData())
    routeMocks.headers.mockResolvedValue(new Headers())
    routeMocks.resolveFavoriteClinicAuthContext.mockResolvedValue({
      isPatient: false,
      patient: null,
    })
  })

  it('uses the newly selected catalog with the same warm comparison data', async () => {
    const { default: renderPage, generateMetadata } = await import('@/app/(frontend)/listing-comparison/page')
    const { generateMetadata: favoritesMetadata } = await import('@/app/(frontend)/patient/favorites/page')
    const data = buildListingData()
    routeMocks.getCachedListingComparisonServerData.mockResolvedValue({
      ...data,
      results: [
        {
          id: 12,
          name: 'Example Clinic',
          location: '',
          media: { src: '/images/placeholders/clinic-placeholder.webp' },
          rating: { value: 4.5, count: 1 },
          verification: { variant: 'unverified' },
          tags: [],
          actions: { details: { href: '/clinics/example-clinic' } },
        },
      ],
    })

    for (const revision of ['First', 'Second']) {
      routeMocks.copyRevision = revision
      await expect(generateMetadata({})).resolves.toMatchObject({ title: revision + ' comparison' })
      await expect(favoritesMetadata()).resolves.toMatchObject({ title: revision + ' favorites | findmydoc' })

      const view = findElementByType(await renderPage({}), routeMocks.listingComparisonPageClient)
      expect(view?.props).toMatchObject({
        hero: { title: revision + ' comparison' },
        copy: { filters: { searchTreatments: revision + ' treatment search' } },
        favorites: { messages: { saveClinic: revision + ' save {clinic}' } },
        specialtyContext: { breadcrumbs: [{ label: revision + ' home' }, { label: revision + ' clinic directory' }] },
        results: [{ id: 12, media: { alt: revision + ' image of Example Clinic' } }],
      })
    }
  })

  it('keeps the canonical base route indexable', async () => {
    const pageModule = await import('@/app/(frontend)/listing-comparison/page')

    await expect(
      pageModule.generateMetadata({
        searchParams: Promise.resolve({}),
      }),
    ).resolves.toMatchObject({
      alternates: { canonical: '/listing-comparison' },
      openGraph: { locale: 'de_DE' },
    })
  })

  it('canonicalizes query variants and marks them noindex, follow', async () => {
    const pageModule = await import('@/app/(frontend)/listing-comparison/page')

    await expect(
      pageModule.generateMetadata({
        searchParams: Promise.resolve({
          city: 'berlin',
        }),
      }),
    ).resolves.toMatchObject({
      alternates: {
        canonical: '/listing-comparison',
      },
      robots: {
        index: false,
        follow: true,
      },
    })
  })

  it.each([
    ['/listing-comparison', () => import('@/app/(frontend)/listing-comparison/page')],
    ['/en/listing-comparison', () => import('@/app/(frontend)/en/listing-comparison/page')],
  ] as const)('publishes reciprocal discovery metadata for %s', async (canonical, loadPage) => {
    const { generateMetadata } = await loadPage()

    const metadata = await generateMetadata({ searchParams: Promise.resolve({}) })
    expect(metadata.robots).toBeUndefined()
    expect(metadata.alternates).toEqual({
      canonical,
      languages: {
        de: '/listing-comparison',
        en: '/en/listing-comparison',
        'x-default': '/listing-comparison',
      },
    })

    const variant = await generateMetadata({ searchParams: Promise.resolve({ city: 'berlin', sort: 'price-asc' }) })
    expect(variant.alternates).toEqual({ canonical })
    expect(variant.robots).toEqual({ index: false, follow: true })
  })

  it('renders canonical listing comparison JSON-LD from listing server data', async () => {
    routeMocks.copyRevision = 'Test'
    const pageModule = await import('@/app/(frontend)/listing-comparison/page')
    const result = await pageModule.default({
      searchParams: Promise.resolve({}),
    })

    expect(routeMocks.buildListingComparisonJsonLd).toHaveBeenCalledWith({
      breadcrumbs: [
        { label: 'Test home', href: '/', hrefLang: 'de' },
        { label: 'Test clinic directory', href: '/listing-comparison' },
      ],
      canonicalPath: '/listing-comparison',
      listName: 'Test comparison',
      clinics: [],
      isCanonicalRoute: true,
    })
    const jsonLdElement = findElementByType(result, routeMocks.jsonLdScriptComponent) as React.ReactElement<{
      data: unknown
    }> | null
    expect(jsonLdElement?.props.data).toEqual([{ '@type': 'ItemList' }])
  })

  it('renders a review-scoped home link without looking up patient identity or favorites', async () => {
    const { ListingComparisonPageClient } = await vi.importActual<
      typeof import('@/app/(frontend)/listing-comparison/ListingComparisonPage.client')
    >('@/app/(frontend)/listing-comparison/ListingComparisonPage.client')
    routeMocks.listingComparisonPageClient.mockImplementation((props) =>
      React.createElement(ListingComparisonPageClient, props),
    )
    const { renderListingComparisonPreview } = await import('@/app/(frontend)/listing-comparison/ListingComparisonPage')
    const result = await renderListingComparisonPreview({
      locale: 'de',
      root: '/ui-copy-review/example/revision',
      searchParams: Promise.resolve({ sort: 'name-asc' }),
    })

    expect(routeMocks.resolveFavoriteClinicAuthContext).not.toHaveBeenCalled()
    expect(routeMocks.findFavoriteClinicStateRecord).not.toHaveBeenCalled()
    expect(routeMocks.buildListingComparisonJsonLd).not.toHaveBeenCalled()
    expect(renderToStaticMarkup(result)).toContain('href="/ui-copy-review/example/revision/home"')
  })

  it('keeps query variant JSON-LD from emitting a discovery ItemList', async () => {
    const pageModule = await import('@/app/(frontend)/listing-comparison/page')

    await pageModule.default({
      searchParams: Promise.resolve({ city: 'berlin' }),
    })

    expect(routeMocks.buildListingComparisonJsonLd).toHaveBeenCalledWith(
      expect.objectContaining({
        isCanonicalRoute: false,
      }),
    )
  })
})
