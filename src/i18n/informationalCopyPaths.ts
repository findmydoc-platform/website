import { sanitizeInternalRedirectPathOrNull } from '@/utilities/routing/sanitizeInternalRedirectPath'

import { BLOG_ARCHIVE_PATHS, blogArchiveLocaleFromPath } from './blogArchivePath'
import { CLINIC_APPLICATION_PATHS } from './clinicApplicationPath'
import { CONTACT_PATHS } from './contactPath'
import { ABOUT_PATHS, CLINIC_PARTNER_PATHS } from './editorialLandingPaths'

export const HOME_PATHS = { de: '/', en: '/en' } as const
export const HOME_COPY_PREVIEW_PATHS = { ...HOME_PATHS, de: '/home' } as const

export const INFORMATIONAL_COPY_PATHS = {
  home: HOME_PATHS,
  about: ABOUT_PATHS,
  contact: CONTACT_PATHS,
  'clinic-partners': CLINIC_PARTNER_PATHS,
  'clinic-application': CLINIC_APPLICATION_PATHS,
  'blog-archive': BLOG_ARCHIVE_PATHS,
} as const

const informationalPages = Object.keys(INFORMATIONAL_COPY_PATHS) as Array<keyof typeof INFORMATIONAL_COPY_PATHS>

export function resolveInformationalCopyPath(pathname: string) {
  const path = pathname === '/' ? pathname : pathname.replace(/\/$/, '')
  for (const page of informationalPages) {
    const routes = INFORMATIONAL_COPY_PATHS[page]
    if (path === routes.de) return { page, locale: 'de' } as const
    if (path === routes.en) return { page, locale: 'en' } as const
  }

  const archiveLocale = blogArchiveLocaleFromPath(path)
  if (archiveLocale) {
    const pageNumber = Number(path.slice(path.lastIndexOf('/') + 1))
    return Number.isSafeInteger(pageNumber) ? { page: 'blog-archive', locale: archiveLocale, pageNumber } : null
  }

  const post = /^(\/en)?\/posts\/([^/]+)$/.exec(path)
  if (!post) return null
  return { page: 'blog-post', locale: post[1] ? 'en' : 'de', slug: post[2] } as const
}

export function informationalCopyLocaleFromPath(path: string) {
  return resolveInformationalCopyPath(path)?.locale ?? null
}

export function informationalCopyHref(href: string, previewRoot?: string) {
  if (!previewRoot || sanitizeInternalRedirectPathOrNull({ nextPath: href }) !== href) return href
  const [path] = href.split(/[?#]/, 1)
  if (!path || !resolveInformationalCopyPath(path)) return href
  return previewRoot + (path === HOME_PATHS.de ? HOME_COPY_PREVIEW_PATHS.de + href.slice(path.length) : href)
}

export function informationalLanguageTargets(targets: { de?: string; en?: string }, previewRoot?: string) {
  if (!previewRoot) return targets
  const { de, en } = targets
  return {
    de: de && informationalCopyHref(de, previewRoot),
    en: en && informationalCopyHref(en, previewRoot),
  }
}
