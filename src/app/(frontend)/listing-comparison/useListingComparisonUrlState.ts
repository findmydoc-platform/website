'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'

import type { UiCopyLocale } from '@/i18n/requestLocale'

import {
  buildListingComparisonHref,
  buildListingComparisonSearchParams,
  type ListingComparisonQueryState,
} from '@/utilities/listingComparison/queryState'
import { clampPriceRange, type PriceBounds } from '@/utilities/listingComparison/priceRange'
import type { SortOption } from '@/utilities/listingComparison/sort'

const URL_UPDATE_DELAY_MS = 200

export type ListingComparisonFilterDraft = {
  cities: string[]
  specialty: string | null
  treatments: string[]
  priceRange: [number, number]
  rating: number | null
}

type UseListingComparisonUrlStateArgs = {
  locale: UiCopyLocale
  previewRoot?: string
  queryState: ListingComparisonQueryState
  priceBounds: PriceBounds
}

type UseListingComparisonUrlStateResult = {
  sortSelection: SortOption
  setSortSelection: React.Dispatch<React.SetStateAction<SortOption>>
  setFilterDraft: React.Dispatch<React.SetStateAction<ListingComparisonFilterDraft>>
  filterResetSignature: string
  resultViewSignature: string
  buildPageHref: (targetPage: number) => string
  clearedSpecialtyParams: URLSearchParams
  clearSpecialtySelection: () => void
  buildLanguageSwitchHref: (targetLocale: UiCopyLocale) => string
  cancelPendingFilterUpdate: () => void
}

function removeDuplicateSelections(values: string[]): string[] {
  const seenValues = new Set<string>()
  const deduplicatedValues: string[] = []

  values.forEach((value) => {
    if (seenValues.has(value)) return
    seenValues.add(value)
    deduplicatedValues.push(value)
  })

  return deduplicatedValues
}

function normalizeSingleSpecialtySelection(value: string | null): string | null {
  if (!value) return null
  return value.trim().length > 0 ? value : null
}

function hasSameValueSequence(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false
  return left.every((value, index) => value === right[index])
}

function isSameListingComparisonQueryState(
  left: ListingComparisonQueryState,
  right: ListingComparisonQueryState,
): boolean {
  return (
    left.page === right.page &&
    left.sort === right.sort &&
    left.ratingMin === right.ratingMin &&
    left.priceMin === right.priceMin &&
    left.priceMax === right.priceMax &&
    hasSameValueSequence(left.cities, right.cities) &&
    hasSameValueSequence(left.treatments, right.treatments) &&
    hasSameValueSequence(left.specialties, right.specialties)
  )
}

function buildQueryStateSignature(queryState: ListingComparisonQueryState): string {
  return [
    queryState.page,
    queryState.sort,
    queryState.ratingMin ?? 'none',
    queryState.priceMin,
    queryState.priceMax,
    queryState.cities.join(','),
    queryState.treatments.join(','),
    queryState.specialties.join(','),
  ].join('|')
}

function buildFilterResetSignature(queryState: ListingComparisonQueryState, priceBounds: PriceBounds): string {
  return [
    queryState.cities.join(','),
    queryState.specialties[0] ?? 'none',
    queryState.treatments.join(','),
    queryState.priceMin,
    queryState.priceMax,
    queryState.ratingMin ?? 'none',
    priceBounds.max,
  ].join('|')
}

type ListingDraft = { sort: SortOption; filters: ListingComparisonFilterDraft }

function createListingUrlDraft(queryState: ListingComparisonQueryState, priceBounds: PriceBounds) {
  const initial: ListingDraft = {
    sort: queryState.sort,
    filters: {
      cities: queryState.cities,
      specialty: normalizeSingleSpecialtySelection(queryState.specialties[0] ?? null),
      treatments: queryState.treatments,
      priceRange: [queryState.priceMin, queryState.priceMax],
      rating: queryState.ratingMin,
    },
  }
  let draft = initial
  let timer: number | undefined
  let notify: (() => void) | undefined

  function query() {
    const { filters, sort } = draft
    const [priceMin, priceMax] = clampPriceRange(filters.priceRange, priceBounds)
    return {
      page: queryState.page,
      sort,
      cities: removeDuplicateSelections(filters.cities),
      specialties: filters.specialty ? [filters.specialty] : [],
      treatments: removeDuplicateSelections(filters.treatments),
      ratingMin: filters.rating,
      priceMin,
      priceMax,
    }
  }

  function cancel() {
    if (timer !== undefined) window.clearTimeout(timer)
    timer = undefined
  }

  function schedule(navigate: (queryState: ListingComparisonQueryState) => void) {
    cancel()
    const next = query()
    if (isSameListingComparisonQueryState(next, queryState)) return
    timer = window.setTimeout(() => {
      timer = undefined
      navigate({ ...next, page: 1 })
    }, URL_UPDATE_DELAY_MS)
  }

  return {
    query,
    cancel,
    getSnapshot: () => draft,
    getServerSnapshot: () => initial,
    subscribe(onChange: () => void, navigate: (state: ListingComparisonQueryState) => void) {
      notify = onChange
      schedule(navigate)
      return () => {
        notify = undefined
        cancel()
      }
    },
    update(next: (previous: ListingDraft) => ListingDraft, navigate: (state: ListingComparisonQueryState) => void) {
      draft = next(draft)
      schedule(navigate)
      notify?.()
    },
  }
}

export function useListingComparisonUrlState({
  locale,
  previewRoot = '',
  queryState,
  priceBounds,
}: UseListingComparisonUrlStateArgs): UseListingComparisonUrlStateResult {
  const router = useRouter()
  const { max, min } = priceBounds
  const draft = React.useMemo(() => createListingUrlDraft(queryState, { max, min }), [queryState, max, min])
  const routerRef = React.useRef(router)
  const navigateToQueryState = React.useCallback(
    (nextState: ListingComparisonQueryState) => {
      const href = buildListingComparisonHref(nextState, { locale, priceMax: max })
      routerRef.current.replace(previewRoot + href, { scroll: false })
    },
    [locale, previewRoot, max],
  )

  const subscribe = React.useCallback(
    (onChange: () => void) => draft.subscribe(onChange, navigateToQueryState),
    [draft, navigateToQueryState],
  )
  const { sort: sortSelection } = React.useSyncExternalStore(subscribe, draft.getSnapshot, draft.getServerSnapshot)

  const setSortSelection = React.useCallback(
    (action: React.SetStateAction<SortOption>) => {
      draft.update(
        (current) => ({ ...current, sort: typeof action === 'function' ? action(current.sort) : action }),
        navigateToQueryState,
      )
    },
    [draft, navigateToQueryState],
  )
  const setFilterDraft = React.useCallback(
    (action: React.SetStateAction<ListingComparisonFilterDraft>) => {
      draft.update(
        (current) => ({ ...current, filters: typeof action === 'function' ? action(current.filters) : action }),
        navigateToQueryState,
      )
    },
    [draft, navigateToQueryState],
  )
  const buildLanguageSwitchHref = (targetLocale: UiCopyLocale) => {
    const currentQuery = draft.query()
    const languageQuery = isSameListingComparisonQueryState(queryState, currentQuery)
      ? queryState
      : { ...currentQuery, page: 1 }
    return previewRoot + buildListingComparisonHref(languageQuery, { locale: targetLocale, priceMax: max })
  }

  const buildPageHref = (targetPage: number) =>
    previewRoot + buildListingComparisonHref({ ...queryState, page: targetPage }, { locale, priceMax: max })

  const withoutSpecialty = React.useMemo(
    () => ({ ...queryState, page: 1, specialties: [], treatments: [] }),
    [queryState],
  )
  const clearSpecialtySelection = React.useCallback(() => {
    draft.cancel()
    navigateToQueryState(withoutSpecialty)
  }, [draft, navigateToQueryState, withoutSpecialty])

  return {
    sortSelection,
    setSortSelection,
    setFilterDraft,
    filterResetSignature: buildFilterResetSignature(queryState, priceBounds),
    resultViewSignature: buildQueryStateSignature(queryState),
    buildPageHref,
    clearedSpecialtyParams: buildListingComparisonSearchParams(withoutSpecialty, { priceMax: max }),
    clearSpecialtySelection,
    buildLanguageSwitchHref,
    cancelPendingFilterUpdate: draft.cancel,
  }
}
