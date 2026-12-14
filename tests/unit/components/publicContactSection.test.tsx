// @vitest-environment jsdom
import React from 'react'
import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_CONTACT_FORM_LABELS } from '@/components/organisms/Contact/contactRequestForm.shared'
import { PublicContactSection } from '@/components/organisms/Contact'

describe('PublicContactSection', () => {
  it('can render as the page h1 and submit submission metadata with the contact payload', async () => {
    const submitContact = vi.fn().mockResolvedValue(undefined)

    render(
      <PublicContactSection
        title="Synthetic contact form title"
        description="Send a request."
        headingAs="h1"
        submissionMetadata={{
          clinic: 'berlin-health-clinic',
          source: 'clinic-detail',
        }}
        onSubmitContact={submitContact}
      />,
    )

    expect(screen.getByRole('heading', { level: 1, name: 'Synthetic contact form title' })).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Jane Doe' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jane@example.com' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'I want to contact this clinic.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    await waitFor(() => {
      expect(submitContact).toHaveBeenCalledWith(
        'public-contact',
        {
          clinic: 'berlin-health-clinic',
          source: 'clinic-detail',
          name: 'Jane Doe',
          email: 'jane@example.com',
          message: 'I want to contact this clinic.',
        },
        expect.any(String),
      )
    })
  })

  it('submits the explicit form context when provided', async () => {
    const submitContact = vi.fn().mockResolvedValue(undefined)

    render(
      <PublicContactSection
        title="Synthetic contact form title"
        description="Send a request."
        formContext="clinic_partner_landing"
        onSubmitContact={submitContact}
      />,
    )

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Jane Doe' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jane@example.com' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'I want to list a clinic.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    await waitFor(() => {
      expect(submitContact).toHaveBeenCalledWith(
        'public-contact',
        {
          form_context: 'clinic_partner_landing',
          name: 'Jane Doe',
          email: 'jane@example.com',
          message: 'I want to list a clinic.',
        },
        expect.any(String),
      )
    })
  })

  it('uses localized field labels and links validation errors to the invalid field', async () => {
    render(
      <PublicContactSection
        title="Synthetic contact form title"
        description="Send a request."
        onSubmitContact={vi.fn()}
        contactFormLabels={{
          ...DEFAULT_CONTACT_FORM_LABELS,
          emailPlaceholder: 'Fixture email field 579',
          emailRequiredMessage: 'Fixture email validation 202.',
          messagePlaceholder: 'Nachricht',
          namePlaceholder: 'Name',
        }}
      />,
    )

    const nameField = screen.getByLabelText('Name')
    const emailField = screen.getByLabelText('Fixture email field 579')

    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    const validationErrors = await screen.findAllByRole('alert')
    expect(emailField).toBeRequired()
    expect(nameField).toHaveAttribute('aria-invalid', 'true')
    expect(nameField).toHaveFocus()
    const nameError = validationErrors.find((alert) => alert.id === nameField.getAttribute('aria-describedby'))
    expect(nameError).toBeDefined()
    expect(nameField).toHaveAccessibleDescription(/\S/)
  })
})
