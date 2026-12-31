import { getPublicHomeDestination } from '@/app/(frontend)/_data/holdingLegalLinks'
import { readHoldingViewRequestHeader } from '@/features/temporaryLandingMode'
import { createSiteMetadata } from '@/utilities/generateMeta'
import configPromise from '@payload-config'
import type { Metadata } from 'next'
import { getMessages, getTranslations } from 'next-intl/server'
import { headers } from 'next/headers'
import { getPayload } from 'payload'

import { CookieConsentLauncherSlot } from '@/features/cookieConsent/CookieConsentLauncherSlot.client'
import { favoriteClinicActionMessageKeys, pickSavedClinicsMessages } from '@/features/favorites/copy'
import { formatListingComparisonResults, getListingComparisonPageCopy } from '@/features/listingComparison/copy'
import { findFavoriteClinicStateRecord, resolveFavoriteClinicAuthContext } from '@/features/favorites/server'
import { buildIndexingMetadata, resolveListingComparisonIndexing } from '@/features/searchIndexing'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'
import { informationalCopyHref } from '@/i18n/informationalCopyPaths'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { buildFreshnessMetadata } from '@/utilities/freshness'
import { getCachedListingComparisonServerData } from '@/utilities/listingComparison/serverData'
import { JsonLdScript, buildListingComparisonJsonLd } from '@/utilities/structuredData'

import type { ListingComparisonTrust } from './ListingComparisonPage.client'
import { ListingComparisonPageClient } from './ListingComparisonPage.client'

export type ListingComparisonPageArgs = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

export async function listingComparisonMetadata(
  { searchParams: searchParamsPromise }: ListingComparisonPageArgs,
  locale: UiCopyLocale,
): Promise<Metadata> {
  const searchParams = (await searchParamsPromise) ?? {}
  const [listingData, t] = await Promise.all([
    getCachedListingComparisonServerData(searchParams, locale),
    getTranslations({ locale, namespace: 'website.listingComparison' }),
  ])
  const indexingPolicy = resolveListingComparisonIndexing(searchParams, locale)
  const indexingMetadata = buildIndexingMetadata(indexingPolicy)
  const { openGraph } = createSiteMetadata({
    title: t('title'),
    description: t('subtitle'),
    path: indexingPolicy.canonicalPath,
  })
  return {
    ...indexingMetadata,
    title: t('title'),
    description: t('subtitle'),
    openGraph: { ...openGraph, locale: locale === 'en' ? 'en_GB' : 'de_DE' },
    ...(indexingPolicy.reason === 'canonical-route'
      ? {
          alternates: {
            ...indexingMetadata.alternates,
            languages: { ...LISTING_COMPARISON_PATHS, 'x-default': LISTING_COMPARISON_PATHS.de },
          },
        }
      : {}),
    ...buildFreshnessMetadata(listingData.freshness),
  }
}

export function renderListingComparisonPage(args: ListingComparisonPageArgs, locale: UiCopyLocale) {
  return renderComparison({ ...args, locale })
}

export function renderListingComparisonPreview({
  searchParams,
  locale,
  root,
}: ListingComparisonPageArgs & { locale: UiCopyLocale; root: string }) {
  return renderComparison({ searchParams, locale, previewRoot: root })
}

async function renderComparison({
  searchParams: searchParamsPromise,
  locale,
  previewRoot,
}: ListingComparisonPageArgs & { locale: UiCopyLocale; previewRoot?: string }) {
  const searchParams = (await searchParamsPromise) ?? {}
  const [requestHeaders, listingData, t, messages] = await Promise.all([
    headers(),
    getCachedListingComparisonServerData(searchParams, locale),
    getTranslations({ locale, namespace: 'website.listingComparison' }),
    getMessages({ locale }),
  ])
  const favoriteState = previewRoot
    ? { isPatient: false, favoriteStateByClinicId: {} }
    : await findFavoriteState(
        requestHeaders,
        listingData.results.map(({ id }) => id),
      )
  const indexingPolicy = resolveListingComparisonIndexing(searchParams, locale)

  const { selected } = listingData.specialtyContext
  const home = await getPublicHomeDestination(locale, Boolean(readHoldingViewRequestHeader(requestHeaders)))
  const breadcrumbs = [
    { ...home, href: informationalCopyHref(home.href, previewRoot), label: t('home') },
    { href: (previewRoot ?? '') + LISTING_COMPARISON_PATHS[locale], label: t('clinics') },
    ...listingData.specialtyContext.breadcrumbs.map((item) => ({
      ...item,
      href: (previewRoot ?? '') + item.href,
    })),
  ]
  const results = formatListingComparisonResults(listingData.results, locale, t, messages.cookieConsent.newTab)
  const primarySpecialty = selected[0]
  const specialtySuffix = primarySpecialty
    ? t(selected.length > 1 ? 'specialtyFocusRelated' : 'specialtyFocus', { specialty: primarySpecialty.label })
    : null
  const { verifiedClinics, treatmentTypes, cities, priceEntries } = listingData.metrics
  const trustStats = (
    [
      { value: verifiedClinics, label: t('verifiedClinics', { count: verifiedClinics }), icon: 'hospital' },
      { value: treatmentTypes, label: t('treatmentTypes', { count: treatmentTypes }), icon: 'badgeCheck' },
      { value: cities, label: t('cities', { count: cities }), icon: 'mapPin' },
      { value: priceEntries, label: t('priceEntries', { count: priceEntries }), icon: 'fileText' },
    ] satisfies ListingComparisonTrust['stats']
  ).filter((stat) => stat.value > 0)

  return (
    <>
      {previewRoot ? null : (
        <JsonLdScript
          data={buildListingComparisonJsonLd({
            breadcrumbs,
            canonicalPath: indexingPolicy.canonicalPath,
            listName: t('title'),
            clinics: results,
            isCanonicalRoute: indexingPolicy.reason === 'canonical-route',
          })}
        />
      )}
      <ListingComparisonPageClient
        locale={locale}
        previewRoot={previewRoot}
        copy={getListingComparisonPageCopy(t, messages.website.listingComparison, {
          visible: listingData.results.length,
          total: listingData.pagination.totalResults,
          specialty: primarySpecialty?.label,
        })}
        hero={{
          title: t('title'),
          subtitle: [t('subtitle'), specialtySuffix].filter(Boolean).join('\n'),
          features: [t('verifiedClinicCount', { count: verifiedClinics }), t('reviewedPrices'), t('freeComparison')],
          bulletStyle: 'circle',
        }}
        filterOptions={listingData.filterOptions}
        priceBounds={listingData.priceBounds}
        queryState={listingData.queryState}
        pagination={listingData.pagination}
        specialtyContext={{ ...listingData.specialtyContext, breadcrumbs }}
        results={results}
        favorites={{
          ...favoriteState,
          messages: pickSavedClinicsMessages(messages.website.savedClinics, favoriteClinicActionMessageKeys),
        }}
        trust={{
          title: t('trustTitle'),
          detailsLabel: t('details'),
          subtitle: t('trustDescription'),
          stats: trustStats,
          badges: [t('verifiedProfiles'), t('treatmentTypesBadge'), t('locations'), t('availablePrices')],
          disclaimer: {
            copy: t('disclaimer'),
            accessibleLabel: t('disclaimerRouteLabel'),
            variant: 'inline-note',
            surface: 'muted',
            size: 'compact',
            showVariantLabel: false,
          },
        }}
      />
      <CookieConsentLauncherSlot />
    </>
  )
}

async function findFavoriteState(requestHeaders: Headers, clinicIds: number[]) {
  const payload = await getPayload({ config: configPromise })
  const { isPatient, patient } = await resolveFavoriteClinicAuthContext({ payload, headers: requestHeaders })
  const favoriteStateByClinicId = patient
    ? await findFavoriteClinicStateRecord({
        payload,
        patientId: patient.id,
        clinicIds,
      })
    : {}

  return { isPatient, favoriteStateByClinicId }
}
