import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingDecision } from '@/app/(payload)/components/ClinicApplicationLifecycle/OnboardingDecision'

const updatedAt = '2026-03-05T12:00:00.000Z'
const applicationRevision = 'a'.repeat(64)
const reason = '  Missing registration documents  '
const form = vi.hoisted(() => ({ dirty: false, processing: false, setProcessing: vi.fn() }))

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children, disabled, onClick }: ComponentProps<'button'>) => (
    <button type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
  useDocumentInfo: () => ({ apiURL: '/api/clinicApplications/4', initialData: { updatedAt } }),
  useForm: () => ({ setProcessing: form.setProcessing }),
  useFormModified: () => form.dirty,
  useFormProcessing: () => form.processing,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  form.dirty = false
  form.processing = false
  form.setProcessing.mockClear()
})

function stubReload() {
  const reload = vi.fn()
  vi.stubGlobal('window', Object.create(window, { location: { value: { origin: window.location.origin, reload } } }))
  return reload
}

function renderDecision() {
  render(
    <OnboardingDecision
      review={{
        applicationRevision,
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
  it.each(['dirty', 'processing'] as const)('prevents decisions while the form is %s', (state) => {
    form[state] = true
    expect(renderDecision()).toBeDisabled()
    expect(screen.getByRole('textbox')).toBeDisabled()
  })

  it('requires a nonblank reason only for rejection', () => {
    const approve = renderDecision()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  \t ' } })
    expect(screen.getByRole('button', { name: 'Reject participation' })).toBeDisabled()
    expect(approve).toBeEnabled()
  })

  it('shows the first server error when approval fails', async () => {
    const reload = stubReload()
    const message = 'Application 4 has already been reviewed.'
    const body = { errors: [{ message }, { message: 'Later error' }] }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 409 })))

    fireEvent.click(renderDecision())

    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(reload).not.toHaveBeenCalled()
    expect(form.setProcessing).toHaveBeenLastCalledWith(false)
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

  it.each([
    { button: 'Approve participation', decision: { outcome: 'approved' } },
    { button: 'Reject participation', decision: { outcome: 'rejected', reason } },
  ])('posts the reviewed revision and reloads on success for $button', async ({ button, decision }) => {
    const reload = stubReload()
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ decisionStatus: decision.outcome }))
    vi.stubGlobal('fetch', fetcher)
    const approve = renderDecision()
    const reasonField = screen.getByRole('textbox')
    fireEvent.change(reasonField, { target: { value: reason } })

    fireEvent.click(screen.getByRole('button', { name: button }))

    expect(approve).toBeDisabled()
    expect(reasonField).toBeDisabled()
    expect(form.setProcessing).toHaveBeenCalledWith(true)
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(form.setProcessing).toHaveBeenLastCalledWith(false)
    expect(fetcher).toHaveBeenCalledOnce()
    const [url, options] = fetcher.mock.calls[0] ?? []
    expect(String(url)).toBe(new URL('/api/clinicApplications/4/onboarding-decision', window.location.origin).href)
    expect(options).toMatchObject({
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    })
    expect(JSON.parse(String(options?.body))).toEqual({ applicationRevision, ...decision })
  })
})
