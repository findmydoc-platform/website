import type { Payload } from 'payload'

import { randomUUID } from 'node:crypto'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'
import { getTaxonomyDisplayName, getTaxonomySearchLabels } from '@/features/listingComparison/taxonomy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import {
  buildCollectionTag,
  buildSitemapTag,
  buildSurfaceTag,
  LISTING_COMPARISON_COLLECTIONS,
} from '@/utilities/cachePolicy'
import { slugify } from '@/utilities/slugify'
import {
  buildListingComparisonHref,
  LISTING_COMPARISON_PER_PAGE,
  LISTING_COMPARISON_PRICE_MIN_DEFAULT,
  parseListingComparisonQueryState,
  type ListingComparisonRawSearchParams,
  type ListingComparisonQueryState,
  type ParsedListingComparisonQuery,
} from '@/utilities/listingComparison/queryState'
import {
  buildCityFacetOptions,
  buildTreatmentFacetOptions,
  canonicalizeFilterValues,
  toBaseFilterOptions,
  toCityMetaFromDocs,
} from './facets'
import { applyPriceWindow, clamp, compareClinicRows } from './pricing'
import { buildClinicPresentationMeta, buildScopedClinicRows, mapListingCardResults } from './presentation'
import { extractRelationId } from './relations'
import { readListingComparisonCatalog, type ListingComparisonCatalog } from './catalog'
import { countApprovedReviewsByClinic, findAvailableClinicMediaFiles, findListingPageClinics } from './repositories'
import { buildClinicThumbnailDescriptorsByClinicId } from '@/utilities/media/clinicThumbnail'
import {
  buildSpecialtyFilterOptions,
  buildSpecialtyPath,
  buildSpecialtyTree,
  collectDescendantSpecialties,
} from './specialtyScope'
import type { ListingComparisonServerData, SpecialtyMeta, TreatmentMeta } from './types'

const LISTING_COMPARISON_CACHE_KEY_VERSION = '2027-01-01'

class ListingCatalogChanged extends Error {}

type ListingComparisonCacheFacets = Pick<ListingComparisonCatalog, 'cityDocs' | 'specialtyDocs' | 'treatmentDocs'>

export const buildListingComparisonDataCacheTags = (): string[] => [
  buildSurfaceTag('listing-comparison'),
  ...LISTING_COMPARISON_COLLECTIONS.map(buildCollectionTag),
  buildSitemapTag('pages'),
]

export function buildListingComparisonDataCacheKey(state: ParsedListingComparisonQuery['state']): string {
  return JSON.stringify({
    version: LISTING_COMPARISON_CACHE_KEY_VERSION,
    page: state.page,
    sort: state.sort,
    cities: [...state.cities].sort(),
    treatments: [...state.treatments].sort(),
    specialties: [...state.specialties].sort(),
    ratingMin: state.ratingMin,
    priceMin: state.priceMin,
    priceMax: state.priceMax,
  })
}

export function buildListingComparisonResolvedDataCacheKey(
  searchParams: ListingComparisonRawSearchParams = {},
  facets: ListingComparisonCacheFacets,
): string {
  return buildListingComparisonDataCacheKey(resolveListingComparisonQuery(searchParams, facets).state)
}

function resolveListingComparisonQuery(
  searchParams: ListingComparisonRawSearchParams,
  { cityDocs, specialtyDocs, treatmentDocs }: ListingComparisonCacheFacets,
) {
  const parsed = parseListingComparisonQueryState(searchParams)
  const cityMeta = toCityMetaFromDocs(cityDocs)
  const cityOptions = toBaseFilterOptions(cityMeta)

  const specialtiesMeta: SpecialtyMeta[] = specialtyDocs.map((specialty) => ({
    id: specialty.id,
    name: specialty.name,
    displayName: specialty.displayName,
    slug: slugify(specialty.name),
    parentId: extractRelationId(specialty.parentSpecialty),
  }))
  const specialtyOptions = buildSpecialtyFilterOptions(specialtiesMeta)

  const treatmentsMeta: TreatmentMeta[] = treatmentDocs.map((treatment) => ({
    id: treatment.id,
    name: treatment.name,
    displayName: treatment.displayName,
    slug: slugify(treatment.name),
    medicalSpecialtyId: extractRelationId(treatment.medicalSpecialty),
  }))
  const treatmentOptions = toBaseFilterOptions(treatmentsMeta)

  const serviceFilters = resolveServiceFilterValues({
    requestedSpecialtyValues: parsed.state.specialties,
    requestedTreatmentValues: parsed.state.treatments,
    legacyServiceValue: parsed.legacy.service ?? undefined,
    specialtyOptions,
    treatmentOptions,
  })

  const state = {
    ...parsed.state,
    cities: resolveSelectedOptionValues({
      requestedValues: parsed.state.cities,
      legacyFallbackValue: parsed.legacy.location ?? undefined,
      options: cityOptions,
    }),
    treatments: serviceFilters.treatments,
    specialties: serviceFilters.specialties,
  }
  return { state, cityMeta, specialtiesMeta, treatmentsMeta }
}

const getCachedListingComparisonCatalog = cache(
  unstable_cache(
    async () => ({
      catalog: await readListingComparisonCatalog(await getPayload({ config: configPromise })),
      revision: randomUUID(),
    }),
    ['listing-comparison-catalog', LISTING_COMPARISON_CACHE_KEY_VERSION],
    { tags: buildListingComparisonDataCacheTags() },
  ),
)

export async function getCachedListingComparisonFreshness() {
  return (await getCachedListingComparisonCatalog()).catalog.freshness
}

export const getCachedListingComparisonServerData = cache(
  async (
    searchParams: ListingComparisonRawSearchParams = {},
    locale: UiCopyLocale = 'en',
  ): Promise<ListingComparisonServerData> => {
    const { catalog, revision } = await getCachedListingComparisonCatalog()
    const query = resolveListingComparisonQuery(searchParams, catalog)
    const cacheKey = buildListingComparisonDataCacheKey(query.state)

    try {
      return await unstable_cache(
        async () => assembleListingComparison(await getPayload({ config: configPromise }), catalog, query, locale),
        ['listing-comparison-server-data-v4', revision, locale, cacheKey],
        { tags: buildListingComparisonDataCacheTags() },
      )()
    } catch (error) {
      if (!(error instanceof ListingCatalogChanged)) throw error
      return getListingComparisonServerData(await getPayload({ config: configPromise }), searchParams, locale)
    }
  },
)

type FilterOptionValue = {
  value: string
  label: string
}

function resolveServiceFilterValues({
  requestedSpecialtyValues,
  requestedTreatmentValues,
  legacyServiceValue,
  specialtyOptions,
  treatmentOptions,
}: {
  requestedSpecialtyValues: string[]
  requestedTreatmentValues: string[]
  legacyServiceValue?: string
  specialtyOptions: FilterOptionValue[]
  treatmentOptions: FilterOptionValue[]
}): { specialties: string[]; treatments: string[] } {
  const requestedSpecialties = canonicalizeFilterValues(requestedSpecialtyValues, specialtyOptions)
  const requestedSpecialty = resolveSingleSelectedOptionValue(requestedSpecialties)
  const requestedTreatments = canonicalizeFilterValues(requestedTreatmentValues, treatmentOptions)

  if (requestedSpecialty || requestedTreatments.length > 0 || !legacyServiceValue) {
    return {
      specialties: requestedSpecialty ? [requestedSpecialty] : [],
      treatments: requestedTreatments,
    }
  }

  const legacySpecialties = canonicalizeFilterValues([legacyServiceValue], specialtyOptions)
  const legacySpecialty = resolveSingleSelectedOptionValue(legacySpecialties)

  if (legacySpecialty) {
    return {
      specialties: [legacySpecialty],
      treatments: [],
    }
  }

  return {
    specialties: [],
    treatments: canonicalizeFilterValues([legacyServiceValue], treatmentOptions),
  }
}

function resolveSelectedOptionValues({
  requestedValues,
  legacyFallbackValue,
  options,
}: {
  requestedValues: string[]
  legacyFallbackValue?: string
  options: FilterOptionValue[]
}): string[] {
  const selectedValues = canonicalizeFilterValues(requestedValues, options)
  if (selectedValues.length > 0 || !legacyFallbackValue) {
    return selectedValues
  }

  return canonicalizeFilterValues([legacyFallbackValue], options)
}

function resolveSelectedIdsFromOptions(selectedValues: string[], idByValue: Map<string, number>): number[] {
  return selectedValues.map((value) => idByValue.get(value)).filter((id): id is number => typeof id === 'number')
}

function resolveSingleSelectedOptionValue(selectedValues: string[]): string | null {
  const first = selectedValues[0]
  return typeof first === 'string' && first.length > 0 ? first : null
}

export async function getListingComparisonServerData(
  payload: Payload,
  searchParams: ListingComparisonRawSearchParams = {},
  locale: UiCopyLocale = 'en',
): Promise<ListingComparisonServerData> {
  const catalog = await readListingComparisonCatalog(payload)
  return assembleListingComparison(payload, catalog, resolveListingComparisonQuery(searchParams, catalog), locale)
}

async function assembleListingComparison(
  payload: Payload,
  { cityDocs, approvedClinics, metrics, freshness }: ListingComparisonCatalog,
  {
    state: initialQueryState,
    cityMeta,
    specialtiesMeta,
    treatmentsMeta,
  }: ReturnType<typeof resolveListingComparisonQuery>,
  locale: UiCopyLocale,
): Promise<ListingComparisonServerData> {
  const totalAvailableResults = approvedClinics.length
  const {
    cities: selectedCityValues,
    specialties: selectedSpecialtyValues,
    treatments: selectedTreatmentValues,
  } = initialQueryState
  const cityIdByValue = new Map(cityMeta.map((city) => [String(city.id), city.id]))
  const localizedCityMeta = toCityMetaFromDocs(cityDocs, locale)
  const cityMetaById = new Map(localizedCityMeta.map((city) => [city.id, city]))
  const selectedCityIds = new Set(resolveSelectedIdsFromOptions(selectedCityValues, cityIdByValue))

  const localizedSpecialties = specialtiesMeta.map((specialty) => ({
    ...specialty,
    name: getTaxonomyDisplayName(specialty, locale),
  }))
  const specialtyOptions = buildSpecialtyFilterOptions(localizedSpecialties)

  const specialtyById = new Map(localizedSpecialties.map((specialty) => [specialty.id, specialty]))
  const specialtyIdByValue = new Map(specialtiesMeta.map((specialty) => [String(specialty.id), specialty.id]))
  const specialtyOptionByValue = new Map(specialtyOptions.map((specialty) => [specialty.value, specialty]))
  const specialtyTree = buildSpecialtyTree(specialtiesMeta)

  const selectedSpecialtyIds = resolveSelectedIdsFromOptions(selectedSpecialtyValues, specialtyIdByValue)
  const specialtyScope = collectDescendantSpecialties(selectedSpecialtyIds, specialtyTree)

  const treatmentIdByValue = new Map(treatmentsMeta.map((treatment) => [String(treatment.id), treatment.id]))
  const selectedTreatmentIds = resolveSelectedIdsFromOptions(selectedTreatmentValues, treatmentIdByValue)

  const specialtyTreatmentIds = new Set<number>()
  if (specialtyScope.size > 0) {
    treatmentsMeta.forEach((treatment) => {
      if (treatment.medicalSpecialtyId && specialtyScope.has(treatment.medicalSpecialtyId)) {
        specialtyTreatmentIds.add(treatment.id)
      }
    })
  }

  const { ratingMin } = initialQueryState
  const ratingFilteredClinics = approvedClinics.filter(
    (clinic) => ratingMin === null || (clinic.averageRating ?? 0) >= ratingMin,
  )
  const minPriceByTreatmentByClinicId = new Map(
    ratingFilteredClinics.map((clinic) => [clinic.id, new Map(clinic.prices)]),
  )

  let scopedTreatmentIds: Set<number> | null = null
  if (selectedSpecialtyIds.length > 0) {
    scopedTreatmentIds = new Set(specialtyTreatmentIds)
  }
  if (selectedTreatmentIds.length > 0) {
    if (scopedTreatmentIds === null) {
      scopedTreatmentIds = new Set(selectedTreatmentIds)
    } else {
      scopedTreatmentIds = new Set(selectedTreatmentIds.filter((treatmentId) => scopedTreatmentIds?.has(treatmentId)))
    }
  }

  const buildRowsForSelectedCities = (cityIds: Set<number>) =>
    buildScopedClinicRows({
      clinics: ratingFilteredClinics,
      selectedCityIds: cityIds,
      treatmentScope: scopedTreatmentIds,
      minPriceByTreatmentByClinicId,
    })

  const rowsBeforePrice = buildRowsForSelectedCities(selectedCityIds)

  const facetedPriceMax = rowsBeforePrice.reduce((maxValue, row) => {
    if (row.priceFrom === null) return maxValue
    return row.priceFrom > maxValue ? row.priceFrom : maxValue
  }, LISTING_COMPARISON_PRICE_MIN_DEFAULT)

  const priceBounds = {
    min: LISTING_COMPARISON_PRICE_MIN_DEFAULT,
    max: facetedPriceMax,
  }

  const effectivePriceMin = clamp(initialQueryState.priceMin, LISTING_COMPARISON_PRICE_MIN_DEFAULT, priceBounds.max)
  const requestedPriceMax = initialQueryState.priceMax ?? priceBounds.max
  const effectivePriceMax = clamp(Math.max(requestedPriceMax, effectivePriceMin), effectivePriceMin, priceBounds.max)

  const scopedRows = applyPriceWindow(rowsBeforePrice, effectivePriceMin, effectivePriceMax, priceBounds.max)

  const sortedRows = [...scopedRows].sort((left, right) => compareClinicRows(initialQueryState.sort, left, right))

  const totalResults = sortedRows.length
  const totalPages = Math.max(1, Math.ceil(totalResults / LISTING_COMPARISON_PER_PAGE))
  const page = Math.min(Math.max(initialQueryState.page, 1), totalPages)
  const pageStart = (page - 1) * LISTING_COMPARISON_PER_PAGE
  const pageRows = sortedRows.slice(pageStart, pageStart + LISTING_COMPARISON_PER_PAGE)

  const pageIds = pageRows.map(({ clinic }) => clinic.id)
  const [pageClinics, reviewCounts, availableClinicMediaFiles] = await Promise.all([
    findListingPageClinics(payload, pageIds, locale),
    countApprovedReviewsByClinic(payload, pageIds),
    findAvailableClinicMediaFiles(),
  ])
  const byId = new Map(pageClinics.map((clinic) => [clinic.id, clinic]))
  const cards = pageRows.map((row) => {
    const clinic = byId.get(row.clinic.id)
    if (
      !clinic ||
      clinic.name !== row.clinic.name ||
      clinic.averageRating !== row.clinic.averageRating ||
      clinic.verification !== row.clinic.verification ||
      extractRelationId(clinic.address?.city) !== row.cityId
    ) {
      throw new ListingCatalogChanged()
    }
    return { clinic, priceFrom: row.priceFrom, ...buildClinicPresentationMeta(clinic, cityMetaById, locale) }
  })
  const mediaByClinicId = await buildClinicThumbnailDescriptorsByClinicId({ payload, clinics: pageClinics, locale })
  const results = mapListingCardResults(cards, reviewCounts, { availableClinicMediaFiles, mediaByClinicId, locale })

  const cityFacetRows = applyPriceWindow(
    buildRowsForSelectedCities(new Set<number>()),
    effectivePriceMin,
    effectivePriceMax,
    priceBounds.max,
  )

  const cityOptionsWithCounts = buildCityFacetOptions({
    cityOptions: toBaseFilterOptions(localizedCityMeta),
    cityIdByValue,
    selectedCityValues,
    cityFacetRows,
  })

  const treatmentOptionsWithCounts = buildTreatmentFacetOptions({
    treatmentsMeta: treatmentsMeta.map((treatment) => ({
      ...treatment,
      name: getTaxonomyDisplayName(treatment, locale),
      searchLabels: treatment.displayName ? getTaxonomySearchLabels(treatment) : undefined,
    })),
    specialtyOptions,
    selectedTreatmentIds: new Set(selectedTreatmentIds),
    selectedSpecialtyIds,
    specialtyTreatmentIds,
    ratingFilteredClinics,
    selectedCityIds,
    minPriceByTreatmentByClinicId,
    effectivePriceMin,
    effectivePriceMax,
    priceBoundsMax: priceBounds.max,
    selectedTreatmentValues,
  })

  const queryState: ListingComparisonQueryState = {
    page,
    sort: initialQueryState.sort,
    cities: selectedCityValues,
    treatments: selectedTreatmentValues,
    specialties: selectedSpecialtyValues,
    ratingMin: initialQueryState.ratingMin,
    priceMin: effectivePriceMin,
    priceMax: effectivePriceMax,
  }

  const selectedSpecialties = selectedSpecialtyValues
    .map((value) => specialtyOptionByValue.get(value))
    .filter((specialty): specialty is NonNullable<typeof specialty> => Boolean(specialty))

  const selectedSpecialtyPath = buildSpecialtyPath(selectedSpecialtyIds[0] ?? null, specialtyById)
  const specialtyContext = {
    selected: selectedSpecialties,
    breadcrumbs: selectedSpecialtyPath.map((specialty) => ({
      label: specialty.name,
      href: buildListingComparisonHref(
        {
          ...queryState,
          page: 1,
          specialties: [String(specialty.id)],
        },
        { priceMax: priceBounds.max, locale },
      ),
    })),
  }

  return {
    results,
    filterOptions: {
      cities: cityOptionsWithCounts,
      specialties: specialtyOptions,
      treatments: treatmentOptionsWithCounts,
      waitTimes: [],
    },
    priceBounds,
    queryState,
    pagination: {
      page,
      perPage: LISTING_COMPARISON_PER_PAGE,
      totalPages,
      totalResults,
      totalAvailableResults,
    },
    specialtyContext,
    metrics,
    freshness,
  }
}
