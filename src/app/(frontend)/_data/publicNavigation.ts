import type { getPublicChromeCopy } from '@/features/uiCopy/publicChrome'
import type { HoldingLegalLinks } from '@/features/temporaryLandingMode/navigation'
import { isTemporaryLandingPublicExemptPath } from '@/features/temporaryLandingMode'
import { ABOUT_PATHS, CLINIC_PARTNER_PATHS, localizeEditorialHref } from '@/i18n/editorialLandingPaths'
import { publicNavigationPaths } from '@/i18n/publicNavigationPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { getManagedLegalPageSlugFromPath } from '@/utilities/legalPages'
import type { FooterNavGroup, HeaderNavItem } from '@/utilities/normalizeNavItems'

type ChromeCopy = Awaited<ReturnType<typeof getPublicChromeCopy>>
type EditorialNavigation = Partial<Record<'about' | 'clinicPartners', Record<UiCopyLocale, boolean>>>

function resolveFixedDestination(
  href: string,
  locale: UiCopyLocale,
  holding: boolean,
  editorial?: EditorialNavigation,
) {
  const suffixStart = href.search(/[?#]/)
  const path = (suffixStart < 0 ? href : href.slice(0, suffixStart)).replace(/\/$/, '')
  const suffix = suffixStart < 0 ? '' : href.slice(suffixStart)
  const route = Object.entries(publicNavigationPaths).find(([de, { en }]) => de === path || en === path)
  if (!route) return undefined

  const [de, { en }] = route
  const editorialTarget =
    de === ABOUT_PATHS.de ? 'about' : de === CLINIC_PARTNER_PATHS.de ? 'clinicPartners' : undefined
  const published = editorialTarget && editorial?.[editorialTarget]
  if (published && !holding) {
    const target = localizeEditorialHref(
      href,
      editorialTarget === 'about' ? ABOUT_PATHS : CLINIC_PARTNER_PATHS,
      locale,
      published,
    )
    return target ? { ...target, key: de } : null
  }
  const englishAvailable = en && (!holding || isTemporaryLandingPublicExemptPath(en))
  const localized = locale === 'en' && englishAvailable ? en : de
  return { key: de, href: localized + suffix, hrefLang: localized === en || de === '/admin/login' ? 'en' : 'de' }
}

export const resolveAccountHref = (href: string, locale: UiCopyLocale, editorial?: EditorialNavigation) => {
  const target = resolveFixedDestination(href, locale, false, editorial)
  return target === null ? null : (target?.href ?? href)
}

export function localizePublicNavigation({
  headerItems,
  footerGroups,
  locale,
  holding,
  copy,
  legalLinks,
  editorial,
}: {
  headerItems: HeaderNavItem[]
  footerGroups: FooterNavGroup[]
  locale: UiCopyLocale
  holding: boolean
  copy: ChromeCopy
  legalLinks: HoldingLegalLinks
  editorial?: EditorialNavigation
}) {
  function localizeLink<T extends { href?: string; label?: string | null; hrefLang?: string }>(link: T): T | null {
    if (!link.href) return link
    const suffixStart = link.href.search(/[?#]/)
    const path = suffixStart < 0 ? link.href : link.href.slice(0, suffixStart)
    const legalSlug = getManagedLegalPageSlugFromPath(path)
    if (legalSlug) {
      const published = legalLinks[legalSlug]
      if (!published) return null
      const hrefLang = published.href.startsWith('/en/') ? 'en' : 'de'
      const suffixedHref = suffixStart < 0 ? published.href : published.href + link.href.slice(suffixStart)
      return {
        ...link,
        href: suffixedHref,
        hrefLang,
        label: holding
          ? published.label
          : copy.labels[`/${legalSlug}`] + (hrefLang === locale ? '' : ` (${hrefLang.toUpperCase()})`),
      }
    }
    const fixed = resolveFixedDestination(link.href, locale, holding, editorial)
    if (fixed === null) return null
    if (!fixed) return link

    const label = (copy.labels as Record<string, string>)[fixed.key]
    return { ...link, href: fixed.href, hrefLang: fixed.hrefLang, label: label ?? link.label }
  }

  return {
    headerItems: headerItems.flatMap((item) => {
      const subItems = item.subItems?.flatMap((subItem) => localizeLink(subItem) ?? [])
      const localized = localizeLink(item)
      if (!localized && !subItems?.length) return []
      return [{ ...item, ...localized, href: localized?.href, subItems }]
    }),
    footerGroups: footerGroups
      .map((group) => ({
        title: copy.footerGroups[group.title as keyof ChromeCopy['footerGroups']] ?? group.title,
        items: group.items.flatMap((item) => localizeLink(item) ?? []),
      }))
      .filter((group) => group.items.length > 0),
  }
}
