import type { Metadata } from 'next'

import React from 'react'

import { getCookieConsentConfigs } from './_data/cookieConsent'
import { resolveFrontendLocale } from './_data/documentLocale'
import { AdminBarClientAdapter } from '@/app/(frontend)/AdminBarClientAdapter.client'
import { TreatmentSearchHandoffProvider } from '@/app/(frontend)/listing-comparison/TreatmentSearchHandoff.client'
import { SupabaseAuthHashUrlScrubber } from '@/app/(frontend)/_components/SupabaseAuthHashUrlScrubber.client'
import { createSiteMetadata } from '@/utilities/generateMeta'
import { getServerSideURL } from '@/utilities/getURL'
import { cookies, draftMode, headers } from 'next/headers'

import './globals.css'
import { COOKIE_CONSENT_COOKIE_NAME, parseCookieConsentState } from '@/features/cookieConsent'
import { CookieConsentLauncherSlotProvider } from '@/features/cookieConsent/CookieConsentLauncherSlot.client'
import { CookieConsentClientAdapter } from '@/features/cookieConsent/CookieConsentClientAdapter.client'
import {
  SEARCH_ROBOTS_HEADER_VALUE,
  shouldBlockSearchIndexing,
  shouldBlockSearchIndexingForRequest,
} from '@/features/searchIndexing'
import { JsonLdScript, buildSiteBaseJsonLd } from '@/utilities/structuredData'
import { isPreviewRuntime } from '@/features/runtimePolicy'
import {
  getTemporaryLandingBlogCopy,
  getTemporaryLandingPageContent,
  readTemporaryLandingLocale,
  TEMPORARY_LANDING_DEFAULT_LOCALE,
} from '@/features/temporaryLandingMode'
import { LanguageSwitchRouteProvider } from '@/features/languageSwitch/LanguageSwitchRouteProvider.client'
import { PatientAuthFormHandoffProvider } from '@/features/languageSwitch/PatientAuthFormHandoff.client'
import { DocumentLanguage } from '@/features/uiCopy/DocumentLanguage.client'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import { getPublicBoundaryCopy } from '@/features/uiCopy/publicErrors'
import { packagedPublicErrors } from '@/features/uiCopy/packagedPublicErrors'
import { PublicErrorCopyProvider } from './_components/PublicErrorCopyProvider.client'
import { VercelToolbar } from '@vercel/toolbar/next'

const packagedBoundaryCopy = {
  de: getPackagedBoundaryCopy('de'),
  en: getPackagedBoundaryCopy('en'),
}

function getPackagedBoundaryCopy(locale: 'de' | 'en') {
  const t = packagedPublicErrors(locale)
  return { unexpected: t('unexpected'), retry: t('retry') }
}

export default async function RootLayout({
  children,
  siteHeader,
  siteFooter,
}: {
  children: React.ReactNode
  siteHeader?: React.ReactNode
  siteFooter?: React.ReactNode
}) {
  const requestHeaders = await headers()
  const copyPreview = requestHeaders.has(PERSONAL_COPY_PREVIEW_HEADER) || requestHeaders.has(TEAM_COPY_REVIEW_HEADER)
  const blockSearchIndexing = shouldBlockSearchIndexingForRequest({ env: process.env, headers: requestHeaders })
  const holdingLocale = readTemporaryLandingLocale(requestHeaders)
  const holdingDescription = holdingLocale
    ? `${getTemporaryLandingPageContent(TEMPORARY_LANDING_DEFAULT_LOCALE).statusLabel}. ${getTemporaryLandingBlogCopy(TEMPORARY_LANDING_DEFAULT_LOCALE).description}`
    : undefined
  const [{ isEnabled }, requestCookies, cookieConsent, frontendLocale, errorCopy] = await Promise.all([
    draftMode(),
    cookies(),
    getCookieConsentConfigs(),
    holdingLocale ? undefined : resolveFrontendLocale(requestHeaders),
    getPublicBoundaryCopy().catch(() => packagedBoundaryCopy),
  ])
  const consentVersion = cookieConsent.en?.consentVersion
  const initialConsent =
    consentVersion === undefined
      ? null
      : parseCookieConsentState(requestCookies.get(COOKIE_CONSENT_COOKIE_NAME)?.value ?? null, consentVersion)

  const cmsLocale = frontendLocale?.cmsLocale
  const documentLanguage = holdingLocale ?? frontendLocale?.locale

  return (
    <html lang={documentLanguage} suppressHydrationWarning>
      <head>
        <link href="/favicon.ico" rel="icon" sizes="32x32" />
        <link href="/favicon.svg" rel="icon" type="image/svg+xml" />
        {blockSearchIndexing ? (
          <>
            <meta content={SEARCH_ROBOTS_HEADER_VALUE} name="robots" />
            <meta content={`${SEARCH_ROBOTS_HEADER_VALUE}, noimageindex`} name="googlebot" />
          </>
        ) : null}
      </head>
      <body className="min-h-screen bg-site-canvas text-foreground antialiased">
        <SupabaseAuthHashUrlScrubber />
        {!blockSearchIndexing ? <JsonLdScript data={buildSiteBaseJsonLd({ description: holdingDescription })} /> : null}
        <CookieConsentLauncherSlotProvider>
          <div className="flex min-h-screen min-h-svh flex-col">
            {!copyPreview && <AdminBarClientAdapter preview={isEnabled} />}
            <LanguageSwitchRouteProvider>
              <PatientAuthFormHandoffProvider>
                <TreatmentSearchHandoffProvider>
                  <DocumentLanguage initialLocale={holdingLocale ?? cmsLocale}>
                    <PublicErrorCopyProvider
                      copy={errorCopy}
                      previewLocale={copyPreview ? frontendLocale?.locale : undefined}
                    >
                      {/* Full-path slots render new chrome even when the root layout is reused. */}
                      {siteHeader}
                      <main className="min-w-0 flex-1">{children}</main>
                      {siteFooter}
                    </PublicErrorCopyProvider>
                  </DocumentLanguage>
                </TreatmentSearchHandoffProvider>
              </PatientAuthFormHandoffProvider>
            </LanguageSwitchRouteProvider>
          </div>
          <CookieConsentClientAdapter config={cookieConsent} initialConsent={initialConsent} />
        </CookieConsentLauncherSlotProvider>
        {!copyPreview && isPreviewRuntime(process.env) ? <VercelToolbar /> : null}
      </body>
    </html>
  )
}

export const metadata: Metadata = {
  ...createSiteMetadata(),
  metadataBase: new URL(getServerSideURL()),
  robots: shouldBlockSearchIndexing(process.env)
    ? {
        follow: false,
        googleBot: {
          follow: false,
          index: false,
          noarchive: true,
          noimageindex: true,
        },
        index: false,
        noarchive: true,
        nocache: true,
      }
    : undefined,
}
