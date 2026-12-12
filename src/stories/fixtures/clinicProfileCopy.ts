import germanMessages from '@findmydoc-platform/ui-copy/de.json'
import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { createTranslator } from 'next-intl'

import { createInquiryFormFeedback } from '@/features/inquiryRequest/copy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { createClinicLocationMapCopy, createClinicProfileCopy } from '@/features/clinicDetail/profileCopy'

function fixtureMessages(locale: UiCopyLocale) {
  return (locale === 'de' ? germanMessages : englishMessages).website
}

export function getClinicProfileTranslator(locale: UiCopyLocale) {
  return createClinicProfileTranslator(locale, fixtureMessages(locale).clinicProfile)
}

export function getInquiryFormFeedback(locale: UiCopyLocale) {
  return createInquiryFormFeedback(locale, fixtureMessages(locale).inquiry)
}

export function getClinicProfileCopyInput(locale: UiCopyLocale) {
  const website = fixtureMessages(locale)
  const listing = createTranslator({ locale, messages: { website }, namespace: 'website.listingComparison' })
  const favorites = createTranslator({ locale, messages: { website }, namespace: 'website.savedClinics' })
  const errors = createTranslator({ locale, messages: { website }, namespace: 'website.errors' })
  return {
    overview: website.clinicProfile,
    inquiry: website.inquiry,
    reviewReport: website.inquiry.inbox,
    retry: errors('retry'),
    favoriteControls: {
      save: favorites('save'),
      saved: favorites('saved'),
      saving: favorites('saving'),
      removing: favorites('removing'),
    },
    listing: {
      allSpecialties: listing('allSpecialties'),
      filters: listing('filters'),
      searchTreatments: listing('searchTreatments'),
      highestRated: listing('sortHighestRated'),
      previousPage: listing('previousPage'),
      nextPage: listing('nextPage'),
    },
  }
}

export function getClinicProfileCopy(locale: UiCopyLocale) {
  return createClinicProfileCopy(locale, getClinicProfileCopyInput(locale))
}

export function getClinicReviewsCopy(locale: UiCopyLocale) {
  return getClinicProfileCopy(locale).review
}

export function getClinicLocationMapCopy(
  locale: UiCopyLocale,
  clinic: string,
  isPreview: boolean,
  zoom: number,
  maxZoom: number,
) {
  return createClinicLocationMapCopy(getClinicProfileCopy(locale), clinic, isPreview, zoom, maxZoom)
}
