import { cache } from 'react'

import { localizePublicNavigation, resolveAccountHref } from '@/app/(frontend)/_data/publicNavigation'
import { getHoldingLegalLinks, getPublicHomeDestination } from '@/app/(frontend)/_data/holdingLegalLinks'
import { resolveFrontendLocale } from '@/app/(frontend)/_data/documentLocale'
import { FrontendChrome } from '@/app/(frontend)/FrontendChrome.client'
import { extractSupabaseUserData } from '@/auth/utilities/jwtValidation'
import type { AuthData } from '@/auth/types/authTypes'
import { Footer } from '@/components/templates/Footer/Component'
import { Header } from '@/components/templates/Header/Component'
import {
  PublicAccountMenu,
  type PublicAccountMenuLinks,
  type PublicAccountMenuState,
} from '@/components/templates/Header/PublicAccountMenu'
import { PreviewDataNotice } from '@/components/templates/PreviewDataNotice/Component'
import { getLanguageSwitcherCopy } from '@/features/languageSwitch/copy'
import { HeaderLanguageSwitcher } from '@/features/languageSwitch/HeaderLanguageSwitcher.client'
import { isNonProductionRuntime } from '@/features/runtimePolicy'
import { projectHoldingFooterGroups, projectHoldingHeaderNavItems } from '@/features/temporaryLandingMode/navigation'
import {
  isHoldingPlatformView,
  readHoldingViewRequestHeader,
  readPublicSiteModeRequestHeader,
} from '@/features/temporaryLandingMode'
import { resolveHoldingMode } from '@/features/temporaryLandingMode/resolver'
import { CLINIC_PARTNER_PATHS, publishedEditorialDestination } from '@/i18n/editorialLandingPaths'
import { PATIENT_LOGIN_PATH, PATIENT_LOGOUT_PATH } from '@/i18n/patientAuthPath'
import { getPublicChromeCopy } from '@/features/uiCopy/publicChrome'
import { getPublicBoundaryCopy } from '@/features/uiCopy/publicErrors'
import { personalCopyPreviewRequest, PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { TEAM_COPY_REVIEW_ROOT } from '@/features/uiCopy/review/contract'
import { FRONTEND_PATH_HEADER } from '@/i18n/requestLocale'
import { copyPreviewTarget } from '@/features/uiCopy/usage/registry'
import { PublicErrorCopySnapshot } from './PublicErrorCopyProvider.client'
import { getEditorialLandingLanguages } from '@/utilities/landing/editorialLandingAvailability'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { getServerSideURL } from '@/utilities/getURL'
import { getManagedLegalPageSlugFromPath } from '@/utilities/legalPages'
import { normalizeFooterNavGroups, normalizeHeaderNavItems } from '@/utilities/normalizeNavItems'
import { headers } from 'next/headers'
import type { Footer as FooterType, Header as HeaderType } from '@/payload-types'

const LIVE_PATIENT_ACCOUNT_MENU_LINKS: Partial<PublicAccountMenuLinks> = {
  profile: null,
}

const DEFAULT_ACCOUNT_MENU_STATE: PublicAccountMenuState = { kind: 'guest' }

const buildPatientDisplayName = (firstName?: string, lastName?: string): string =>
  [firstName, lastName].filter(Boolean).join(' ').trim()

function resolvePublicAccountMenuState(authData: AuthData | null, fallbackName: string): PublicAccountMenuState {
  if (!authData || authData.userType !== 'patient') {
    return DEFAULT_ACCOUNT_MENU_STATE
  }

  return {
    displayName: buildPatientDisplayName(authData.firstName, authData.lastName) || authData.userEmail || fallbackName,
    email: authData.userEmail,
    kind: 'patient',
  }
}

function previewLinks(pathname: string, personal: string | null, review: string | null) {
  const personalRoot = personal && personalCopyPreviewRequest(pathname) ? '/ui-copy-preview/' + personal : null
  const root = personalRoot ?? (review ? TEAM_COPY_REVIEW_ROOT + '/' + review : null)
  return (href?: string): string | undefined => {
    if (!root || !href || !href.startsWith('/') || href.startsWith('//')) return href
    const [path] = href.split(/[?#]/, 1)
    if (!path || path === '/' || !copyPreviewTarget(path.split('/').filter(Boolean))) return href
    return root + href
  }
}

const getFrontendChrome = cache(async () => {
  const requestHeaders = await headers()
  const holdingView = readHoldingViewRequestHeader(requestHeaders)
  const requestMode = readPublicSiteModeRequestHeader(requestHeaders)
  const siteOrigin = getServerSideURL()
  const requestHost = requestHeaders.get('host')
  let requestUrl = new URL(siteOrigin)
  if (requestHost) {
    try {
      requestUrl = new URL(`http://${requestHost}`)
    } catch {}
  }
  const resolvedMode = requestMode ?? (await resolveHoldingMode(requestUrl)).mode
  const showSiteChrome = holdingView !== 'standalone'
  if (!showSiteChrome) return null

  const personal = requestHeaders.get(PERSONAL_COPY_PREVIEW_HEADER)
  const review = requestHeaders.get(TEAM_COPY_REVIEW_HEADER)
  const pathname = requestHeaders.get(FRONTEND_PATH_HEADER) ?? '/'
  const previewHref = previewLinks(pathname, personal, review)
  const currentPath = pathname.replace(/\/$/, '')
  const isCurrent = (href?: string) => {
    if (!href?.startsWith('/') || href.startsWith('//')) return false
    return href.split(/[?#]/, 1)[0]?.replace(/\/$/, '') === currentPath
  }
  const platformView = requestMode === 'holding' && isHoldingPlatformView(requestHeaders)
  const [authData, { locale }] = await Promise.all([
    personal || review || platformView ? null : extractSupabaseUserData({ headers: requestHeaders }),
    resolveFrontendLocale(requestHeaders),
  ])
  const isHoldingPublicView = resolvedMode === 'holding' && !platformView && authData?.userType !== 'platform'
  const showPreviewBadge = isNonProductionRuntime(process.env)
  const configuredHeaderLogoSrc = process.env.NEXT_PUBLIC_HEADER_LOGO_SRC?.trim() || undefined
  const configuredFooterLogoSrc = process.env.NEXT_PUBLIC_FOOTER_LOGO_SRC?.trim() || undefined
  const headerLogoSrc = configuredHeaderLogoSrc
  const footerLogoSrc = configuredFooterLogoSrc

  const alternateLocale = locale === 'de' ? 'en' : 'de'
  const [footerGlobal, headerGlobal, legalLinks, home, about, clinicPartners, alternateFooter, alternateHeader, copy] =
    await Promise.all([
      getCachedGlobal('footer', 1, locale)(),
      getCachedGlobal('header', 1, locale)(),
      getHoldingLegalLinks(locale),
      getPublicHomeDestination(locale, isHoldingPublicView),
      isHoldingPublicView ? undefined : getEditorialLandingLanguages('about'),
      isHoldingPublicView ? undefined : getEditorialLandingLanguages('clinicPartners'),
      isHoldingPublicView ? null : getCachedGlobal('footer', 1, alternateLocale)(),
      isHoldingPublicView ? null : getCachedGlobal('header', 1, alternateLocale)(),
      getPublicChromeCopy(locale),
    ])
  const editorial = { about, clinicPartners }
  const accountPartner = clinicPartners
    ? publishedEditorialDestination(CLINIC_PARTNER_PATHS, locale, clinicPartners)
    : null
  const localized = localizePublicNavigation({
    headerItems: normalizeHeaderNavItems(
      headerGlobal as HeaderType | null,
      locale,
      alternateHeader as HeaderType | null,
    ),
    footerGroups: normalizeFooterNavGroups(
      footerGlobal as FooterType | null,
      locale,
      alternateFooter as FooterType | null,
    ),
    locale,
    holding: isHoldingPublicView,
    copy,
    legalLinks,
    editorial,
  })
  const footerGroups = isHoldingPublicView
    ? projectHoldingFooterGroups(localized.footerGroups, siteOrigin)
    : localized.footerGroups
  const headerNavItems = isHoldingPublicView
    ? projectHoldingHeaderNavItems(localized.headerItems, siteOrigin)
    : localized.headerItems
  const accountMenuState = !isHoldingPublicView
    ? resolvePublicAccountMenuState(authData, copy.account.title)
    : DEFAULT_ACCOUNT_MENU_STATE
  const previewAccountHref = (path: string) => {
    const href = resolveAccountHref(path, locale)
    return previewHref(href ?? undefined) ?? href
  }
  const accountMenuLinks: Partial<PublicAccountMenuLinks> = {
    ...LIVE_PATIENT_ACCOUNT_MENU_LINKS,
    clinicPartner: previewHref(accountPartner?.href) ?? null,
    dashboard: previewAccountHref('/patient/inquiries'),
    favorites: resolveAccountHref('/patient/favorites', locale),
    login: previewAccountHref(PATIENT_LOGIN_PATH),
    signOut: resolveAccountHref(PATIENT_LOGOUT_PATH, locale),
    registerPatient: previewAccountHref('/register/patient'),
  }
  return {
    accountMenuLinks,
    accountMenuState,
    accountPartner,
    copy,
    footerGroups: footerGroups.map((group) => ({
      ...group,
      items: group.items.map((item) => {
        const href = previewHref(item.href) ?? item.href
        return href === item.href ? item : { ...item, href, legal: Boolean(getManagedLegalPageSlugFromPath(item.href)) }
      }),
    })),
    footerLogoSrc,
    headerLogoSrc,
    headerNavItems: headerNavItems.map((item) => {
      const href = previewHref(item.href)
      const subItems = item.subItems?.map((link) => {
        const href = previewHref(link.href) ?? link.href
        return { ...link, href, current: isCurrent(href) }
      })
      return {
        ...item,
        href,
        subItems,
        current: subItems?.length ? subItems.some((link) => link.current) : isCurrent(href),
      }
    }),
    home: {
      ...home,
      href: personal || review ? (previewHref(home.href === '/' ? '/home' : home.href) ?? home.href) : home.href,
    },
    isHoldingPublicView,
    locale,
    previewLocale: personal || review ? locale : undefined,
    showPreviewBadge,
  }
})

export async function SiteHeader() {
  const [chrome, boundaryCopy] = await Promise.all([getFrontendChrome(), getPublicBoundaryCopy()])
  if (!chrome) return <PublicErrorCopySnapshot copy={boundaryCopy} />

  const {
    accountMenuLinks,
    accountMenuState,
    accountPartner,
    copy,
    headerLogoSrc,
    headerNavItems,
    home,
    isHoldingPublicView,
    locale,
    previewLocale,
    showPreviewBadge,
  } = chrome
  const languageSwitcherCopy = await getLanguageSwitcherCopy()
  const { openPatient, ...accountCopy } = copy.account

  return (
    <FrontendChrome holdingMode={isHoldingPublicView}>
      <PublicErrorCopySnapshot copy={boundaryCopy} previewLocale={previewLocale} />
      <div className="full-width" lang={locale}>
        <Header
          navItems={headerNavItems}
          navigationCopy={copy.nav}
          homeHref={home.href}
          homeHrefLang={home.hrefLang}
          languageSwitcher={
            <HeaderLanguageSwitcher
              copyByLocale={languageSwitcherCopy}
              fallbackLocale={previewLocale}
              hideWithoutRoute={isHoldingPublicView}
            />
          }
          logoSrc={headerLogoSrc}
          rightActions={
            isHoldingPublicView ? null : (
              <PublicAccountMenu
                clinicPartnerHrefLang={accountPartner?.hrefLang}
                copy={{
                  ...accountCopy,
                  openPatient:
                    accountMenuState.kind === 'patient' ? openPatient(accountMenuState.displayName) : undefined,
                }}
                lang={locale}
                links={accountMenuLinks}
                state={accountMenuState}
              />
            )
          }
          showPreviewBadge={showPreviewBadge}
        />
      </div>
      {showPreviewBadge ? (
        <div className="full-width">
          <PreviewDataNotice {...copy.preview} lang={locale} />
        </div>
      ) : null}
    </FrontendChrome>
  )
}

export async function SiteFooter() {
  const chrome = await getFrontendChrome()
  if (!chrome) return null

  const { copy, footerGroups, footerLogoSrc, isHoldingPublicView, locale, showPreviewBadge } = chrome
  return (
    <FrontendChrome holdingMode={isHoldingPublicView}>
      <div className="full-width" lang={locale}>
        <Footer
          footerGroups={footerGroups}
          copy={copy.footer}
          logoSrc={footerLogoSrc}
          showPreviewBadge={showPreviewBadge}
          holdingMode={isHoldingPublicView}
        />
      </div>
    </FrontendChrome>
  )
}
