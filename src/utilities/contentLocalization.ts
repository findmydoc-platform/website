import { clinicProfileLocaleFromPath } from '@/i18n/clinicProfilePath'
import { patientInquiriesLocaleFromPath } from '@/i18n/patientInquiriesPath'
import { SAVED_CLINICS_SLUG } from '@/i18n/savedClinicsPath'
import { TURKISH_CLINIC_LANDING_SLUG } from '@/utilities/routing/publicLandingPaths'

type SearchParamValue = string | string[] | null | undefined

export const CONTENT_LOCALES = ['en', 'de'] as const
export const DEFAULT_CONTENT_LOCALE = 'en' as const

export type ContentLocale = (typeof CONTENT_LOCALES)[number]
export type ContentFallbackLocale = ContentLocale | false
export type ContentLocaleContext = {
  locale?: ContentLocale
  fallbackLocale?: ContentFallbackLocale
}
export type ContentLocaleQueryOptions = ContentLocaleContext

const isContentLocale = (value: string): value is ContentLocale => CONTENT_LOCALES.includes(value as ContentLocale)

const getFirstSearchParamValue = (value: SearchParamValue): string | null => {
  if (Array.isArray(value)) {
    return value[0] ?? null
  }

  return typeof value === 'string' ? value : null
}

const getRequestedContentLocale = (value: SearchParamValue): ContentLocale | undefined => {
  const rawValue = getFirstSearchParamValue(value)?.trim().toLowerCase()

  if (!rawValue || !isContentLocale(rawValue) || rawValue === DEFAULT_CONTENT_LOCALE) {
    return undefined
  }

  return rawValue
}

export const resolveContentLocaleContext = (value: SearchParamValue): ContentLocaleContext => {
  const locale = getRequestedContentLocale(value)

  if (!locale) {
    return {}
  }

  return {
    locale,
    fallbackLocale: DEFAULT_CONTENT_LOCALE,
  }
}

export const appendContentLocaleToPath = (path: string, locale?: ContentLocale | null): string => {
  if (!locale || locale === DEFAULT_CONTENT_LOCALE) {
    return path
  }

  const url = new URL(path, 'https://findmydoc.invalid')
  url.searchParams.set('locale', locale)

  return `${url.pathname}${url.search}${url.hash}`
}

const reservedEnglishPageSlugs = new Set([
  'contact',
  'auth/password/reset',
  'listing-comparison',
  'login/patient',
  'posts',
  'logout',
  'register/clinic',
  'register/patient',
])

export function isReservedPageSlug(slug: string, locale: string | undefined): boolean {
  const trimmedSlug = slug.trim()
  let start = 0
  let end = trimmedSlug.length

  while (start < end && trimmedSlug[start] === '/') start++
  while (end > start && trimmedSlug[end - 1] === '/') end--

  const path = trimmedSlug.slice(start, end)
  if (path === 'about' || path === 'partners/clinics' || path === SAVED_CLINICS_SLUG)
    return locale === 'de' || locale === 'en'
  if (locale === 'de' || locale === 'en') {
    const localizedPath = `${locale === 'en' ? '/en' : ''}/${path}`
    if (clinicProfileLocaleFromPath(localizedPath) || patientInquiriesLocaleFromPath(localizedPath)) return true
  }
  if (locale === 'de') return path === TURKISH_CLINIC_LANDING_SLUG || /^en(?:\/|$)/.test(path)
  if (locale === 'en') return /^posts\/(?:[^/]+|page\/[^/]+)$/.test(path) || reservedEnglishPageSlugs.has(path)
  return false
}
