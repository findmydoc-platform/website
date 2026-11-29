import type germanMessages from '@findmydoc-platform/ui-copy/de.json'
import { createTranslator } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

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
] as const satisfies ReadonlyArray<keyof typeof germanMessages.website.listingComparison>

export type ListingFilterMessages = Pick<
  typeof germanMessages.website.listingComparison,
  (typeof listingFilterMessageKeys)[number]
>

export const createListingFilterTranslator = (locale: UiCopyLocale, messages: ListingFilterMessages) =>
  createTranslator({ locale, messages: { filters: messages }, namespace: 'filters' })
