import type germanMessages from '@findmydoc-platform/ui-copy/de.json'
import { createTranslator } from 'next-intl'

import type { UiCopyLocale } from '@/i18n/requestLocale'

type SavedClinicsMessages = typeof germanMessages.website.savedClinics

export const favoriteClinicActionMessageKeys = [
  'clinicRemoved',
  'clinicSaved',
  'remove',
  'removeClinic',
  'removing',
  'removingClinic',
  'save',
  'saveClinic',
  'saved',
  'saving',
  'savingClinic',
  'signInAgain',
  'updateError',
] as const satisfies readonly (keyof SavedClinicsMessages)[]

export const savedClinicsListMessageKeys = [
  ...favoriteClinicActionMessageKeys,
  'account',
  'accountCount',
  'bronze',
  'browse',
  'clinicCount',
  'details',
  'detailsFor',
  'emptyDescription',
  'emptyTitle',
  'gold',
  'listLabel',
  'rating',
  'silver',
  'summaryDescription',
  'summaryTitle',
  'title',
  'unknownLocation',
  'unverified',
] as const satisfies readonly (keyof SavedClinicsMessages)[]

export type FavoriteClinicActionMessages = Pick<SavedClinicsMessages, (typeof favoriteClinicActionMessageKeys)[number]>
export type SavedClinicsListMessages = Pick<SavedClinicsMessages, (typeof savedClinicsListMessageKeys)[number]>

export function pickSavedClinicsMessages<Key extends keyof SavedClinicsMessages>(
  messages: SavedClinicsMessages,
  keys: readonly Key[],
): Pick<SavedClinicsMessages, Key> {
  return Object.fromEntries(keys.map((key) => [key, messages[key]])) as Pick<SavedClinicsMessages, Key>
}

export function createFavoriteClinicActionTranslator(locale: UiCopyLocale, messages: FavoriteClinicActionMessages) {
  return createTranslator({ locale, messages: { savedClinics: messages }, namespace: 'savedClinics' })
}

export function createSavedClinicsListTranslator(locale: UiCopyLocale, messages: SavedClinicsListMessages) {
  return createTranslator({ locale, messages: { savedClinics: messages }, namespace: 'savedClinics' })
}
