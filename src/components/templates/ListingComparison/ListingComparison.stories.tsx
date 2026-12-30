import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { getListingFilterMessages } from '@/features/listingComparison/filterCopy'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import * as React from 'react'

import type { ListingCardData } from '@/components/organisms/Listing'
import { ListingComparison } from '@/components/templates/ListingComparison/Component'
import { ListingComparisonFilters } from '@/app/(frontend)/listing-comparison/ListingComparisonFilters.client'
import { sortListingComparison, SORT_OPTIONS, type SortOption } from '@/utilities/listingComparison/sort'
import { SortControl } from '@/components/molecules/SortControl'
import { DISCLAIMER_COPY } from '@/utilities/legal/disclaimers'
import { withViewportStory } from '@/stories/utils/viewportMatrix'
import {
  applyListingComparisonLocalFilters,
  type ListingComparisonFilterState,
} from '@/stories/utils/listingComparisonLocalFilters'
import { storyClinicImages } from '@/stories/fixtures/assets'

import {
  clinicFilterOptions,
  clinicResults,
  clinicTrust,
  makeClinic,
  makeClinicList,
} from '@/stories/fixtures/listings'

const meta = {
  title: 'Domain/Listing/Templates/ListingComparison',
  component: ListingComparison,
  parameters: {
    layout: 'fullscreen',
  },
  tags: ['autodocs', 'domain:listing', 'layer:template', 'status:stable', 'used-in:route:/listing-comparison'],
} satisfies Meta<typeof ListingComparison>

export default meta
type Story = StoryObj<typeof meta>

const baseHero = {
  title: 'Compare clinic prices',
  subtitle: 'Transparent pricing for medical treatments near you',
  features: ['Structured clinic profiles', 'Listed price fields', 'Direct clinic contact'],
  bulletStyle: 'circle' as const,
}

type FilterState = {
  cities: ListingComparisonFilterState['cities']
  specialty: ListingComparisonFilterState['specialty']
  waitTimes: ListingComparisonFilterState['waitTimes']
  treatments: ListingComparisonFilterState['treatments']
  priceRange: ListingComparisonFilterState['priceRange']
  rating: ListingComparisonFilterState['rating']
}

type TemplateArgs = React.ComponentProps<typeof ListingComparison>

const storySpecialtyOptions = [
  { value: 'cosmetic-surgery', label: 'Cosmetic Surgery', depth: 0, parentValue: null },
  { value: 'dental', label: 'Dental', depth: 0, parentValue: null },
  { value: 'eyes', label: 'Eyes', depth: 0, parentValue: null },
  { value: 'hair', label: 'Hair', depth: 0, parentValue: null },
  { value: 'orthopedics', label: 'Orthopedics', depth: 0, parentValue: null },
  { value: 'skin', label: 'Skin', depth: 0, parentValue: null },
  { value: 'body-contouring', label: 'Body Contouring', depth: 1, parentValue: 'cosmetic-surgery' },
  { value: 'facial-surgery', label: 'Facial Surgery', depth: 1, parentValue: 'cosmetic-surgery' },
  { value: 'general-dentistry', label: 'General Dentistry', depth: 1, parentValue: 'dental' },
  { value: 'implants', label: 'Implants', depth: 1, parentValue: 'dental' },
  { value: 'cataract-surgery', label: 'Cataract Surgery', depth: 1, parentValue: 'eyes' },
  { value: 'laser-vision-correction', label: 'Laser Vision Correction', depth: 1, parentValue: 'eyes' },
  { value: 'hair-regeneration', label: 'Hair Regeneration', depth: 1, parentValue: 'hair' },
  { value: 'hair-transplant-techniques', label: 'Hair Transplant Techniques', depth: 1, parentValue: 'hair' },
  { value: 'joint-replacement', label: 'Joint Replacement', depth: 1, parentValue: 'orthopedics' },
  { value: 'injectable-aesthetics', label: 'Injectable Aesthetics', depth: 1, parentValue: 'skin' },
  { value: 'skin-resurfacing', label: 'Skin Resurfacing', depth: 1, parentValue: 'skin' },
] as const

const findStorySpecialty = (value: (typeof storySpecialtyOptions)[number]['value']) => {
  const option = storySpecialtyOptions.find((entry) => entry.value === value)
  if (!option) {
    throw new Error(`Missing story specialty option: ${value}`)
  }
  return option
}

const createStoryTreatmentOptions = (labels: readonly string[]) =>
  labels.map((label) => ({ value: label, label, plainLabel: label }))

const storyTreatmentGroups = [
  {
    specialty: findStorySpecialty('body-contouring'),
    options: createStoryTreatmentOptions(['Liposuction', 'Tummy tuck']),
  },
  {
    specialty: findStorySpecialty('facial-surgery'),
    options: createStoryTreatmentOptions(['Rhinoplasty', 'Blepharoplasty']),
  },
  {
    specialty: findStorySpecialty('general-dentistry'),
    options: createStoryTreatmentOptions(['Root canal therapy', 'Tooth extraction']),
  },
  {
    specialty: findStorySpecialty('implants'),
    options: createStoryTreatmentOptions([
      'Dental implant',
      'All-on-4 dental implants',
      'Full-arch dental implant restoration',
    ]),
  },
  {
    specialty: findStorySpecialty('cataract-surgery'),
    options: createStoryTreatmentOptions(['Cataract surgery', 'Lens replacement']),
  },
  {
    specialty: findStorySpecialty('laser-vision-correction'),
    options: createStoryTreatmentOptions(['LASIK eye surgery', 'PRK']),
  },
  {
    specialty: findStorySpecialty('hair-regeneration'),
    options: createStoryTreatmentOptions(['PRP hair therapy', 'Hair mesotherapy']),
  },
  {
    specialty: findStorySpecialty('hair-transplant-techniques'),
    options: createStoryTreatmentOptions(['FUE hair transplant', 'DHI hair transplant']),
  },
  {
    specialty: findStorySpecialty('joint-replacement'),
    options: createStoryTreatmentOptions(['Hip replacement', 'Knee replacement']),
  },
  {
    specialty: findStorySpecialty('injectable-aesthetics'),
    options: createStoryTreatmentOptions(['Botox', 'Dermal fillers']),
  },
  {
    specialty: findStorySpecialty('skin-resurfacing'),
    options: createStoryTreatmentOptions(['Laser skin resurfacing', 'Microneedling']),
  },
] as const

const FilterHarness: React.FC<TemplateArgs> = ({ hero, trust, results = [], emptyState }) => {
  const maxPrice = React.useMemo(() => {
    return results.reduce((currentMax, clinic) => {
      const price = clinic.priceFrom?.value
      if (typeof price !== 'number' || !Number.isFinite(price)) return currentMax
      return Math.max(currentMax, price)
    }, 0)
  }, [results])

  const [filters, setFilters] = React.useState<FilterState>({
    cities: [],
    specialty: null,
    waitTimes: [],
    treatments: [],
    priceRange: [0, maxPrice],
    rating: null,
  })
  const [sortBy, setSortBy] = React.useState<SortOption>('rank')

  const upper = Math.max(Math.min(filters.priceRange[1], maxPrice), 0)
  const lower = Math.min(Math.max(filters.priceRange[0], 0), upper)
  if (filters.priceRange[0] !== lower || filters.priceRange[1] !== upper) {
    setFilters({ ...filters, priceRange: [lower, upper] })
  }

  const filteredResults = React.useMemo(() => applyListingComparisonLocalFilters(results, filters), [filters, results])
  const sortedResults = React.useMemo(() => sortListingComparison(filteredResults, sortBy), [filteredResults, sortBy])

  return (
    <ListingComparison
      hero={hero}
      filters={
        <ListingComparisonFilters
          messages={getListingFilterMessages(englishMessages.website.listingComparison)}
          cityOptions={clinicFilterOptions.cities}
          specialtyOptions={storySpecialtyOptions.map((option) => ({ ...option }))}
          waitTimeOptions={clinicFilterOptions.waitTimes}
          treatmentGroups={storyTreatmentGroups.map((group) => ({
            ...group,
            specialty: { ...group.specialty },
            options: group.options.map((option) => ({ ...option })),
          }))}
          priceBounds={{ min: 0, max: maxPrice }}
          onChange={setFilters}
        />
      }
      results={sortedResults}
      totalResultsCount={sortedResults.length}
      sortControl={<SortControl value={sortBy} onValueChange={setSortBy} options={SORT_OPTIONS} />}
      emptyState={
        emptyState ?? (
          <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
            No clinics match these filters.
          </div>
        )
      }
      trust={trust}
    />
  )
}

const sampleResults: ListingCardData[] = clinicResults
const comparisonTrust = {
  ...clinicTrust,
  disclaimer: {
    copy: DISCLAIMER_COPY.comparisonPages,
    routeLabel: 'Comparison pages',
    variant: 'inline-note' as const,
    surface: 'muted' as const,
    size: 'compact' as const,
    showVariantLabel: false,
  },
}

export const Default: Story = {
  args: {
    hero: {
      ...baseHero,
      media: {
        src: storyClinicImages.listing.exterior,
        alt: 'Bright hospital waiting area',
      },
    },
    filters: undefined,
    results: sampleResults,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    expect(canvas.getByRole('link', { name: /skip to results/i })).toBeInTheDocument()

    expect(canvas.getByLabelText(/clinic results/i)).toBeInTheDocument()
    expect(canvas.getByText('Ring Clinic')).toBeInTheDocument()
    expect(canvas.getByText(DISCLAIMER_COPY.comparisonPages)).toBeInTheDocument()

    await userEvent.click(canvas.getByRole('checkbox', { name: 'Berlin' }))

    await waitFor(() => {
      expect(canvas.queryByText('Ring Clinic')).not.toBeInTheDocument()
      expect(canvas.getByText('Berlin University Hospital')).toBeInTheDocument()
    })
  },
}

export const EmptyResults: Story = {
  args: {
    hero: baseHero,
    filters: undefined,
    results: [],
    trust: comparisonTrust,
    emptyState: (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        No results yet. Adjust filters or connect the search API.
      </div>
    ),
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    expect(canvas.getByText(/no results yet/i)).toBeInTheDocument()
  },
}

export const NoHeroMedia: Story = {
  args: {
    hero: {
      ...baseHero,
      subtitle: 'Same layout, no hero media provided',
      features: ['Edge case coverage', 'No asset dependency'],
    },
    filters: undefined,
    results: sampleResults,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
}

export const LongResultsList: Story = {
  args: {
    hero: {
      ...baseHero,
      subtitle: 'Stress test: long results list',
      features: ['Scroll behavior', 'Card spacing'],
      media: {
        src: storyClinicImages.listing.exterior,
        alt: 'Bright hospital waiting area',
      },
    },
    filters: undefined,
    results: makeClinicList(18),
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const heading = canvas.getByRole('heading', { name: /#18$/ })
    heading.scrollIntoView({ behavior: 'instant', block: 'center' })

    await waitFor(() => {
      const { top, bottom, left, right } = heading.getBoundingClientRect()
      const viewport = canvasElement.ownerDocument.documentElement
      expect(top).toBeGreaterThanOrEqual(0)
      expect(bottom).toBeLessThanOrEqual(viewport.clientHeight)
      expect(left).toBeGreaterThanOrEqual(0)
      expect(right).toBeLessThanOrEqual(viewport.clientWidth)
      expect(heading).toBeVisible()
    })
  },
}

export const NoFiltersPanel: Story = {
  args: {
    hero: {
      ...baseHero,
      subtitle: 'Edge case: no filters panel provided',
      features: ['Template resilience'],
    },
    filters: null,
    results: sampleResults,
    trust: comparisonTrust,
  },
}

export const FilterByHighRating: Story = {
  args: {
    hero: {
      ...baseHero,
      media: {
        src: storyClinicImages.listing.exterior,
        alt: 'Bright hospital waiting area',
      },
    },
    filters: undefined,
    results: sampleResults,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await userEvent.click(canvas.getByRole('button', { name: '4.5+ ★' }))

    await waitFor(() => expect(canvas.queryByText('Ring Clinic')).not.toBeInTheDocument())

    expect(canvas.getByText('Munich Medical Center')).toBeInTheDocument()
  },
}

export const FilterByShortWaitTime: Story = {
  args: {
    hero: baseHero,
    filters: undefined,
    results: sampleResults,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await userEvent.click(canvas.getByRole('button', { name: /^Wait time/ }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Up to 2 weeks' }))

    await waitFor(() => {
      expect(canvas.queryByText('Dortmund Care Hospital')).not.toBeInTheDocument()
      expect(canvas.getByText('Hamburg Coastal Clinic')).toBeInTheDocument()
    })
  },
}

export const FilterByTreatmentHipReplacement: Story = {
  args: {
    hero: baseHero,
    filters: undefined,
    results: sampleResults,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await userEvent.click(canvas.getByRole('button', { name: /^Treatment/ }))
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Hip replacement' }))

    await waitFor(() => {
      expect(canvas.queryByText('Munich Medical Center')).not.toBeInTheDocument()
      expect(canvas.getByText('Hamburg Coastal Clinic')).toBeInTheDocument()
    })
  },
}

const sortableClinics = [
  makeClinic({
    id: 'sort-a',
    name: 'Clinic A',
    priceFrom: { value: 300, currency: 'EUR', label: 'From' },
    rating: { value: 4, count: 10 },
  }),
  makeClinic({
    id: 'sort-b',
    name: 'Clinic B',
    priceFrom: { value: 100, currency: 'EUR', label: 'From' },
    rating: { value: 3, count: 10 },
  }),
  makeClinic({
    id: 'sort-c',
    name: 'Clinic C',
    priceFrom: { value: 200, currency: 'EUR', label: 'From' },
    rating: { value: 5, count: 10 },
  }),
]

export const SortByPrice: Story = {
  args: {
    hero: {
      ...baseHero,
      subtitle: 'Sort clinics by price (low to high)',
      media: {
        src: storyClinicImages.listing.exterior,
        alt: 'Bright hospital waiting area',
      },
    },
    filters: undefined,
    results: sortableClinics,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const doc = within(canvasElement.ownerDocument.body)

    expect(canvas.getByRole('status')).toBeInTheDocument()

    const sortTrigger = canvas.getByRole('combobox', { name: /sort/i })
    await userEvent.click(sortTrigger)

    const priceOption = await doc.findByRole('option', { name: /price: low to high/i })
    await userEvent.click(priceOption)

    await waitFor(() => {
      const articles = canvas.getAllByRole('article')
      expect(articles).toHaveLength(3)
      expect(within(articles[0]!).getByRole('heading', { name: 'Clinic B' })).toBeVisible()
      expect(within(articles[1]!).getByRole('heading', { name: 'Clinic C' })).toBeVisible()
      expect(within(articles[2]!).getByRole('heading', { name: 'Clinic A' })).toBeVisible()
    })
  },
}

export const SortByRating: Story = {
  args: {
    hero: {
      ...baseHero,
      subtitle: 'Sort clinics by highest rating',
      media: {
        src: storyClinicImages.listing.exterior,
        alt: 'Bright hospital waiting area',
      },
    },
    filters: undefined,
    results: sortableClinics,
    trust: comparisonTrust,
  },
  render: (args) => <FilterHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const doc = within(canvasElement.ownerDocument.body)

    const sortTrigger = canvas.getByRole('combobox', { name: /sort/i })
    await userEvent.click(sortTrigger)

    const ratingOption = await doc.findByRole('option', { name: /highest rated/i })
    await userEvent.click(ratingOption)

    await waitFor(() => {
      const articles = canvas.getAllByRole('article')
      expect(articles).toHaveLength(3)
      expect(within(articles[0]!).getByRole('heading', { name: 'Clinic C' })).toBeVisible()
      expect(within(articles[1]!).getByRole('heading', { name: 'Clinic A' })).toBeVisible()
      expect(within(articles[2]!).getByRole('heading', { name: 'Clinic B' })).toBeVisible()
    })
  },
}

export const Default320: Story = {
  ...withViewportStory(Default, 'public320', 'Default / 320'),
  play: async (context) => {
    await Default.play?.(context)
    const canvas = within(context.canvasElement)
    const treatment = 'Full-arch dental implant restoration'
    const toggle = canvas.getByRole('button', { name: /^Treatment/ })

    await userEvent.click(toggle)
    await userEvent.click(canvas.getByRole('checkbox', { name: treatment }))
    await userEvent.click(toggle)

    const summary = within(toggle).getByText(treatment)
    const expand = within(toggle).getByText('+')
    expect(summary).toBeVisible()
    expect(summary.scrollWidth).toBeLessThanOrEqual(summary.clientWidth)
    expect(expand).toBeVisible()
    const expandBounds = expand.getBoundingClientRect()
    expect(summary.getBoundingClientRect().right).toBeLessThanOrEqual(expandBounds.left)
    expect(expandBounds.right).toBeLessThanOrEqual(toggle.getBoundingClientRect().right)

    await userEvent.click(toggle)
    const selected = canvas.getByRole('checkbox', { name: treatment })
    expect(selected).toBeChecked()
    await userEvent.click(selected)
    await userEvent.click(toggle)
    expect(toggle).not.toHaveTextContent(treatment)
  },
}
export const Default375: Story = withViewportStory(Default, 'public375', 'Default / 375')
export const Default640: Story = withViewportStory(Default, 'public640', 'Default / 640')
export const Default768: Story = withViewportStory(Default, 'public768', 'Default / 768')
export const Default1024: Story = withViewportStory(Default, 'public1024', 'Default / 1024')
export const Default1280: Story = withViewportStory(Default, 'public1280', 'Default / 1280')
