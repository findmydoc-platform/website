import * as React from 'react'
import { ArrowUpDown } from 'lucide-react'

import { Container } from '@/components/molecules/Container'
import { DisclaimerNotice, type DisclaimerNoticeProps } from '@/components/molecules/DisclaimerNotice'
import { ListingCard, type ListingCardData } from '@/components/organisms/Listing'
import { FeatureHero, type FeatureHeroProps } from '@/components/organisms/Heroes/FeatureHero'
import { TrustQualitySection, type TrustQualitySectionProps } from '@/components/organisms/TrustQualitySection'
import { ListingFiltersJumpBar } from './ListingFiltersJumpBar.client'

type ListingComparisonTrust = TrustQualitySectionProps & {
  disclaimer?: Pick<
    DisclaimerNoticeProps,
    'copy' | 'routeLabel' | 'accessibleLabel' | 'variant' | 'surface' | 'size' | 'title' | 'showVariantLabel'
  >
}

export type ListingComparisonProps = {
  hero: FeatureHeroProps
  locale?: string
  copy?: {
    skipToResults: string
    filtersAndResults: string
    filters: string
    results: string
    resultCount: string
    jumpToFilters: string
  }
  filters: React.ReactNode
  results: ListingCardData[]
  totalResultsCount?: number
  trust?: ListingComparisonTrust | null
  emptyState?: React.ReactNode
  activeFilter?: React.ReactNode
  sortControl?: React.ReactNode
  resultsContext?: React.ReactNode
  resultsFooter?: React.ReactNode
  renderResultCornerAction?: (data: ListingCardData) => React.ReactNode
  resultsRef?: React.Ref<HTMLElement>
  onResultElement?: (id: string | number, element: HTMLElement | null) => void
}

export function ListingComparison({
  hero,
  locale,
  copy,
  filters,
  results,
  totalResultsCount,
  trust,
  emptyState,
  activeFilter,
  sortControl,
  resultsContext,
  resultsFooter,
  renderResultCornerAction,
  onResultElement,
  resultsRef,
}: ListingComparisonProps) {
  const filtersContainerId = 'listing-comparison-filters'
  const visibleCount = results.length
  const totalCount = totalResultsCount ?? visibleCount
  const resultsLabel = totalCount === 1 ? 'Clinic' : 'Clinics'
  const trustDisclaimer = trust?.disclaimer
  const trustSectionProps = trust
    ? {
        title: trust.title,
        subtitle: trust.subtitle,
        stats: trust.stats,
        badges: trust.badges,
        detailsLabel: trust.detailsLabel,
        numberLocale: trust.numberLocale,
        className: trust.className,
      }
    : null

  const defaultHeader = sortControl ? (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-sm text-supporting-foreground" role="status" aria-live="polite" aria-atomic="true">
        {copy?.resultCount ?? `Showing ${visibleCount} of ${totalCount} ${resultsLabel}`}
      </p>
      <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
        {activeFilter}
        <div className="flex max-w-full min-w-0 items-center gap-2">
          <ArrowUpDown className="size-4 shrink-0 text-supporting-foreground" />
          {sortControl}
        </div>
      </div>
    </div>
  ) : null
  return (
    <React.Fragment>
      <a
        href="#clinic-results"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-foreground focus:shadow"
      >
        {copy?.skipToResults ?? 'Skip to results'}
      </a>

      <FeatureHero {...hero} />

      <main>
        <section
          className="@container bg-site-section py-12"
          aria-label={copy?.filtersAndResults ?? 'Clinic filters and results'}
        >
          <Container className="@max-2xs:px-3">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)] lg:items-start">
              <div
                id={filtersContainerId}
                role="region"
                tabIndex={-1}
                className="order-1 min-w-0 scroll-mt-20 focus-visible:outline-2 focus-visible:outline-ring lg:order-1"
                aria-label={copy?.filters ?? 'Filters'}
              >
                {filters}
              </div>

              <section
                id="clinic-results"
                ref={resultsRef}
                className="order-2 min-w-0 space-y-4 lg:order-2"
                aria-label={copy?.results ?? 'Clinic results'}
              >
                {resultsContext}
                {defaultHeader}
                {results.length > 0
                  ? results.map((data) => (
                      <ListingCard
                        key={data.id}
                        data={data}
                        locale={locale}
                        cornerAction={renderResultCornerAction?.(data)}
                        articleRef={onResultElement ? (element) => onResultElement(data.id, element) : undefined}
                      />
                    ))
                  : (emptyState ?? null)}
                {resultsFooter}
                {trustDisclaimer ? (
                  <div className="pt-2">
                    <DisclaimerNotice {...trustDisclaimer} standalone={true} />
                  </div>
                ) : null}
              </section>
            </div>
          </Container>
          <ListingFiltersJumpBar targetId={filtersContainerId} label={copy?.jumpToFilters} />
        </section>

        {trustSectionProps ? <TrustQualitySection {...trustSectionProps} /> : null}
      </main>
    </React.Fragment>
  )
}
