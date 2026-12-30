import type { getTranslations } from 'next-intl/server'

import type { ListingCardData } from '@/components/organisms/Listing'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import type { ListingComparisonResult } from '@/utilities/listingComparison/serverData/types'
import { SORT_OPTIONS, type SortOption } from '@/utilities/listingComparison/sort'

import { getListingFilterMessages, type ListingComparisonMessages } from './filterCopy'

type ListingComparisonTranslator = Awaited<ReturnType<typeof getTranslations<'website.listingComparison'>>>

const sortLabelKeys = {
  rank: 'sortRank',
  'price-asc': 'sortPriceAscending',
  'price-desc': 'sortPriceDescending',
  'rating-desc': 'sortHighestRated',
  'name-asc': 'sortName',
} as const satisfies Record<SortOption, string>

export function getListingComparisonPageCopy(
  t: ListingComparisonTranslator,
  messages: ListingComparisonMessages,
  values: { visible: number; total: number; specialty?: string },
) {
  return {
    results: {
      skipToResults: t('skipToResults'),
      filtersAndResults: t('filtersAndResults'),
      filters: t('filters'),
      results: t('results'),
      resultCount: t('resultCount', { visible: values.visible, total: values.total }),
      jumpToFilters: t('jumpToFilters'),
    },
    filters: getListingFilterMessages(messages),
    sort: {
      title: t('sort'),
      options: SORT_OPTIONS.map(({ value }) => ({ value, label: t(sortLabelKeys[value]) })),
    },
    pagination: {
      label: t('pagination'),
      next: t('nextPage'),
      previous: t('previousPage'),
      nextLabel: t('nextPageLabel'),
      previousLabel: t('previousPageLabel'),
    },
    breadcrumb: t('breadcrumb'),
    specialty: values.specialty
      ? {
          removeTitle: t('removeSpecialtyTitle'),
          removeLabel: t('removeSpecialty', { specialty: values.specialty }),
          chip: t('specialtyChip', { specialty: values.specialty }),
        }
      : null,
    empty: t('noClinics'),
  }
}

export function formatListingComparisonResults(
  results: ListingComparisonResult[],
  locale: UiCopyLocale,
  t: ListingComparisonTranslator,
  newTabDescription: string,
): ListingCardData[] {
  const formatRating = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const verificationLabels = {
    unverified: t('badgeUnverified'),
    bronze: t('badgeBronze'),
    silver: t('badgeSilver'),
    gold: t('badgeGold'),
  }

  return results.map((result) => ({
    ...result,
    location: result.location || t('unknownLocation'),
    newTabDescription,
    media: { ...result.media, alt: result.media.alt ?? t('clinicImage', { clinic: result.name }) },
    verification: { ...result.verification, label: verificationLabels[result.verification.variant] },
    rating: { ...result.rating, ariaLabel: t('ratingOutOfFive', { rating: formatRating.format(result.rating.value) }) },
    priceFrom: result.priceFrom ? { ...result.priceFrom, label: t('priceFrom') } : undefined,
    actions: {
      details: {
        href: result.actions.details.href,
        label: t('details'),
        ariaLabel: t('detailsFor', { clinic: result.name }),
      },
    },
  }))
}
