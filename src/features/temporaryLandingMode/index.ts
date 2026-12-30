import { blogArchiveLocaleFromPath } from '@/i18n/blogArchivePath'
import { CLINIC_APPLICATION_PATHS } from '@/i18n/clinicApplicationPath'
import { CONTACT_PATHS } from '@/i18n/contactPath'
import { FRONTEND_PATH_HEADER } from '@/i18n/requestLocale'
import { getManagedLegalPageSlugFromPath } from '@/utilities/legalPages'
import { temporaryLandingLocaleFromPath } from './i18n'

export const TEMPORARY_LANDING_MODE_REQUEST_HEADER = 'x-temporary-landing-mode'
export const PUBLIC_SITE_MODE_REQUEST_HEADER = 'x-public-site-mode'
export const HOLDING_VIEW_REQUEST_HEADER = 'x-holding-view'
export const HOLDING_PLATFORM_VIEW = 'platform'

export const isHoldingPlatformView = (headers: Headers) =>
  headers.get(HOLDING_VIEW_REQUEST_HEADER) === HOLDING_PLATFORM_VIEW

export const readHoldingViewRequestHeader = (headers: Headers): 'standalone' | 'public' | null => {
  const view = headers.get(HOLDING_VIEW_REQUEST_HEADER)
  return view === 'standalone' || view === 'public' ? view : null
}

export const readPublicSiteModeRequestHeader = (headers: Headers): 'full' | 'holding' | null => {
  const mode = headers.get(PUBLIC_SITE_MODE_REQUEST_HEADER)
  return mode === 'full' || mode === 'holding' ? mode : null
}

const TEMPORARY_LANDING_PUBLIC_EXEMPT_PATHS = new Set<string>(Object.values(CONTACT_PATHS))
const TEMPORARY_LANDING_PUBLIC_DISCOVERY_PATHS = new Set([
  '/robots.txt',
  '/pages-sitemap.xml',
  '/posts-sitemap.xml',
  '/llms.txt',
  '/.well-known/llms.txt',
])
const TEMPORARY_LANDING_EXEMPT_PATHS = new Set([
  '/admin',
  CLINIC_APPLICATION_PATHS.en,
  ...TEMPORARY_LANDING_PUBLIC_EXEMPT_PATHS,
])
const TEMPORARY_LANDING_EXEMPT_PREFIXES = new Set(['/admin', '/auth', '/login', '/logout', '/register'])

const normalizePathname = (pathname: string): string => {
  if (!pathname) return '/'
  if (pathname === '/') return pathname

  const prefixed = pathname.startsWith('/') ? pathname : `/${pathname}`
  return prefixed.endsWith('/') ? prefixed.slice(0, -1) : prefixed
}

export const isTemporaryLandingModeRequest = (headers: Headers): boolean => {
  return headers.get(TEMPORARY_LANDING_MODE_REQUEST_HEADER) === '1'
}

export const readTemporaryLandingLocale = (headers: Headers) =>
  isTemporaryLandingModeRequest(headers)
    ? temporaryLandingLocaleFromPath(headers.get(FRONTEND_PATH_HEADER) ?? '/')
    : null

export const isTemporaryLandingModeExemptPath = (pathname: string): boolean => {
  const normalizedPath = normalizePathname(pathname)
  for (const prefix of TEMPORARY_LANDING_EXEMPT_PREFIXES) {
    if (normalizedPath === prefix || normalizedPath.startsWith(`${prefix}/`)) {
      return true
    }
  }

  return TEMPORARY_LANDING_EXEMPT_PATHS.has(normalizedPath) || getManagedLegalPageSlugFromPath(normalizedPath) !== null
}

export const isTemporaryLandingPublicExemptPath = (pathname: string): boolean => {
  const normalizedPath = normalizePathname(pathname)

  if (TEMPORARY_LANDING_PUBLIC_EXEMPT_PATHS.has(normalizedPath) || getManagedLegalPageSlugFromPath(normalizedPath)) {
    return true
  }

  if (TEMPORARY_LANDING_PUBLIC_DISCOVERY_PATHS.has(normalizedPath)) {
    return true
  }

  if (blogArchiveLocaleFromPath(normalizedPath)) {
    return true
  }

  return /^(?:\/en)?\/posts\/[^/]+$/.test(normalizedPath)
}

export const isTemporaryLandingIndexablePath = (pathname: string): boolean => {
  const normalizedPath = normalizePathname(pathname)

  if (TEMPORARY_LANDING_PUBLIC_DISCOVERY_PATHS.has(normalizedPath)) {
    return true
  }

  return (
    temporaryLandingLocaleFromPath(normalizedPath) !== null ||
    blogArchiveLocaleFromPath(normalizedPath) === 'de' ||
    /^(?:\/en)?\/posts\/[^/]+$/.test(normalizedPath)
  )
}

export const isTemporaryLandingPublicDiscoveryPath = (pathname: string): boolean =>
  TEMPORARY_LANDING_PUBLIC_DISCOVERY_PATHS.has(normalizePathname(pathname))

export * from './content'
export * from './i18n'
