import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { createTranslator } from 'next-intl'
import { SORT_OPTIONS, type SortOption } from '@/utilities/listingComparison/sort'

import { listingFilterMessageKeys, type ListingFilterMessages } from './filterCopy'
import type { UiCopyLocale } from '@/i18n/requestLocale'

function createListingComparisonTranslator(locale: UiCopyLocale) {
  return createTranslator({
    locale,
    messages: {
      listingComparison:
        locale === 'de' ? germanMessages.website.listingComparison : englishMessages.website.listingComparison,
    },
    namespace: 'listingComparison',
  })
}

const translators = {
  de: createListingComparisonTranslator('de'),
  en: createListingComparisonTranslator('en'),
}

export function getListingComparisonTranslator(locale: UiCopyLocale) {
  return translators[locale]
}

export function getListingFilterMessages(locale: UiCopyLocale): ListingFilterMessages {
  const messages =
    locale === 'de' ? germanMessages.website.listingComparison : englishMessages.website.listingComparison
  return Object.fromEntries(listingFilterMessageKeys.map((key) => [key, messages[key]])) as ListingFilterMessages
}

const sortLabelKeys = {
  rank: 'sortRank',
  'price-asc': 'sortPriceAscending',
  'price-desc': 'sortPriceDescending',
  'rating-desc': 'sortHighestRated',
  'name-asc': 'sortName',
} as const satisfies Record<SortOption, string>

export function getListingComparisonPageCopy(
  locale: UiCopyLocale,
  values: { visible: number; total: number; specialty?: string },
) {
  const t = getListingComparisonTranslator(locale)
  return {
    results: {
      skipToResults: t('skipToResults'),
      filtersAndResults: t('filtersAndResults'),
      filters: t('filters'),
      results: t('results'),
      resultCount: t('resultCount', { visible: values.visible, total: values.total }),
      jumpToFilters: t('jumpToFilters'),
    },
    filters: getListingFilterMessages(locale),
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
