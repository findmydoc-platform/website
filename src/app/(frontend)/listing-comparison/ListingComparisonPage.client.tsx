'use client'

import * as React from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { BadgeCheck, FileText, Hospital, MapPin } from 'lucide-react'

import type { ListingCardData } from '@/components/organisms/Listing'
import { ListingComparison } from '@/components/templates/ListingComparison/Component'
import type { FavoriteClinicActionMessages } from '@/features/favorites/copy'
import { FavoriteClinicAction } from '@/features/favorites/FavoriteClinicAction.client'
import { buildPatientLoginHref } from '@/features/favorites/redirects'
import { useLanguageSwitchRoute } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import type { getListingComparisonPageCopy } from '@/features/listingComparison/copy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { SortControl } from '@/components/molecules/SortControl'
import { Pagination } from '@/components/molecules/Pagination'
import { Breadcrumb } from '@/components/molecules/Breadcrumb'
import {
  LISTING_COMPARISON_PRICE_MAX_DEFAULT,
  LISTING_COMPARISON_PRICE_MIN_DEFAULT,
  type ListingComparisonQueryState,
} from '@/utilities/listingComparison/queryState'
import { normalizePriceBounds, type PriceBounds } from '@/utilities/listingComparison/priceRange'
import { ListingComparisonFilters } from './ListingComparisonFilters.client'
import { useListingComparisonUrlState } from './useListingComparisonUrlState'
import { useListingResultImpressions } from './useListingResultImpressions'
import { useTreatmentSearchHandoff } from './TreatmentSearchHandoff.client'

type ListingComparisonTrustStatInput =
  | {
      label: string
      icon: 'hospital' | 'badgeCheck' | 'mapPin' | 'fileText'
      value: number
      prefix?: string
      suffix?: string
      decimals?: number
      locale?: string
    }
  | {
      label: string
      icon: 'hospital' | 'badgeCheck' | 'mapPin' | 'fileText'
      valueText: string
    }

type ListingFilterOption = {
  value: string
  label: string
  disabled?: boolean
}

type ListingSpecialtyOption = ListingFilterOption & {
  depth: number
  parentValue: string | null
}

type ListingTreatmentOption = ListingFilterOption & {
  plainLabel: string
  searchLabels?: string[]
}

type ListingTreatmentGroup = {
  specialty: ListingSpecialtyOption
  options: ListingTreatmentOption[]
}

type ListingComparisonPagination = {
  page: number
  perPage: number
  totalPages: number
  totalResults: number
  totalAvailableResults: number
}

type ListingComparisonSpecialtyContext = {
  selected: ListingSpecialtyOption[]
  breadcrumbs: Array<{ label: string; href: string }>
}

export type ListingComparisonTrust = {
  title: string
  detailsLabel: string
  subtitle: string
  stats: ListingComparisonTrustStatInput[]
  badges: string[]
  disclaimer?: {
    copy: React.ReactNode
    accessibleLabel?: string
    variant?: 'inline-note' | 'slim-notice-bar' | 'collapsible-disclosure'
    surface?: 'light' | 'muted'
    size?: 'default' | 'compact'
    title?: string
    showVariantLabel?: boolean
  }
}

export type ListingComparisonPageClientProps = {
  copy: ReturnType<typeof getListingComparisonPageCopy>
  locale: UiCopyLocale
  previewRoot?: string
  hero: {
    title: string
    subtitle: string
    features: string[]
    bulletStyle: 'circle' | 'check'
  }
  trust: ListingComparisonTrust | null
  results: ListingCardData[]
  favorites: {
    isPatient: boolean
    favoriteStateByClinicId: Record<string, number>
    messages: FavoriteClinicActionMessages
  }
  filterOptions: {
    cities: ListingFilterOption[]
    waitTimes: Array<{ label: string; minWeeks: number; maxWeeks?: number }>
    specialties: ListingSpecialtyOption[]
    treatments: ListingTreatmentGroup[]
  }
  priceBounds: PriceBounds
  queryState: ListingComparisonQueryState
  pagination: ListingComparisonPagination
  specialtyContext: ListingComparisonSpecialtyContext
}

const iconMap = {
  hospital: Hospital,
  badgeCheck: BadgeCheck,
  mapPin: MapPin,
  fileText: FileText,
} satisfies Record<ListingComparisonTrustStatInput['icon'], React.ComponentType>

export function ListingComparisonPageClient({
  copy,
  locale,
  previewRoot,
  hero,
  trust,
  results,
  favorites,
  filterOptions,
  priceBounds,
  queryState,
  pagination,
  specialtyContext,
}: ListingComparisonPageClientProps) {
  const pathname = usePathname()
  const router = useRouter()
  const searchParams = useSearchParams()
  const currentPath = React.useMemo(() => {
    const query = searchParams.toString()
    return `${pathname}${query ? `?${query}` : ''}`
  }, [pathname, searchParams])
  const publicPath =
    previewRoot && currentPath.startsWith(previewRoot) ? currentPath.slice(previewRoot.length) : currentPath
  const loginHref = React.useMemo(() => buildPatientLoginHref(publicPath, locale), [publicPath, locale])
  const normalizedPriceBounds = React.useMemo(
    () =>
      normalizePriceBounds(priceBounds, {
        min: LISTING_COMPARISON_PRICE_MIN_DEFAULT,
        max: LISTING_COMPARISON_PRICE_MAX_DEFAULT,
      }),
    [priceBounds],
  )
  const {
    sortSelection,
    setSortSelection,
    setFilterDraft,
    filterResetSignature,
    resultViewSignature,
    buildPageHref,
    clearedSpecialtyParams,
    clearSpecialtySelection,
    buildLanguageSwitchHref,
    cancelPendingFilterUpdate,
  } = useListingComparisonUrlState({
    locale,
    previewRoot,
    queryState,
    priceBounds: normalizedPriceBounds,
  })
  const [treatmentSearch, setTreatmentSearch] = React.useState('')
  const { pending, save } = useTreatmentSearchHandoff() ?? {}
  const handoffTreatmentSearch = React.useCallback(
    (href: string) => {
      cancelPendingFilterUpdate()
      save?.(treatmentSearch ? { href, value: treatmentSearch } : null)
    },
    [cancelPendingFilterUpdate, save, treatmentSearch],
  )
  useLanguageSwitchRoute({
    locale,
    targets: {
      de: buildLanguageSwitchHref('de'),
      en: buildLanguageSwitchHref('en'),
    },
    onNavigate: handoffTreatmentSearch,
  })

  React.useLayoutEffect(() => {
    if (!pending || pending.href !== currentPath) return
    setTreatmentSearch(pending.value)
    save?.(null)
  }, [currentPath, pending, save])

  const { observeResults, onResultElement } = useListingResultImpressions(resultViewSignature)

  return (
    <ListingComparison
      hero={hero}
      locale={locale}
      copy={copy.results}
      filters={
        <ListingComparisonFilters
          selectionKey={filterResetSignature}
          messages={copy.filters}
          locale={locale}
          treatmentSearchValue={treatmentSearch}
          onTreatmentSearchChange={setTreatmentSearch}
          cityOptions={filterOptions.cities}
          waitTimeOptions={filterOptions.waitTimes}
          specialtyOptions={filterOptions.specialties}
          treatmentGroups={filterOptions.treatments}
          priceBounds={normalizedPriceBounds}
          initialValues={{
            cities: queryState.cities,
            specialty: queryState.specialties[0] ?? null,
            treatments: queryState.treatments,
            waitTimes: [],
            priceRange: [queryState.priceMin, queryState.priceMax],
            rating: queryState.ratingMin,
          }}
          onChange={(nextFilters) => {
            setFilterDraft({
              cities: nextFilters.cities,
              specialty: nextFilters.specialty,
              treatments: nextFilters.treatments,
              priceRange: nextFilters.priceRange,
              rating: nextFilters.rating,
            })
          }}
        />
      }
      totalResultsCount={pagination.totalResults}
      results={results}
      onResultElement={previewRoot ? undefined : onResultElement}
      resultsRef={previewRoot ? undefined : observeResults}
      renderResultCornerAction={(data) => {
        const clinicId = Number(data.id)
        if (!Number.isFinite(clinicId)) return null

        return (
          <FavoriteClinicAction
            clinicId={clinicId}
            clinicName={data.name}
            locale={locale}
            messages={favorites.messages}
            initialFavoriteId={favorites.favoriteStateByClinicId[String(clinicId)] ?? null}
            isPatient={favorites.isPatient}
            loginHref={loginHref}
            variant="icon"
          />
        )
      }}
      resultsContext={
        specialtyContext.breadcrumbs.length > 0 ? (
          <Breadcrumb label={copy.breadcrumb} items={specialtyContext.breadcrumbs} className="[&_a]:min-w-0" />
        ) : null
      }
      activeFilter={
        copy.specialty ? (
          <form
            method="get"
            noValidate
            className="flex max-w-full min-w-0"
            onSubmit={(event) => {
              event.preventDefault()
              setTreatmentSearch('')
              clearSpecialtySelection()
            }}
          >
            {Array.from(clearedSpecialtyParams, ([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <button
              type="submit"
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-input bg-background px-3 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden max-lg:min-h-11"
              title={copy.specialty.removeLabel}
            >
              <span className="wrap-anywhere">{copy.specialty.chip}</span>
              <span className="sr-only">{copy.specialty.removeTitle}</span>
              <span aria-hidden="true">×</span>
            </button>
          </form>
        ) : null
      }
      sortControl={
        <SortControl
          label={copy.sort.title}
          value={sortSelection}
          onValueChange={setSortSelection}
          options={copy.sort.options}
        />
      }
      emptyState={
        <div
          data-empty-results
          className="rounded-2xl border border-border bg-card p-6 text-sm wrap-anywhere text-supporting-foreground @max-2xs:px-3"
        >
          {copy.empty}
        </div>
      }
      resultsFooter={
        pagination.totalPages > 1 ? (
          <Pagination
            copy={copy.pagination}
            page={pagination.page}
            totalPages={pagination.totalPages}
            getPathForPage={buildPageHref}
            onNavigate={(href) => router.push(href, { scroll: false })}
          />
        ) : null
      }
      trust={
        trust && trust.stats.length >= 3
          ? {
              ...trust,
              numberLocale: locale,
              stats: trust.stats.map((stat) => {
                const Icon = iconMap[stat.icon]

                if ('valueText' in stat) {
                  return {
                    label: stat.label,
                    valueText: stat.valueText,
                    Icon,
                  }
                }

                return {
                  label: stat.label,
                  value: stat.value,
                  prefix: stat.prefix,
                  suffix: stat.suffix,
                  decimals: stat.decimals,
                  locale: stat.locale,
                  Icon,
                }
              }),
            }
          : null
      }
    />
  )
}
