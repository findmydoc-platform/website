'use client'

import { useClinicProfileCopy } from './clinicProfileCopy'
import * as React from 'react'
import { ArrowRight, Check, ChevronsUpDown, Search, SlidersHorizontal, Stethoscope, X } from 'lucide-react'
import { Button } from '@/components/atoms/button'
import { Heading } from '@/components/atoms/Heading'
import type { ClinicDetailDoctor, ClinicDetailTreatment } from '@/features/clinicDetail/contracts'
import { ClinicMatchContext, ClinicMatchFilter } from './ClinicMatchFilter'
import { ClinicProfileDoctorCard } from './ClinicProfileDoctorCard'
import { ClinicProfilePagination } from './ClinicProfilePagination'
import motion from './ClinicProfileMotion.module.css'
import { matchesClinicSearch, visibleSpecialty } from './clinicProfileDisplay'
import { cancelClinicMotionOnReduce, clinicMotionPreference } from './clinicProfileMotion'

const treatmentCategory = (item: ClinicDetailTreatment | ClinicDetailDoctor | undefined) =>
  item && 'category' in item ? item.category : undefined

const directoryCategory = (item: ClinicDetailTreatment | ClinicDetailDoctor) =>
  'image' in item ? visibleSpecialty(item.specialty) : item.category || ''

type ClinicProfileDirectoryProps = {
  selectedId: string | null
  inPanel?: boolean
  onSelect: (id: string) => void
  onOpen: (id: string, element: HTMLElement) => void
} & ({ type: 'treatments'; items: ClinicDetailTreatment[] } | { type: 'doctors'; items: ClinicDetailDoctor[] })
export function ClinicProfileDirectory(props: ClinicProfileDirectoryProps) {
  const copy = useClinicProfileCopy()
  const [query, setQuery] = React.useState('')
  const [category, setCategory] = React.useState('all')
  const [page, setPage] = React.useState(1)
  const [filterCue, setFilterCue] = React.useState(0)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const pendingPageFocus = React.useRef<number | null>(null)
  const observeMotion = React.useCallback((directory: HTMLDivElement | null) => {
    if (directory) return cancelClinicMotionOnReduce(() => setFilterCue(0))
  }, [])
  const { type, items, selectedId, onSelect, onOpen, inPanel } = props
  const filter = React.useContext(ClinicMatchContext)[type === 'doctors' ? 'doctor' : 'treatment']
  const [referenceId, setReferenceId] = React.useState(filter?.referenceId)
  if (referenceId !== filter?.referenceId) {
    setReferenceId(filter?.referenceId)
    setPage(1)
    if (filter && category !== 'all') {
      const available = items.filter((item) => filter.matches(item.id))
      if (available.length && !available.some((item) => directoryCategory(item) === category)) setCategory('all')
    }
  }
  const categories = [...new Set(items.map(directoryCategory).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, copy.locale),
  )
  const filtered = items.filter((item) => {
    const field = directoryCategory(item)
    const languages = 'languages' in item ? item.languages?.join(' ') || '' : ''
    return (
      (!filter || filter.expanded || filter.matches(item.id)) &&
      (category === 'all' || category === field) &&
      matchesClinicSearch([item.name, field, languages], query, copy.locale)
    )
  })
  const pages = Math.ceil(filtered.length / 6)
  const currentPage = Math.min(page, Math.max(1, pages))
  const focusPageResults = React.useCallback(
    (results: HTMLParagraphElement | null) => {
      if (!results || pendingPageFocus.current !== currentPage) return
      pendingPageFocus.current = null
      results.focus()
    },
    [currentPage],
  )
  const shown = inPanel ? filtered : filtered.slice((currentPage - 1) * 6, currentPage * 6)
  const label = type === 'doctors' ? copy.doctors.tab : copy.treatments.heading
  const confirmFilter = () => {
    if (!clinicMotionPreference().matches) setFilterCue((cue) => cue + 1)
  }
  const reset = () => {
    setQuery('')
    setCategory('all')
    setPage(1)
    confirmFilter()
    searchRef.current?.focus({ preventScroll: true })
  }
  return (
    <div ref={observeMotion}>
      {!inPanel ? (
        <Heading
          as="h2"
          size="h3"
          align="left"
          tabIndex={-1}
          className="text-[27px] leading-[1.2] text-secondary md:text-[32px] lg:text-[32px]"
        >
          {label}
        </Heading>
      ) : null}
      {!items.length ? (
        <p className="mt-6 text-secondary/75">
          {type === 'doctors' ? copy.directory.noDoctors : copy.directory.noTreatments}
        </p>
      ) : (
        <>
          {filter && (
            <div className={inPanel ? undefined : 'mt-6'}>
              <ClinicMatchFilter
                filter={filter}
                onToggle={() => {
                  setPage(1)
                  confirmFilter()
                }}
              />
            </div>
          )}
          <div className={`flex flex-col gap-3 sm:flex-row ${inPanel || filter ? '' : 'mt-6'}`}>
            <div className="relative flex-1">
              <label>
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-3.5 left-4 size-5 text-secondary/75"
                />
                <span className="sr-only">
                  {type === 'doctors' ? copy.directory.searchDoctors : copy.listing.searchTreatments}
                </span>
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={type === 'doctors' ? copy.directory.searchDoctors : copy.listing.searchTreatments}
                  className="h-12 w-full appearance-none rounded-full border border-input bg-transparent pr-12 pl-12 text-sm font-normal text-secondary outline-primary placeholder:text-foreground/65 [&::-webkit-search-cancel-button]:hidden"
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setPage(1)
                    setFilterCue(0)
                  }}
                />
              </label>
              {query ? (
                <Button
                  shape="pill"
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute top-0.5 right-1 size-11 text-foreground hover:bg-transparent hover:text-foreground"
                  aria-label={copy.directory.clearSearch}
                  onClick={() => {
                    setQuery('')
                    setPage(1)
                    setFilterCue(0)
                    searchRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <X aria-hidden="true" strokeWidth={1.7} className="size-4" />
                </Button>
              ) : null}
            </div>
            <label className="relative w-full max-w-60 shrink-0 sm:w-48">
              <span className="sr-only">{copy.directory.filterSpecialty}</span>
              <SlidersHorizontal
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-foreground/75"
              />
              <select
                value={category}
                className="block h-12 w-full appearance-none rounded-full border border-input bg-transparent pr-9 pl-10 text-sm font-normal text-secondary outline-primary"
                onChange={(event) => {
                  setCategory(event.target.value)
                  setPage(1)
                  confirmFilter()
                }}
              >
                <option value="all">{copy.listing.allSpecialties}</option>
                {categories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <ChevronsUpDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-secondary"
              />
            </label>
          </div>
          <p
            ref={focusPageResults}
            tabIndex={-1}
            role="status"
            className="mt-4 text-[11px] leading-relaxed text-foreground/80"
          >
            <span key={filterCue} className={filterCue ? `rounded ${motion.filterUpdated}` : undefined}>
              {filtered.length
                ? inPanel
                  ? filtered.length
                  : copy.directory.range(
                      (currentPage - 1) * 6 + 1,
                      Math.min(currentPage * 6, filtered.length),
                      filtered.length,
                    )
                : '0'}{' '}
              {label.toLowerCase()}
            </span>
          </p>
          {shown.length ? (
            <div className="@container mt-4">
              {shown.map((item, index) =>
                'image' in item ? (
                  <ClinicProfileDoctorCard
                    key={item.id}
                    item={item}
                    compact
                    incompatible={filter && !filter.matches(item.id)}
                    selected={selectedId === item.id}
                    onOpen={(element) => onOpen(item.id, element)}
                    onSelect={() => onSelect(item.id)}
                  />
                ) : (
                  <React.Fragment key={item.id}>
                    {item.category && (index === 0 || treatmentCategory(shown[index - 1]) !== item.category) ? (
                      <Heading
                        as="h3"
                        size="h6"
                        align="left"
                        className="mt-5 flex items-center gap-2 px-3 text-sm font-semibold text-foreground/80 md:text-sm lg:text-sm @min-[480px]:px-0"
                      >
                        <Stethoscope aria-hidden="true" className="size-4 shrink-0 text-primary" /> {item.category}
                      </Heading>
                    ) : null}
                    <article
                      className={`border-b border-border px-3 py-4 motion-safe:transition-colors motion-safe:duration-160 motion-reduce:transition-none @min-[480px]:min-h-[120px] @min-[480px]:px-0 @min-[480px]:py-[18px] ${selectedId === item.id ? 'bg-primary/5' : ''}`}
                    >
                      <div className="grid gap-y-1 @min-[480px]:grid-cols-[minmax(0,1fr)_auto] @min-[480px]:gap-x-5">
                        <div className="min-w-0">
                          <Heading
                            as={item.category ? 'h4' : 'h3'}
                            size="h5"
                            align="left"
                            className="mt-1 text-[19px] leading-tight break-words text-secondary md:text-[19px] lg:text-[19px]"
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="clear"
                              className={`${motion.detailName} min-h-8 max-w-full justify-start text-left whitespace-normal text-secondary hover:bg-transparent hover:underline hover:underline-offset-4`}
                              onClick={(event) => onOpen(item.id, event.currentTarget)}
                            >
                              {item.name}
                            </Button>
                          </Heading>
                          {item.offerDetails?.summary ? (
                            <p
                              className={`${motion.quietText} mt-1 line-clamp-3 text-sm leading-[1.6] [overflow-wrap:anywhere]`}
                            >
                              {item.offerDetails.summary}
                            </p>
                          ) : null}
                        </div>
                        {item.priceFrom != null ? (
                          <strong className="text-sm text-secondary @min-[480px]:pt-2 @min-[480px]:text-[15px]">
                            {copy.treatmentsPrice(item.priceFrom)}
                          </strong>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-6">
                        <Button
                          type="button"
                          variant="link"
                          className="h-auto min-h-11 items-center gap-2 p-0 text-[13px] font-bold"
                          aria-label={copy.treatments.detailsFor(item.name)}
                          onClick={(event) => onOpen(item.id, event.currentTarget)}
                        >
                          {copy.treatments.details}{' '}
                          <ArrowRight aria-hidden="true" strokeWidth={1.7} className="size-4 shrink-0" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-auto min-h-11 px-0 py-0 text-[13px] font-normal hover:bg-transparent motion-reduce:transition-none"
                          aria-label={
                            selectedId === item.id
                              ? copy.inquiry.selectedFor(item.name)
                              : copy.treatments.selectFor(item.name)
                          }
                          aria-pressed={selectedId === item.id}
                          onClick={() => onSelect(item.id)}
                        >
                          {selectedId === item.id ? (
                            <>
                              <Check aria-hidden="true" />
                              {copy.directory.selected}
                            </>
                          ) : (
                            copy.directory.selectTreatment
                          )}
                        </Button>
                      </div>
                    </article>
                  </React.Fragment>
                ),
              )}
            </div>
          ) : (
            <div className="py-10 text-center">
              <p>{type === 'doctors' ? copy.directory.noMatchingDoctors : copy.directory.noMatchingTreatments}</p>
              <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={reset}>
                {copy.directory.resetFilters}
              </Button>
            </div>
          )}
          {!inPanel ? (
            <ClinicProfilePagination
              page={currentPage}
              pageCount={pages}
              label={type === 'doctors' ? copy.directory.doctorPages : copy.directory.treatmentPages}
              onChange={(nextPage) => {
                pendingPageFocus.current = nextPage
                setPage(nextPage)
              }}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
