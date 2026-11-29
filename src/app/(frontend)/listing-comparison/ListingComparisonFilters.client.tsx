'use client'

import * as React from 'react'

import { Input } from '@/components/atoms/input'
import { Label } from '@/components/atoms/label'
import { CheckboxWithLabel } from '@/components/molecules/CheckboxWithLabel'
import { ListingFilters } from '@/components/organisms/Listing'
import type { RatingFilterValue } from '@/components/molecules/RatingFilter'
import type { CheckboxOption } from '@/components/molecules/CheckboxGroup'
import { createListingFilterTranslator, type ListingFilterMessages } from '@/features/listingComparison/filterCopy'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { clampPriceRange, normalizePriceBounds, type PriceBounds } from '@/utilities/listingComparison/priceRange'
import { cn } from '@/utilities/ui'

type ListingSpecialtyOption = {
  value: string
  label: string
  depth: number
  parentValue: string | null
}

type ListingTreatmentOption = {
  value: string
  label: string
  plainLabel: string
  searchLabels?: string[]
  disabled?: boolean
}

type ListingTreatmentGroup = {
  specialty: ListingSpecialtyOption
  options: ListingTreatmentOption[]
}

type NormalizedCheckboxOption = {
  value: string
  label: string
  disabled: boolean
}

type ListingComparisonFilterValues = {
  cities: string[]
  specialty: string | null
  waitTimes: Array<{ minWeeks: number; maxWeeks?: number }>
  treatments: string[]
  priceRange: [number, number]
  rating: RatingFilterValue
}

export type ListingComparisonFiltersProps = {
  messages: ListingFilterMessages
  locale?: UiCopyLocale
  treatmentSearchValue?: string
  onTreatmentSearchChange?: (value: string) => void
  cityOptions?: CheckboxOption[]
  specialtyOptions?: ListingSpecialtyOption[]
  waitTimeOptions?: Array<{ label: string; minWeeks: number; maxWeeks?: number }>
  treatmentGroups?: ListingTreatmentGroup[]
  priceBounds?: PriceBounds
  initialValues?: ListingComparisonFilterValues
  onChange?: (filters: ListingComparisonFilterValues) => void
  defaultOpenSections?: Partial<
    Record<'city' | 'waitTime' | 'medicalSpecialty' | 'subspecialty' | 'treatment', boolean>
  >
}

type CollapsibleFilterSectionProps = {
  label: string
  summary?: string
  isOpen: boolean
  onToggle: () => void
  children: React.ReactNode
}

type RadioOptionWithLabelProps = {
  name: string
  label: string
  checked: boolean
  disabled?: boolean
  onSelect: () => void
}

function deduplicateSelections(values: string[]): string[] {
  const seen = new Set<string>()
  const uniqueValues: string[] = []

  values.forEach((value) => {
    if (seen.has(value)) return
    seen.add(value)
    uniqueValues.push(value)
  })

  return uniqueValues
}

function hasSameSelectionSequence(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false
  return left.every((value, index) => value === right[index])
}

function toggleValueInSelection(values: string[], value: string, checked: boolean): string[] {
  if (checked) {
    return deduplicateSelections([...values, value])
  }

  return values.filter((existingValue) => existingValue !== value)
}

function collectDescendantSpecialtyValues(seed: string, childrenByParent: Map<string, string[]>): Set<string> {
  const queue = [seed]
  const visited = new Set<string>()

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current || visited.has(current)) continue

    visited.add(current)
    const children = childrenByParent.get(current) ?? []
    children.forEach((child) => {
      if (!visited.has(child)) {
        queue.push(child)
      }
    })
  }

  return visited
}

function normalizeCheckboxOption(option: CheckboxOption): NormalizedCheckboxOption {
  if (typeof option === 'string') {
    return {
      value: option,
      label: option,
      disabled: false,
    }
  }

  return {
    value: option.value,
    label: option.label,
    disabled: Boolean(option.disabled),
  }
}

function resolveRootSpecialtyValue(
  selectedSpecialty: string | null,
  specialtyByValue: Map<string, ListingSpecialtyOption>,
): string | null {
  if (!selectedSpecialty) return null

  let cursor: string | null = selectedSpecialty
  const visited = new Set<string>()

  while (cursor) {
    if (visited.has(cursor)) break
    visited.add(cursor)

    const option = specialtyByValue.get(cursor)
    if (!option) return null
    if (!option.parentValue) return option.value

    cursor = option.parentValue
  }

  return null
}

function resolveSelectedChildSpecialtyValue(
  selectedSpecialty: string | null,
  specialtyByValue: Map<string, ListingSpecialtyOption>,
): string | null {
  if (!selectedSpecialty) return null

  const option = specialtyByValue.get(selectedSpecialty)
  if (!option) return null
  if (!option.parentValue) return null

  return option.value
}

const CollapsibleFilterSection: React.FC<CollapsibleFilterSectionProps> = ({
  label,
  summary,
  isOpen,
  onToggle,
  children,
}) => {
  return (
    <section className="space-y-1.5">
      <button
        type="button"
        aria-expanded={isOpen}
        className="group flex w-full cursor-pointer items-center justify-between gap-2 px-1 py-1 text-left"
        onClick={onToggle}
      >
        <span className="text-sm font-semibold text-foreground group-hover:text-primary">{label}</span>
        <span className="flex items-center gap-2">
          {!isOpen && summary ? (
            <span title={summary} aria-label={summary} className="max-w-40 truncate text-xs text-muted-foreground">
              {summary}
            </span>
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              'text-base leading-none font-bold text-foreground transition-colors group-hover:text-primary',
            )}
          >
            {isOpen ? '−' : '+'}
          </span>
        </span>
      </button>

      {isOpen ? <div className="rounded-lg border border-border bg-background px-3 py-3">{children}</div> : null}
    </section>
  )
}

function RadioOptionWithLabel({ name, label, checked, disabled, onSelect }: RadioOptionWithLabelProps) {
  const radioId = React.useId()

  return (
    <label
      htmlFor={radioId}
      className={cn(
        'flex min-h-11 cursor-pointer items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/40',
        disabled && 'cursor-not-allowed opacity-60 hover:bg-transparent',
      )}
    >
      <input
        id={radioId}
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        className="peer sr-only"
        onChange={(event) => {
          if (event.currentTarget.checked) {
            onSelect()
          }
        }}
      />
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-primary ring-offset-background transition-colors peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2"
      >
        <span
          className={cn(
            'h-2 w-2 rounded-full bg-primary-foreground transition-opacity',
            checked ? 'opacity-100' : 'opacity-0',
          )}
        />
      </span>
      <span className="min-w-0 flex-1 pt-0.5 text-sm leading-5 font-normal break-words">{label}</span>
    </label>
  )
}

export function ListingComparisonFilters({
  locale = 'en',
  messages,
  treatmentSearchValue,
  onTreatmentSearchChange,
  cityOptions = [],
  specialtyOptions = [],
  waitTimeOptions = [],
  treatmentGroups = [],
  priceBounds,
  initialValues,
  onChange,
  defaultOpenSections,
}: ListingComparisonFiltersProps) {
  const t = React.useMemo(() => createListingFilterTranslator(locale, messages), [locale, messages])
  const normalizedPriceBounds = React.useMemo(() => normalizePriceBounds(priceBounds), [priceBounds])
  const activePriceBounds = React.useMemo(
    () => ({
      min: normalizedPriceBounds.min,
      max: normalizedPriceBounds.max,
    }),
    [normalizedPriceBounds.max, normalizedPriceBounds.min],
  )
  const initialPriceRange = clampPriceRange(
    initialValues?.priceRange ?? [activePriceBounds.min, activePriceBounds.max],
    activePriceBounds,
  )

  const [openSections, setOpenSections] = React.useState({
    city: defaultOpenSections?.city ?? true,
    waitTime: defaultOpenSections?.waitTime ?? false,
    medicalSpecialty: defaultOpenSections?.medicalSpecialty ?? false,
    subspecialty: defaultOpenSections?.subspecialty ?? false,
    treatment: defaultOpenSections?.treatment,
  })

  const [cities, setCities] = React.useState<string[]>(initialValues?.cities ?? [])
  const [specialty, setSpecialty] = React.useState<string | null>(initialValues?.specialty ?? null)
  const [waitTimes, setWaitTimes] = React.useState<string[]>(
    (initialValues?.waitTimes ?? []).flatMap((range) => {
      const match = waitTimeOptions.find(
        (option) => option.minWeeks === range.minWeeks && option.maxWeeks === range.maxWeeks,
      )
      return match ? [match.label] : []
    }),
  )
  const [treatments, setTreatments] = React.useState<string[]>(initialValues?.treatments ?? [])
  const [localTreatmentSearch, setLocalTreatmentSearch] = React.useState('')
  const treatmentSearch = treatmentSearchValue ?? localTreatmentSearch
  const setTreatmentSearch = onTreatmentSearchChange ?? setLocalTreatmentSearch
  const treatmentIsOpen = openSections.treatment ?? treatmentSearch.length > 0
  const [priceRange, setPriceRange] = React.useState<[number, number]>(initialPriceRange)
  const [rating, setRating] = React.useState<RatingFilterValue>(initialValues?.rating ?? null)
  const medicalSpecialtyGroupName = React.useId()
  const subspecialtyGroupName = React.useId()
  const treatmentSearchId = React.useId()
  const treatmentSearchInput = React.useRef<HTMLInputElement>(null)

  const clearTreatmentSearch = () => {
    setOpenSections((current) => ({ ...current, treatment: true }))
    setTreatmentSearch('')
    treatmentSearchInput.current?.focus()
  }

  const normalizedCityOptions = React.useMemo(
    () => cityOptions.map((option) => normalizeCheckboxOption(option)),
    [cityOptions],
  )

  const normalizedWaitTimeOptions = React.useMemo(
    () => waitTimeOptions.map((option) => ({ value: option.label, label: option.label })),
    [waitTimeOptions],
  )

  const specialtyOptionByValue = React.useMemo(
    () => new Map(specialtyOptions.map((option) => [option.value, option])),
    [specialtyOptions],
  )

  const parentSpecialtyOptions = React.useMemo(
    () => specialtyOptions.filter((option) => option.parentValue === null),
    [specialtyOptions],
  )

  const childSpecialtyOptions = React.useMemo(
    () => specialtyOptions.filter((option) => option.parentValue !== null),
    [specialtyOptions],
  )

  const treatmentSpecialtyByValue = React.useMemo(() => {
    const map = new Map<string, string>()
    treatmentGroups.forEach((group) => {
      group.options.forEach((option) => {
        map.set(option.value, group.specialty.value)
      })
    })
    return map
  }, [treatmentGroups])

  const treatmentPlainLabelByValue = React.useMemo(() => {
    const map = new Map<string, string>()
    treatmentGroups.forEach((group) => {
      group.options.forEach((option) => {
        map.set(option.value, option.plainLabel)
      })
    })
    return map
  }, [treatmentGroups])

  const normalizedTreatmentSearch = React.useMemo(() => treatmentSearch.trim().toLowerCase(), [treatmentSearch])

  const specialtyValues = React.useMemo(
    () => new Set(specialtyOptions.map((option) => option.value)),
    [specialtyOptions],
  )

  const childrenBySpecialty = React.useMemo(() => {
    const map = new Map<string, string[]>()
    specialtyOptions.forEach((option) => {
      if (!option.parentValue) return
      const siblings = map.get(option.parentValue) ?? []
      siblings.push(option.value)
      map.set(option.parentValue, siblings)
    })
    return map
  }, [specialtyOptions])

  const specialtyScopeByValue = React.useMemo(() => {
    const map = new Map<string, Set<string>>()
    specialtyOptions.forEach((option) => {
      map.set(option.value, collectDescendantSpecialtyValues(option.value, childrenBySpecialty))
    })
    return map
  }, [childrenBySpecialty, specialtyOptions])

  const waitTimeByLabel = React.useMemo(() => {
    return new Map(waitTimeOptions.map((option) => [option.label, option]))
  }, [waitTimeOptions])

  const selectedParentSpecialty = React.useMemo(
    () => resolveRootSpecialtyValue(specialty, specialtyOptionByValue),
    [specialty, specialtyOptionByValue],
  )

  const selectedChildSpecialty = React.useMemo(
    () => resolveSelectedChildSpecialtyValue(specialty, specialtyOptionByValue),
    [specialty, specialtyOptionByValue],
  )

  const visibleChildSpecialtyOptions = React.useMemo(() => {
    if (!selectedParentSpecialty) {
      return childSpecialtyOptions
    }

    const children = childrenBySpecialty.get(selectedParentSpecialty) ?? []

    return children
      .map((childValue) => specialtyOptionByValue.get(childValue))
      .filter((child): child is ListingSpecialtyOption => Boolean(child))
  }, [childSpecialtyOptions, childrenBySpecialty, selectedParentSpecialty, specialtyOptionByValue])

  const scopedTreatmentGroups = React.useMemo(() => {
    if (!selectedParentSpecialty) {
      return treatmentGroups
    }

    if (selectedChildSpecialty) {
      return treatmentGroups.filter((group) => group.specialty.value === selectedChildSpecialty)
    }

    const allowedSpecialties = specialtyScopeByValue.get(selectedParentSpecialty) ?? new Set([selectedParentSpecialty])
    return treatmentGroups.filter((group) => allowedSpecialties.has(group.specialty.value))
  }, [selectedChildSpecialty, selectedParentSpecialty, specialtyScopeByValue, treatmentGroups])

  const visibleTreatmentGroups = React.useMemo(() => {
    if (normalizedTreatmentSearch.length === 0) {
      return scopedTreatmentGroups
    }

    const selectedTreatmentSet = new Set(treatments)
    return scopedTreatmentGroups
      .map((group) => {
        const options = group.options.filter((option) => {
          if (selectedTreatmentSet.has(option.value)) return true
          return (option.searchLabels ?? [option.plainLabel]).some((label) =>
            label.toLowerCase().includes(normalizedTreatmentSearch),
          )
        })

        if (options.length === 0) return null
        return {
          ...group,
          options,
        }
      })
      .filter((group): group is ListingTreatmentGroup => Boolean(group))
  }, [normalizedTreatmentSearch, scopedTreatmentGroups, treatments])

  const treatmentSummary = React.useMemo(() => {
    const selectedTreatmentLabels = treatments.map((value) => treatmentPlainLabelByValue.get(value) ?? value)
    if (selectedTreatmentLabels.length === 0) return t('allTreatments')
    if (selectedTreatmentLabels.length === 1) return selectedTreatmentLabels[0] ?? t('allTreatments')

    const first = selectedTreatmentLabels[0] ?? t('treatment')
    return `${first} +${selectedTreatmentLabels.length - 1}`
  }, [t, treatments, treatmentPlainLabelByValue])

  const treatmentEmptyStateMessage =
    normalizedTreatmentSearch.length > 0 ? t('noMatchingTreatments') : t('noScopedTreatments')

  const onChangeRef = React.useRef<typeof onChange>(onChange)
  // Update ref synchronously during render (standard pattern for storing latest callback)
  onChangeRef.current = onChange

  const toggleOpenSection = React.useCallback((section: keyof typeof openSections) => {
    setOpenSections((current) => ({
      ...current,
      [section]: !current[section],
    }))
  }, [])

  React.useEffect(() => {
    setPriceRange((currentRange) => clampPriceRange(currentRange, activePriceBounds))
  }, [activePriceBounds])

  React.useEffect(() => {
    if (!specialty) return
    if (specialtyValues.has(specialty)) return

    setSpecialty(null)
    setTreatments([])
    setTreatmentSearch('')
  }, [setTreatmentSearch, specialty, specialtyValues])

  React.useEffect(() => {
    setTreatments((currentTreatments) => {
      const nextTreatments = currentTreatments.filter((value) => treatmentSpecialtyByValue.has(value))
      return hasSameSelectionSequence(currentTreatments, nextTreatments) ? currentTreatments : nextTreatments
    })
  }, [treatmentSpecialtyByValue])

  const handleSpecialtyChange = React.useCallback(
    (nextSpecialty: string | null) => {
      if (nextSpecialty === null) {
        setSpecialty(null)
        setTreatments([])
        setTreatmentSearch('')
        return
      }

      const allowedSpecialties = specialtyScopeByValue.get(nextSpecialty) ?? new Set([nextSpecialty])

      setSpecialty(nextSpecialty)
      setTreatments((currentTreatments) =>
        currentTreatments.filter((value) => {
          const treatmentSpecialty = treatmentSpecialtyByValue.get(value)
          return treatmentSpecialty ? allowedSpecialties.has(treatmentSpecialty) : false
        }),
      )
    },
    [setTreatmentSearch, specialtyScopeByValue, treatmentSpecialtyByValue],
  )

  const handleTreatmentToggle = React.useCallback(
    (treatmentValue: string, checked: boolean) => {
      const treatmentSpecialty = treatmentSpecialtyByValue.get(treatmentValue)
      if (!treatmentSpecialty) {
        setTreatments((currentTreatments) => toggleValueInSelection(currentTreatments, treatmentValue, checked))
        return
      }

      if (checked) {
        if (specialty === null || specialty !== treatmentSpecialty) {
          setSpecialty(treatmentSpecialty)
          setTreatments([treatmentValue])
          return
        }

        setTreatments((currentTreatments) => toggleValueInSelection(currentTreatments, treatmentValue, true))
        return
      }

      setTreatments((currentTreatments) => toggleValueInSelection(currentTreatments, treatmentValue, false))
    },
    [specialty, treatmentSpecialtyByValue],
  )

  React.useEffect(() => {
    if (!onChangeRef.current) return
    const ranges = waitTimes.flatMap((label) => {
      const option = waitTimeByLabel.get(label)
      return option ? [{ minWeeks: option.minWeeks, maxWeeks: option.maxWeeks }] : []
    })

    onChangeRef.current({
      cities,
      specialty,
      waitTimes: ranges,
      treatments,
      priceRange,
      rating,
    })
  }, [cities, priceRange, rating, specialty, treatments, waitTimes, waitTimeByLabel])

  return (
    <ListingFilters.Root
      heading={t('filters')}
      defaultPriceRange={initialPriceRange}
      priceBounds={activePriceBounds}
      defaultRating={initialValues?.rating ?? null}
      onPriceChange={(nextRange) => setPriceRange(clampPriceRange(nextRange, activePriceBounds))}
      onRatingChange={setRating}
    >
      <ListingFilters.Price
        label={t('priceRange')}
        minimumLabel={t('minimumPrice')}
        maximumLabel={t('maximumPrice')}
        formatValue={(value) => t('eurValue', { value })}
        locale={locale}
      />

      {normalizedCityOptions.length > 0 ? (
        <CollapsibleFilterSection
          label={t('city')}
          summary={cities.length > 0 ? t('selected', { count: cities.length }) : t('all')}
          isOpen={openSections.city}
          onToggle={() => toggleOpenSection('city')}
        >
          <div className="space-y-2">
            {normalizedCityOptions.map((option) => (
              <CheckboxWithLabel
                key={option.value}
                label={option.label}
                checked={cities.includes(option.value)}
                disabled={option.disabled}
                onCheckedChange={(checked) => {
                  if (option.disabled) return
                  setCities((currentCities) => toggleValueInSelection(currentCities, option.value, checked))
                }}
              />
            ))}
          </div>
        </CollapsibleFilterSection>
      ) : null}

      {normalizedWaitTimeOptions.length > 0 ? (
        <CollapsibleFilterSection
          label={t('waitTime')}
          summary={waitTimes.length > 0 ? t('selected', { count: waitTimes.length }) : t('all')}
          isOpen={openSections.waitTime}
          onToggle={() => toggleOpenSection('waitTime')}
        >
          <div className="space-y-2">
            {normalizedWaitTimeOptions.map((option) => (
              <CheckboxWithLabel
                key={option.value}
                label={option.label}
                checked={waitTimes.includes(option.value)}
                onCheckedChange={(checked) =>
                  setWaitTimes((currentWaitTimes) => toggleValueInSelection(currentWaitTimes, option.value, checked))
                }
              />
            ))}
          </div>
        </CollapsibleFilterSection>
      ) : null}

      {specialtyOptions.length > 0 ? (
        <>
          <CollapsibleFilterSection
            label={t('medicalSpecialty')}
            summary={
              selectedParentSpecialty
                ? (specialtyOptionByValue.get(selectedParentSpecialty)?.label ?? selectedParentSpecialty)
                : t('all')
            }
            isOpen={openSections.medicalSpecialty}
            onToggle={() => toggleOpenSection('medicalSpecialty')}
          >
            <div className="space-y-2" role="radiogroup" aria-label={t('medicalSpecialty')}>
              <RadioOptionWithLabel
                name={medicalSpecialtyGroupName}
                label={t('allSpecialties')}
                checked={specialty === null}
                onSelect={() => {
                  handleSpecialtyChange(null)
                }}
              />

              {parentSpecialtyOptions.map((option) => (
                <RadioOptionWithLabel
                  key={option.value}
                  name={medicalSpecialtyGroupName}
                  label={option.label}
                  checked={selectedParentSpecialty === option.value}
                  onSelect={() => {
                    handleSpecialtyChange(option.value)
                  }}
                />
              ))}
            </div>
          </CollapsibleFilterSection>

          <CollapsibleFilterSection
            label={t('subspecialty')}
            summary={
              selectedChildSpecialty
                ? (specialtyOptionByValue.get(selectedChildSpecialty)?.label ?? selectedChildSpecialty)
                : t('all')
            }
            isOpen={openSections.subspecialty}
            onToggle={() => toggleOpenSection('subspecialty')}
          >
            <div className="space-y-2" role="radiogroup" aria-label={t('subspecialty')}>
              <RadioOptionWithLabel
                name={subspecialtyGroupName}
                label={t('allSubspecialties')}
                checked={selectedChildSpecialty === null}
                onSelect={() => {
                  handleSpecialtyChange(selectedParentSpecialty)
                }}
              />

              {visibleChildSpecialtyOptions.map((option) => (
                <RadioOptionWithLabel
                  key={option.value}
                  name={subspecialtyGroupName}
                  label={option.label}
                  checked={selectedChildSpecialty === option.value}
                  onSelect={() => {
                    handleSpecialtyChange(option.value)
                  }}
                />
              ))}

              {visibleChildSpecialtyOptions.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('chooseSpecialty')}</p>
              ) : null}
            </div>
          </CollapsibleFilterSection>
        </>
      ) : null}

      {treatmentGroups.length > 0 ? (
        <CollapsibleFilterSection
          label={t('treatment')}
          summary={treatmentSummary}
          isOpen={treatmentIsOpen}
          onToggle={() => setOpenSections((current) => ({ ...current, treatment: !treatmentIsOpen }))}
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Label htmlFor={treatmentSearchId} className="sr-only">
                {t('searchTreatments')}
              </Label>
              <Input
                ref={treatmentSearchInput}
                id={treatmentSearchId}
                type="text"
                value={treatmentSearch}
                placeholder={t('searchTreatments')}
                onChange={(event) => setTreatmentSearch(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  if (treatmentSearch.length === 0) return
                  event.preventDefault()
                  clearTreatmentSearch()
                }}
              />
              {treatmentSearch.length > 0 ? (
                <button
                  type="button"
                  className="cursor-pointer rounded-md border border-border bg-background px-2 py-2 text-xs font-medium text-foreground hover:bg-muted"
                  onClick={clearTreatmentSearch}
                  aria-label={t('clearSearch')}
                >
                  {t('clear')}
                </button>
              ) : null}
            </div>

            {visibleTreatmentGroups.length === 0 ? (
              <p className="text-xs text-muted-foreground">{treatmentEmptyStateMessage}</p>
            ) : null}

            {visibleTreatmentGroups.map((group) => (
              <div key={group.specialty.value} className="space-y-2">
                {selectedChildSpecialty === null ? (
                  <p className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                    {group.specialty.label}
                  </p>
                ) : null}

                <div className="space-y-2">
                  {group.options.map((option) => (
                    <CheckboxWithLabel
                      key={option.value}
                      label={option.label}
                      checked={treatments.includes(option.value)}
                      disabled={Boolean(option.disabled)}
                      onCheckedChange={(checked) => {
                        if (option.disabled) return
                        handleTreatmentToggle(option.value, checked)
                      }}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </CollapsibleFilterSection>
      ) : null}

      <ListingFilters.Rating label={t('minimumRating')} allLabel={t('all')} locale={locale} />
    </ListingFilters.Root>
  )
}
