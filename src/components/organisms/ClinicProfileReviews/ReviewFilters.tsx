import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

import { Button } from '@/components/atoms/button'
import { useClinicProfileCopy } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import type { ClinicReviewNavigation } from './ClinicProfileReviews'

type Props = {
  navigation?: ClinicReviewNavigation
  doctorsByTreatment?: Record<string, string[]>
  doctor: string
  treatment: string
  rating: string
  sort: string
  onDoctor: (value: string) => void
  onTreatment: (value: string, clearDoctor: boolean) => void
  onRating: (value: string) => void
  onSort: (value: string) => void
}

function FilterSelect({
  label,
  name,
  value,
  onChange,
  children,
  sort,
}: {
  label: string
  name: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
  sort?: boolean
}) {
  return (
    <label
      className={`relative min-w-0 text-left text-xs font-normal text-secondary/75 ${sort ? 'col-start-2 row-start-1 @[600px]:col-auto @[600px]:row-auto' : ''}`}
    >
      <span className={sort ? 'sr-only @[600px]:not-sr-only' : undefined}>{label}</span>
      <select
        aria-label={name}
        className={`block h-12 w-full appearance-none truncate rounded-full border border-input bg-transparent pr-9 pl-4 text-[13px] font-normal text-secondary focus-visible:ring-2 focus-visible:ring-ring ${sort ? '@[600px]:mt-2' : 'mt-2'}`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-4 bottom-4 size-4 text-secondary" />
    </label>
  )
}

export function ReviewFilters({
  navigation,
  doctorsByTreatment,
  doctor,
  treatment,
  rating,
  sort,
  onDoctor,
  onTreatment,
  onRating,
  onSort,
}: Props) {
  const copy = useClinicProfileCopy()
  const groupId = useId()
  const [open, setOpen] = useState(false)
  const doctorsFor = (id: string) => {
    const doctors = navigation?.doctors ?? []
    if (id === 'all') return doctors
    const assigned = navigation?.treatments.find((item) => item.id === id)?.doctorIds ?? []
    const allowed = new Set([...assigned, ...(doctorsByTreatment?.[id] ?? [])])
    return doctors.filter((item) => allowed.has(item.id))
  }
  const summary = [
    [copy.review.form.treatment, navigation?.treatments.find((item) => item.id === treatment)?.name],
    [copy.review.form.doctor, navigation?.doctors.find((item) => item.id === doctor)?.name],
    [copy.trust.rating, rating !== 'all' ? copy.reviews.stars(Number(rating)) : undefined],
  ].filter(([, value]) => value)
  const count = summary.length
  return (
    <div className="@container mt-4">
      <div
        className={`grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-start gap-3 @[600px]:grid-cols-2 ${navigation ? '@[800px]:grid-cols-[minmax(0,1.4fr)_minmax(0,1.3fr)_minmax(0,.9fr)_minmax(0,1fr)]' : ''}`}
      >
        <Button
          type="button"
          variant="outline"
          className="col-start-1 row-start-1 min-h-12 gap-1.5 rounded-full bg-transparent px-2 font-normal text-secondary hover:bg-transparent motion-reduce:transition-none @[600px]:hidden"
          aria-expanded={open}
          aria-controls={groupId}
          onClick={() => setOpen(!open)}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" /> {copy.listing.filters}
          {count > 0 ? ` (${copy.number(count)})` : ''}
        </Button>
        <div
          id={groupId}
          onFocusCapture={() => setOpen(true)}
          className={`${open ? 'grid' : 'hidden'} col-span-2 min-w-0 grid-cols-1 gap-3 pt-1 @[600px]:contents`}
        >
          {navigation && (
            <>
              <FilterSelect
                name={copy.reviews.filterTreatment}
                label={copy.review.form.treatment}
                value={treatment}
                onChange={(value) =>
                  onTreatment(value, doctor !== 'all' && !doctorsFor(value).some((item) => item.id === doctor))
                }
              >
                <option value="all">{copy.reviews.allTreatments}</option>
                {navigation.treatments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect
                name={copy.reviews.filterDoctor}
                label={copy.review.form.doctor}
                value={doctor}
                onChange={onDoctor}
              >
                <option value="all">{copy.reviews.allDoctors}</option>
                {doctorsFor(treatment).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </FilterSelect>
            </>
          )}
          <FilterSelect name={copy.reviews.filterRating} label={copy.trust.rating} value={rating} onChange={onRating}>
            <option value="all">{copy.reviews.allRatings}</option>
            {[5, 4, 3, 2, 1].map((value) => (
              <option key={value} value={value}>
                {copy.reviews.stars(value)}
              </option>
            ))}
          </FilterSelect>
        </div>
        <FilterSelect name={copy.reviews.sort} label={copy.reviews.sortBy} value={sort} onChange={onSort} sort>
          <option value="newest">{copy.reviews.recent}</option>
          <option value="highest">{copy.listing.highestRated}</option>
          <option value="lowest">{copy.reviews.lowestRated}</option>
        </FilterSelect>
      </div>
      {count > 0 && (
        <ul
          role="list"
          aria-label={copy.reviews.activeFilters}
          className="mt-3 text-xs leading-relaxed [overflow-wrap:anywhere] text-secondary"
        >
          {summary.map(([label, value], index) => (
            <li className="inline" key={label}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              {label}: {value}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
