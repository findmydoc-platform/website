import { favoriteClinicActionMessageKeys, savedClinicsListMessageKeys } from '@/features/favorites/copy'
import { listingFilterMessageKeys, type ListingComparisonMessages } from '@/features/listingComparison/filterCopy'
import { LISTING_COMPARISON_PATHS, listingComparisonLocaleFromPath } from '@/i18n/listingComparisonPath'
import { SAVED_CLINICS_PATHS } from '@/i18n/savedClinicsPath'

const comparisonPage = { id: 'listing-comparison', label: 'Clinic comparison', routes: LISTING_COMPARISON_PATHS }
const comparisonState = {
  id: 'listing-comparison',
  label: 'Published clinic comparison',
  paths: LISTING_COMPARISON_PATHS,
}
const comparisonStates = [comparisonState]
const favoritesPage = { id: 'saved-clinics', label: 'Saved clinics', routes: SAVED_CLINICS_PATHS }

function comparisonPlacement(
  component: { id: string; label: string },
  keys: readonly (keyof ListingComparisonMessages)[],
  states = comparisonStates,
) {
  return keys.map((key) => ({
    key: 'website.listingComparison.' + key,
    page: comparisonPage,
    component,
    states,
    editable: !key.startsWith('disclaimer'),
  }))
}

const favoriteAction = { id: 'favorite-clinic-action', label: 'Save clinic action' }
const comparisonCard = { id: 'comparison-card', label: 'Clinic result card' }

export const listingComparisonUsage = [
  ...comparisonPlacement({ id: 'comparison-intro', label: 'Introduction' }, [
    'title',
    'subtitle',
    'verifiedClinicCount',
    'reviewedPrices',
    'freeComparison',
  ]),
  ...comparisonPlacement({ id: 'comparison-metadata', label: 'Page metadata' }, ['title', 'subtitle']),
  ...comparisonPlacement(
    { id: 'comparison-specialty', label: 'Specialty selection' },
    ['removeSpecialty', 'removeSpecialtyTitle', 'specialtyChip', 'specialtyFocus', 'specialtyFocusRelated'],
    [],
  ),
  ...comparisonPlacement({ id: 'comparison-trust', label: 'Trust and price information' }, [
    'trustTitle',
    'trustDescription',
    'details',
    'verifiedClinics',
    'treatmentTypes',
    'cities',
    'priceEntries',
    'verifiedProfiles',
    'treatmentTypesBadge',
    'locations',
    'availablePrices',
    'disclaimer',
    'disclaimerRouteLabel',
  ]),
  ...comparisonPlacement({ id: 'comparison-filters', label: 'Filters' }, listingFilterMessageKeys),
  ...comparisonPlacement({ id: 'comparison-results', label: 'Results' }, [
    'skipToResults',
    'filtersAndResults',
    'filters',
    'results',
    'resultCount',
    'jumpToFilters',
    'sort',
    'sortRank',
    'sortPriceAscending',
    'sortPriceDescending',
    'sortHighestRated',
    'sortName',
    'pagination',
    'nextPage',
    'nextPageLabel',
    'previousPage',
    'previousPageLabel',
    'breadcrumb',
    'home',
    'clinics',
  ]),
  ...comparisonPlacement({ id: 'comparison-results', label: 'Results' }, ['noClinics'], []),
  ...comparisonPlacement(comparisonCard, [
    'badgeUnverified',
    'badgeBronze',
    'badgeSilver',
    'badgeGold',
    'clinicImage',
    'details',
    'detailsFor',
    'priceFrom',
    'ratingOutOfFive',
    'unknownLocation',
  ]),
  {
    key: 'cookieConsent.newTab',
    page: comparisonPage,
    component: comparisonCard,
    states: comparisonStates,
    editable: false,
  },
  ...favoriteClinicActionMessageKeys
    .filter((key) => key !== 'remove')
    .map((key) => ({
      key: 'website.savedClinics.' + key,
      page: comparisonPage,
      component: favoriteAction,
      states: key === 'save' || key === 'saveClinic' ? comparisonStates : [],
      editable: true,
    })),
]

const favoritesMessages = [...savedClinicsListMessageKeys, 'description', 'loadError', 'loading', 'retry']

export const savedClinicsUsage = favoritesMessages.map((key) => ({
  key: 'website.savedClinics.' + key,
  page: favoritesPage,
  component: { id: 'saved-clinics-list', label: 'Saved clinics list' },
  states: [],
  editable: true,
}))

export function listingComparisonPreviewTarget(path: string) {
  const locale = listingComparisonLocaleFromPath(path)
  return locale ? ({ kind: 'listing-comparison', locale } as const) : null
}
