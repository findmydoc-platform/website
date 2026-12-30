import englishMessages from '@findmydoc-platform/ui-copy/en.json'
import { getListingFilterMessages } from '@/features/listingComparison/filterCopy'
import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { ListingComparisonFilters } from '@/app/(frontend)/listing-comparison/ListingComparisonFilters.client'

const specialtyOptions = [
  { value: 'surgery', label: 'Surgery', depth: 0, parentValue: null },
  { value: 'facial', label: 'Facial Surgery', depth: 1, parentValue: 'surgery' },
  { value: 'dental', label: 'Dental', depth: 0, parentValue: null },
]

const filterMessages = getListingFilterMessages(englishMessages.website.listingComparison)

const treatmentGroups = [
  {
    specialty: specialtyOptions[1]!,
    options: [
      { value: 'rhinoplasty', label: 'Rhinoplasty', plainLabel: 'Rhinoplasty' },
      { value: 'blepharoplasty', label: 'Blepharoplasty', plainLabel: 'Blepharoplasty' },
    ],
  },
  {
    specialty: specialtyOptions[2]!,
    options: [{ value: 'dental-implant', label: 'Dental implant', plainLabel: 'Dental implant' }],
  },
]

const defaultFilterValues = {
  cities: [],
  specialty: null,
  waitTimes: [],
  treatments: [],
  priceRange: [0, 20000] as [number, number],
  rating: null,
}

const openTreatmentSection = {
  treatment: true,
}

const openMedicalSpecialtyAndTreatmentSections = {
  medicalSpecialty: true,
  treatment: true,
}

describe('ListingComparisonFilters', () => {
  beforeAll(() => {
    class ResizeObserverMock {
      observe() {
        return undefined
      }
      unobserve() {
        return undefined
      }
      disconnect() {
        return undefined
      }
    }

    vi.stubGlobal('ResizeObserver', ResizeObserverMock)
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('renders all treatment groups when no specialty is selected and the treatment section is open', () => {
    render(
      <ListingComparisonFilters
        messages={filterMessages}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        initialValues={defaultFilterValues}
        defaultOpenSections={openTreatmentSection}
      />,
    )

    expect(screen.getAllByText('Facial Surgery').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Dental').length).toBeGreaterThan(0)
    expect(screen.getByRole('checkbox', { name: 'Rhinoplasty' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Dental implant' })).toBeInTheDocument()
  })

  it('automatically selects the matching specialty when a treatment is selected without active specialty', async () => {
    const onChange = vi.fn()

    render(
      <ListingComparisonFilters
        messages={filterMessages}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        initialValues={defaultFilterValues}
        onChange={onChange}
        defaultOpenSections={openTreatmentSection}
      />,
    )

    fireEvent.click(screen.getByRole('checkbox', { name: 'Rhinoplasty' }))

    await waitFor(() => {
      const lastCall = onChange.mock.calls.at(-1)?.[0]
      expect(lastCall?.specialty).toBe('facial')
      expect(lastCall?.treatments).toEqual(['rhinoplasty'])
    })
  })

  it('switches scope and consolidates treatment selection after changing specialty', async () => {
    const onChange = vi.fn()

    render(
      <ListingComparisonFilters
        messages={filterMessages}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        initialValues={{
          cities: [],
          specialty: 'facial',
          waitTimes: [],
          treatments: ['rhinoplasty'],
          priceRange: [0, 20000],
          rating: null,
        }}
        onChange={onChange}
        defaultOpenSections={openMedicalSpecialtyAndTreatmentSections}
      />,
    )

    expect(screen.queryByRole('checkbox', { name: 'Dental implant' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Dental' }))

    fireEvent.click(screen.getByRole('checkbox', { name: 'Dental implant' }))

    await waitFor(() => {
      const lastCall = onChange.mock.calls.at(-1)?.[0]
      expect(lastCall?.specialty).toBe('dental')
      expect(lastCall?.treatments).toEqual(['dental-implant'])
    })
  })

  it('shows treatment summary with concrete names when collapsed', async () => {
    render(
      <ListingComparisonFilters
        messages={filterMessages}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        initialValues={defaultFilterValues}
        defaultOpenSections={openTreatmentSection}
      />,
    )

    const treatmentToggle = screen.getByRole('button', { name: /Treatment/i })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Rhinoplasty' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Blepharoplasty' }))
    fireEvent.click(treatmentToggle)

    expect(screen.getByText('Rhinoplasty +1')).toBeInTheDocument()
  })

  it('updates interactive search wording when the comparison receives a new catalog', () => {
    const filters = {
      specialtyOptions,
      treatmentGroups,
      initialValues: defaultFilterValues,
      defaultOpenSections: openTreatmentSection,
    }
    const { rerender } = render(
      <ListingComparisonFilters {...filters} messages={{ ...filterMessages, searchTreatments: 'Find by treatment' }} />,
    )
    fireEvent.change(screen.getByRole('textbox', { name: 'Find by treatment' }), { target: { value: 'rhino' } })

    rerender(
      <ListingComparisonFilters
        {...filters}
        messages={{ ...filterMessages, searchTreatments: 'Narrow by treatment' }}
      />,
    )
    expect(screen.getByRole('textbox', { name: 'Narrow by treatment' })).toHaveValue('rhino')
    expect(screen.getByRole('checkbox', { name: 'Rhinoplasty' })).toBeVisible()
    expect(screen.queryByRole('checkbox', { name: 'Dental implant' })).not.toBeInTheDocument()
  })

  it('filters treatments by search text and sets specialty from searched treatment selection', async () => {
    const onChange = vi.fn()

    render(
      <ListingComparisonFilters
        messages={filterMessages}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        initialValues={defaultFilterValues}
        onChange={onChange}
        defaultOpenSections={openTreatmentSection}
      />,
    )

    fireEvent.change(screen.getByRole('textbox', { name: 'Search treatments' }), { target: { value: 'dental' } })

    expect(screen.getByRole('checkbox', { name: 'Dental implant' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Rhinoplasty' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Dental implant' }))

    await waitFor(() => {
      const lastCall = onChange.mock.calls.at(-1)?.[0]
      expect(lastCall?.specialty).toBe('dental')
      expect(lastCall?.treatments).toEqual(['dental-implant'])
    })
  })

  it('announces an empty treatment search and clears the status when matches return', () => {
    render(
      <ListingComparisonFilters
        messages={{ ...filterMessages, noMatchingTreatments: 'No match in this list' }}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        defaultOpenSections={openTreatmentSection}
      />,
    )

    const search = screen.getByRole('textbox')
    const status = screen.getByRole('status')
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(status).toHaveTextContent('No match in this list')
    fireEvent.change(search, { target: { value: 'dental' } })
    expect(status).toBeEmptyDOMElement()
    expect(screen.getByRole('checkbox', { name: 'Dental implant' })).toBeVisible()
  })

  it('keeps selected treatments visible even when search text does not match them', () => {
    render(
      <ListingComparisonFilters
        messages={filterMessages}
        specialtyOptions={specialtyOptions}
        treatmentGroups={treatmentGroups}
        initialValues={{
          cities: [],
          specialty: 'facial',
          waitTimes: [],
          treatments: ['rhinoplasty'],
          priceRange: [0, 20000],
          rating: null,
        }}
        defaultOpenSections={openTreatmentSection}
      />,
    )

    fireEvent.change(screen.getByRole('textbox', { name: 'Search treatments' }), { target: { value: 'bleph' } })

    expect(screen.getByRole('checkbox', { name: 'Rhinoplasty' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Blepharoplasty' })).toBeInTheDocument()
  })
})
