import type { VerificationBadgeVariant } from '@/components/atoms/verification-badge'
import type { FreshnessSignals } from '@/utilities/freshness'
import type { Clinic } from '@/payload-types'
import type { ListingComparisonQueryState } from '@/utilities/listingComparison/queryState'

export type FilterOption = {
  value: string
  label: string
  disabled?: boolean
}

export type SpecialtyFilterOption = FilterOption & {
  depth: number
  parentValue: string | null
}

export type TreatmentFilterOption = FilterOption & {
  plainLabel: string
  searchLabels?: string[]
}

export type TreatmentFilterGroup = {
  specialty: SpecialtyFilterOption
  options: TreatmentFilterOption[]
}

export type SpecialtyContext = {
  selected: SpecialtyFilterOption[]
  breadcrumbs: Array<{ label: string; href: string }>
}

export type PaginationMeta = {
  page: number
  perPage: number
  totalPages: number
  totalResults: number
  totalAvailableResults: number
}

export type ListingComparisonResult = {
  id: number
  name: string
  location: string
  locationHref?: string
  media: { src: string; alt?: string }
  verification: { variant: VerificationBadgeVariant }
  rating: { value: number; count: number }
  tags: string[]
  priceFrom?: { value: number; currency: 'EUR' }
  actions: { details: { href: string } }
}

export type ListingComparisonServerData = {
  results: ListingComparisonResult[]
  filterOptions: {
    cities: FilterOption[]
    specialties: SpecialtyFilterOption[]
    treatments: TreatmentFilterGroup[]
    waitTimes: Array<{ label: string; minWeeks: number; maxWeeks?: number }>
  }
  priceBounds: {
    min: number
    max: number
  }
  queryState: ListingComparisonQueryState
  pagination: PaginationMeta
  specialtyContext: SpecialtyContext
  metrics: {
    verifiedClinics: number
    treatmentTypes: number
    cities: number
    priceEntries: number
  }
  freshness: FreshnessSignals
}

export type CityMeta = {
  id: number
  name: string
  slug: string
}

export type TreatmentMeta = {
  id: number
  name: string
  searchLabels?: string[]
  displayName?: unknown
  slug: string
  medicalSpecialtyId: number | null
}

export type SpecialtyMeta = {
  id: number
  name: string
  displayName?: unknown
  slug: string
  parentId: number | null
}

export type ScopedClinicRow = {
  clinic: Pick<Clinic, 'id' | 'name' | 'averageRating' | 'verification'>
  cityId: number | null
  priceFrom: number | null
}

export type ClinicRow = ScopedClinicRow & ClinicPresentationMeta & { clinic: Clinic }

export type ClinicPresentationMeta = {
  cityId: number | null
  location: string
  locationHref?: string
}
