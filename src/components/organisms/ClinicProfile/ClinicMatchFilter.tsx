'use client'

import * as React from 'react'
import { Button } from '@/components/atoms/button'
import type { ClinicDetailDoctor, ClinicDetailTreatment } from '@/features/clinicDetail/contracts'
import { useClinicProfileCopy } from './clinicProfileCopy'

type MatchFilter = {
  referenceId: string
  label: string
  toggleLabel: string
  expanded: boolean
  matches: (id: string) => boolean
  toggle: () => void
}

export const ClinicMatchContext = React.createContext<{ doctor?: MatchFilter; treatment?: MatchFilter }>({})

function useExpanded(referenceId?: string) {
  const [reference, setReference] = React.useState(referenceId)
  const [expanded, setExpanded] = React.useState(false)
  if (reference !== referenceId) {
    setReference(referenceId)
    setExpanded(false)
  }
  return { expanded, toggle: () => setExpanded(!expanded) }
}

export function useClinicMatches(
  treatments: ClinicDetailTreatment[],
  doctor?: ClinicDetailDoctor,
  treatment?: ClinicDetailTreatment,
) {
  const copy = useClinicProfileCopy()
  const labels = copy.directory
  const doctorView = useExpanded(treatment?.id)
  const treatmentView = useExpanded(doctor?.id)
  const doctorIds = new Set(treatment?.doctorIds)
  const treatmentIds = new Set(
    doctor ? treatments.filter((item) => item.doctorIds?.includes(doctor.id)).map((item) => item.id) : [],
  )
  return {
    doctor: treatment && {
      ...doctorView,
      referenceId: treatment.id,
      label: doctorView.expanded ? labels.allDoctors(treatment.name) : labels.matchingDoctors(treatment.name),
      toggleLabel: doctorView.expanded ? labels.showMatchingDoctors : copy.doctors.viewAll,
      matches: (id: string) => doctorIds.has(id),
    },
    treatment: doctor && {
      ...treatmentView,
      referenceId: doctor.id,
      label: treatmentView.expanded ? labels.allTreatments(doctor.name) : labels.matchingTreatments(doctor.name),
      toggleLabel: treatmentView.expanded ? labels.showMatchingTreatments : copy.treatments.viewAll,
      matches: (id: string) => treatmentIds.has(id),
    },
  }
}

export function ClinicMatchFilter({
  filter,
  picker,
  onToggle,
}: {
  filter: MatchFilter
  picker?: boolean
  onToggle: () => void
}) {
  const { directory } = useClinicProfileCopy()
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 [overflow-wrap:anywhere] text-secondary ${picker ? 'px-3 pt-2 pb-1 text-xs' : 'mb-2 text-sm'}`}
    >
      <span className="min-w-0 flex-auto basis-32 leading-relaxed">
        {filter.label}
        {filter.expanded && (
          <span className="block text-xs">{picker ? directory.searchApplies : directory.filtersApply}</span>
        )}
      </span>
      <Button
        type="button"
        variant="link"
        className="h-auto min-h-11 max-w-full items-center p-0 text-left text-[13px] font-bold whitespace-normal"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          filter.toggle()
          onToggle()
        }}
      >
        {filter.toggleLabel}
      </Button>
    </div>
  )
}
