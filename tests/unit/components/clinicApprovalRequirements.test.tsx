import '@testing-library/jest-dom'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const formState = vi.hoisted(() => ({
  fields: {} as Record<string, { value?: unknown; valid?: boolean; errorMessage?: string }>,
}))

vi.mock('@payloadcms/ui', () => ({
  FieldError: ({ message, showError }: { message?: string; showError?: boolean }) =>
    showError ? <span>{message}</span> : null,
  useFormFields: (selector: (context: [typeof formState.fields, unknown]) => unknown) =>
    selector([formState.fields, undefined]),
}))

import {
  ClinicApprovalRequirementError,
  ClinicApprovalRequirements,
} from '@/app/(payload)/components/ClinicApprovalRequirements'

describe('ClinicApprovalRequirements', () => {
  beforeEach(() => {
    formState.fields = {}
  })

  it('explains approval requirements without blocking a pending clinic', () => {
    formState.fields = {
      status: { value: 'pending' },
    }

    render(<ClinicApprovalRequirements />)

    expect(screen.getByRole('heading', { level: 3 })).toBeInTheDocument()
    expect(screen.getByRole('region')).toHaveClass('requirements-checklist--info')
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
  })

  it('announces missing requirements for an approved clinic', () => {
    formState.fields = {
      status: { value: 'approved' },
    }

    render(<ClinicApprovalRequirements />)

    expect(screen.getByRole('region')).toHaveClass('requirements-checklist--warning')
  })

  it('renders the collection rule as a field-local approval error', () => {
    formState.fields = {
      'address.country': { value: '' },
      status: { value: 'approved' },
    }

    const { container, rerender } = render(<ClinicApprovalRequirementError path="address.country" />)
    expect(container.querySelector('p')).toBeVisible()
    formState.fields['address.country'] = { value: 1 }
    rerender(<ClinicApprovalRequirementError path="address.country" />)
    expect(container.querySelector('p')).not.toBeInTheDocument()
  })

  it('shows missing approval checks even with complete contact, address and language fields', () => {
    formState.fields = {
      'address.city': { value: 1 },
      'address.country': { value: 1 },
      'address.houseNumber': { value: '12A' },
      'address.street': { value: 'Clinic Street' },
      'address.zipCode': { value: '34000' },
      'internalPrimaryContact.email': { value: 'clinic@example.com' },
      'internalPrimaryContact.firstName': { value: 'Aylin' },
      'internalPrimaryContact.lastName': { value: 'Korkmaz' },
      'internalPrimaryContact.role': { value: 'Clinic Management' },
      status: { value: 'approved' },
      supportedLanguages: { value: ['english'] },
    }

    const { rerender } = render(<ClinicApprovalRequirements />)
    expect(screen.getByRole('region')).toHaveClass('requirements-checklist--warning')
    expect(screen.getByRole('region')).toHaveTextContent('Opening hours')
    expect(screen.getByRole('region')).toHaveTextContent('Profile gallery')
    for (const day of ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) {
      formState.fields[`openingHours.${day}.isClosed`] = { value: true }
    }
    formState.fields.profileGallery = { value: [42] }
    rerender(<ClinicApprovalRequirements />)
    expect(screen.getByRole('region')).toHaveClass('requirements-checklist--success')
    formState.fields.openingHours = { valid: false, errorMessage: 'Enter the weekly schedule.' }
    formState.fields.profileGallery = { valid: false, errorMessage: 'Select a published image.' }
    formState.fields.status = { value: 'approved', valid: false, errorMessage: 'Assign an active offer.' }
    rerender(<ClinicApprovalRequirements />)
    const checklist = screen.getByRole('region')
    expect(checklist).toHaveClass('requirements-checklist--warning')
    expect(checklist).toHaveTextContent('Enter the weekly schedule.')
    expect(checklist).toHaveTextContent('Select a published image.')
    expect(checklist).toHaveTextContent('Assign an active offer.')
  })
})
