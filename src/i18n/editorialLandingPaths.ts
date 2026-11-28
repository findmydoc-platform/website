export const ABOUT_PATHS = { de: '/about', en: '/en/about' } as const

export const CLINIC_PARTNER_PATHS = { de: '/partners/clinics', en: '/en/partners/clinics' } as const

export function editorialLandingLocaleFromPath(pathname: string) {
  const path = pathname.replace(/\/$/, '')
  if (path === ABOUT_PATHS.de || path === CLINIC_PARTNER_PATHS.de) return 'de'
  if (path === ABOUT_PATHS.en || path === CLINIC_PARTNER_PATHS.en) return 'en'
  return null
}

export function publishedEditorialDestination(
  paths: Record<'de' | 'en', string>,
  preferred: 'de' | 'en',
  published: Record<'de' | 'en', boolean>,
) {
  const alternative = preferred === 'de' ? 'en' : 'de'
  const locale = published[preferred] ? preferred : published[alternative] ? alternative : null
  return locale ? { href: paths[locale], hrefLang: locale } : null
}

export function localizeEditorialHref(
  href: string,
  paths: Record<'de' | 'en', string>,
  preferred: 'de' | 'en',
  published: Record<'de' | 'en', boolean>,
) {
  const suffixStart = href.search(/[?#]/)
  const pathname = (suffixStart < 0 ? href : href.slice(0, suffixStart)).replace(/\/$/, '')
  if (pathname !== paths.de && pathname !== paths.en) return undefined
  const target = publishedEditorialDestination(paths, preferred, published)
  const suffix = suffixStart < 0 ? '' : href.slice(suffixStart)
  return target ? { ...target, href: target.href + suffix } : null
}
