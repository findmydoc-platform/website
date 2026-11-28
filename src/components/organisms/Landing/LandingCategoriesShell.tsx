'use client'

import React, { useEffect, useId, useMemo, useState } from 'react'

import { UiLink } from '@/components/molecules/Link'
import { cn } from '@/utilities/ui'

import {
  ALL_CATEGORY_VALUE,
  SLOT_BOTTOM_RIGHT_LEFT_QUARTER,
  SLOT_BOTTOM_RIGHT_RIGHT_QUARTER,
  SLOT_HIDDEN,
  SLOT_LARGE_LEFT,
  SLOT_TOP_RIGHT_HALF,
  buildCategoryTabs,
  createParkingSlotOrder,
  type LandingCategory,
  type LandingCategoriesProps,
  withSpecialtyQuery,
} from './LandingCategories.shared'

type LandingCategoriesShellItem = {
  id: string
  categories: string[]
  card: React.ReactNode
}

type LandingCategoriesShellProps = {
  baseHref: string
  copy?: LandingCategoriesProps['copy']
  categories: LandingCategory[]
  defaultActiveFilter?: string
  featuredIds?: string[]
  items: LandingCategoriesShellItem[]
  moreCategoriesLink?: LandingCategoriesProps['moreCategoriesLink']
}

export function LandingCategoriesShell({
  baseHref,
  copy,
  categories,
  defaultActiveFilter,
  featuredIds,
  items,
  moreCategoriesLink,
}: LandingCategoriesShellProps) {
  const categoryTabs = useMemo(() => {
    return buildCategoryTabs(categories, copy?.all)
  }, [categories, copy?.all])

  const categoryFilters = useMemo(() => {
    return new Set(categoryTabs.map((category) => category.value))
  }, [categoryTabs])

  const preferredDefault =
    typeof defaultActiveFilter === 'string' && categoryFilters.has(defaultActiveFilter)
      ? defaultActiveFilter
      : ALL_CATEGORY_VALUE

  const [activeFilter, setActiveFilter] = useState(preferredDefault)

  useEffect(() => {
    if (!categoryFilters.has(activeFilter)) {
      setActiveFilter(ALL_CATEGORY_VALUE)
    }
  }, [activeFilter, categoryFilters])

  const categoryValueSet = useMemo(() => {
    return new Set(
      categoryTabs.filter((category) => category.value !== ALL_CATEGORY_VALUE).map((category) => category.value),
    )
  }, [categoryTabs])

  const scopedItems = useMemo(() => {
    if (categoryValueSet.size === 0) return items
    return items.filter((item) => item.categories.some((category) => categoryValueSet.has(category)))
  }, [categoryValueSet, items])

  const resolvedFilter = categoryTabs.some((category) => category.value === activeFilter)
    ? activeFilter
    : ALL_CATEGORY_VALUE
  const panelId = `landing-categories-panel-${useId()}`
  const activeTabId = `landing-categories-tab-${resolvedFilter}`
  const categoryLabelMap = useMemo(() => {
    return new Map(categoryTabs.map((category) => [category.value, category.label]))
  }, [categoryTabs])

  const parkingSlotMap = useMemo(() => {
    const map = new Map<string, string>()
    const orderedParkingSlots = createParkingSlotOrder(resolvedFilter)
    const sortedItems = [...scopedItems].sort((left, right) =>
      left.id.localeCompare(right.id, 'en', { sensitivity: 'base' }),
    )

    sortedItems.forEach((item, index) => {
      map.set(item.id, orderedParkingSlots[index % orderedParkingSlots.length] ?? SLOT_HIDDEN)
    })

    for (const item of scopedItems) {
      if (!map.has(item.id)) {
        map.set(item.id, SLOT_HIDDEN)
      }
    }

    return map
  }, [resolvedFilter, scopedItems])

  const curatedItems = useMemo(() => {
    if (!featuredIds?.length) return scopedItems
    return featuredIds
      .map((id) => scopedItems.find((item) => item.id === id))
      .filter((item): item is LandingCategoriesShellItem => Boolean(item))
  }, [featuredIds, scopedItems])

  const visibleItems = useMemo(() => {
    const curatedMatches =
      resolvedFilter === ALL_CATEGORY_VALUE
        ? curatedItems
        : curatedItems.filter((item) => item.categories.includes(resolvedFilter))

    const pool =
      resolvedFilter === ALL_CATEGORY_VALUE
        ? scopedItems
        : scopedItems.filter((item) => item.categories.includes(resolvedFilter))
    const poolSet = new Set(curatedMatches.map((item) => item.id))
    const filler = pool.filter((item) => !poolSet.has(item.id))

    return [...curatedMatches, ...filler].slice(0, 4)
  }, [curatedItems, resolvedFilter, scopedItems])

  const slotItems = useMemo(() => {
    return Array.from({ length: 4 }).map((_, index) => visibleItems[index])
  }, [visibleItems])

  const slotMap = useMemo(() => {
    const map = new Map<string, number>()
    slotItems.forEach((item, index) => {
      if (item) map.set(item.id, index)
    })
    return map
  }, [slotItems])

  const activeLabel = categoryLabelMap.get(resolvedFilter)
  const ctaLabel =
    moreCategoriesLink?.label ??
    (resolvedFilter === ALL_CATEGORY_VALUE
      ? (copy?.viewAll ?? 'View all clinics')
      : (copy?.moreByCategory[resolvedFilter] ?? `More clinics in ${activeLabel ?? 'specialty'}`))
  const ctaHref = withSpecialtyQuery(baseHref, resolvedFilter === ALL_CATEGORY_VALUE ? null : resolvedFilter)

  const slots = [SLOT_LARGE_LEFT, SLOT_TOP_RIGHT_HALF, SLOT_BOTTOM_RIGHT_LEFT_QUARTER, SLOT_BOTTOM_RIGHT_RIGHT_QUARTER]

  return (
    <React.Fragment>
      <nav
        role="tablist"
        aria-label={copy?.filters ?? 'Category filters'}
        className="mb-10 flex flex-wrap justify-center gap-x-4 gap-y-3 sm:mb-12 sm:gap-x-8"
      >
        {categoryTabs.map((category, index) => {
          const isActive = resolvedFilter === category.value
          const tabId = `landing-categories-tab-${category.value}`

          return (
            <button
              key={category.value}
              id={tabId}
              type="button"
              onClick={() => setActiveFilter(category.value)}
              onKeyDown={(event) => {
                const count = categoryTabs.length
                const focusIndex = {
                  ArrowLeft: (index - 1 + count) % count,
                  ArrowRight: (index + 1) % count,
                  Home: 0,
                  End: count - 1,
                }[event.key]
                if (focusIndex === undefined) return
                event.preventDefault()
                setActiveFilter(categoryTabs[focusIndex]!.value)
                const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                tabs?.[focusIndex]?.focus()
              }}
              role="tab"
              aria-selected={isActive}
              aria-controls={panelId}
              tabIndex={isActive ? 0 : -1}
              className={cn(
                'relative inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 py-2 text-base font-medium transition-colors md:text-lg',
                isActive
                  ? 'bg-foreground/5 text-foreground'
                  : 'text-supporting-foreground hover:bg-foreground/5 hover:text-foreground',
              )}
            >
              {category.label}
              <span
                className={cn(
                  'absolute -bottom-2 left-0 h-0.5 bg-foreground transition-all duration-300',
                  isActive ? 'w-full' : 'w-0',
                )}
              />
            </button>
          )
        })}
      </nav>

      <div id={panelId} role="tabpanel" aria-labelledby={activeTabId}>
        <div className="mb-10 grid gap-4 lg:hidden">
          {visibleItems.map((item) => (
            <div
              key={`mobile-${item.id}`}
              className="relative aspect-[16/11] overflow-hidden rounded-2xl border border-border/60 bg-muted/40 shadow-sm"
            >
              {item.card}
            </div>
          ))}
        </div>

        <div className="relative mb-12 hidden h-140 w-full overflow-hidden lg:block">
          {scopedItems.map((item) => {
            const slotIndex = slotMap.get(item.id)
            const hasSlot = slotIndex !== undefined && slotIndex >= 0 && slotIndex < slots.length
            const isVisible = hasSlot
            const slotClass = hasSlot ? slots[slotIndex] : (parkingSlotMap.get(item.id) ?? SLOT_HIDDEN)

            return (
              <div
                key={item.id}
                aria-hidden={!isVisible}
                inert={!isVisible}
                className={cn(
                  'absolute p-3 transition-all duration-700 ease-in-out',
                  slotClass,
                  isVisible ? 'pointer-events-auto scale-100 opacity-100' : 'pointer-events-none scale-90 opacity-0',
                  isVisible ? 'z-10' : 'z-0',
                )}
              >
                <div className="relative h-full w-full overflow-hidden rounded-2xl border border-border/60 bg-muted/40 shadow-sm">
                  {item.card}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="mt-10 flex justify-center">
        <UiLink
          href={ctaHref}
          label={ctaLabel}
          newTab={moreCategoriesLink?.newTab}
          appearance="secondary"
          hoverEffect="slideFill"
          size="lg"
          shape="pill"
          className="h-auto min-h-11 max-w-full py-2 text-center text-base leading-snug font-bold [overflow-wrap:anywhere] whitespace-normal"
        />
      </div>
    </React.Fragment>
  )
}
