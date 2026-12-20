import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingDecision } from '@/app/(payload)/components/ClinicApplicationLifecycle/OnboardingDecision'

const updatedAt = '2026-03-05T12:00:00.000Z'

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children, disabled, onClick }: ComponentProps<'button'>) => (
    <button type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
  useDocumentInfo: () => ({ apiURL: '/api/clinicApplications/4', initialData: { updatedAt } }),
  useForm: () => ({ setProcessing: vi.fn() }),
  useFormModified: () => false,
  useFormProcessing: () => false,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderDecision() {
  render(
    <OnboardingDecision
      review={{
        applicationRevision: 'a'.repeat(64),
        clinicGroupId: null,
        decisionStatus: 'submitted',
        accountSetupStatus: 'not_started',
      }}
      reviewedUpdatedAt={updatedAt}
    />,
  )
  return screen.getByRole('button', { name: 'Approve participation' })
}

describe('clinic onboarding decision', () => {
  it('shows the first server error when approval fails', async () => {
    const message = 'Application 4 has already been reviewed.'
    const body = { errors: [{ message }, { message: 'Later error' }] }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 409 })))

    fireEvent.click(renderDecision())

    expect((await screen.findByRole('alert')).textContent).toBe(message)
  })

  it.each([
    { issue: 'a non-string message', body: { errors: [{ message: { code: 9 } }] } },
    { issue: 'a blank message', body: { errors: [{ message: ' \t ' }, { message: 'Later error' }] } },
    { issue: 'a missing message', body: { errors: [{}] } },
    { issue: 'a null error', body: { errors: [null] } },
    { issue: 'a non-array errors field', body: { errors: { 0: { message: 'Unexpected error' } } } },
    { issue: 'a null response', body: null },
  ])('shows the same retry guidance for $issue as for an unreadable response', async ({ body }) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('unreadable', { status: 409 }))
        .mockResolvedValueOnce(Response.json(body, { status: 409 })),
    )
    const approve = renderDecision()
    fireEvent.click(approve)
    const guidance = (await screen.findByRole('alert')).textContent
    expect(guidance).toMatch(/\S/u)
    expect(approve).toBeEnabled()

    fireEvent.click(approve)
    expect((await screen.findByRole('alert')).textContent).toBe(guidance)
  })

  it('reloads the application after a successful decision', async () => {
    const reload = vi.fn()
    vi.stubGlobal('window', Object.create(window, { location: { value: { origin: window.location.origin, reload } } }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ decisionStatus: 'approved' })))

    fireEvent.click(renderDecision())

    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
  })
})
