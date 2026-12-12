import type germanMessages from '@findmydoc-platform/ui-copy/de.json'
import { createTranslator } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

export type ListingComparisonMessages = typeof germanMessages.website.listingComparison

export const listingFilterMessageKeys = [
  'all',
  'allSpecialties',
  'allSubspecialties',
  'allTreatments',
  'chooseSpecialty',
  'city',
  'clear',
  'clearSearch',
  'eurValue',
  'filters',
  'maximumPrice',
  'medicalSpecialty',
  'minimumPrice',
  'minimumRating',
  'noMatchingTreatments',
  'noScopedTreatments',
  'priceRange',
  'searchTreatments',
  'selected',
  'subspecialty',
  'treatment',
  'waitTime',
] as const satisfies ReadonlyArray<keyof ListingComparisonMessages>

export type ListingFilterMessages = Pick<ListingComparisonMessages, (typeof listingFilterMessageKeys)[number]>

export function getListingFilterMessages(messages: ListingComparisonMessages): ListingFilterMessages {
  return Object.fromEntries(listingFilterMessageKeys.map((key) => [key, messages[key]])) as ListingFilterMessages
}

export const createListingFilterTranslator = (locale: UiCopyLocale, messages: ListingFilterMessages) =>
  createTranslator({ locale, messages: { filters: messages }, namespace: 'filters' })
