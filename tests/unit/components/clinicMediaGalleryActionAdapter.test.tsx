import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClinicMediaGalleryAction } from '@/app/(payload)/components/ClinicMediaGalleryAction'

const useAuth = vi.hoisted(() => vi.fn(() => ({ user: { collection: 'platformStaff' } })))

vi.mock('@payloadcms/ui', () => ({
  Button: ({ children, disabled, onClick }: Pick<ComponentProps<'button'>, 'children' | 'disabled' | 'onClick'>) => (
    <button type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
  useAuth,
  useDocumentInfo: () => ({ id: 4, apiURL: '/api/clinicMedia/4' }),
  useForm: () => ({ setProcessing: vi.fn() }),
  useFormModified: () => false,
  useFormProcessing: () => false,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const galleryError = 'The gallery action rejected this fixture image.'
const unavailableError = 'The gallery service paused writes for this fixture.'

function stubReload() {
  const reload = vi.fn()
  vi.stubGlobal('window', Object.create(window, { location: { value: { origin: window.location.origin, reload } } }))
  return reload
}

describe('clinic media gallery action', () => {
  it('hides the gallery action from clinic staff', () => {
    useAuth.mockReturnValueOnce({ user: { collection: 'clinicStaff' } })
    render(<ClinicMediaGalleryAction />)

    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([
    { body: { error: galleryError }, message: galleryError, status: 422 },
    { body: { error: galleryError, errors: [{ message: unavailableError }] }, message: galleryError, status: 409 },
    { body: { error: ' \t ', errors: [{ message: galleryError }] }, message: galleryError, status: 400 },
    {
      body: { error: { code: 'FIXTURE_UNAVAILABLE' }, errors: [{ message: unavailableError }] },
      message: unavailableError,
      status: 503,
    },
  ])('shows the server message for a rejected $status response', async ({ body, message, status }) => {
    const reload = stubReload()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status })))
    render(<ClinicMediaGalleryAction />)
    fireEvent.click(screen.getByRole('button', { name: 'Add to clinic gallery' }))

    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(reload).not.toHaveBeenCalled()
  })

  it.each([
    { issue: 'a non-array errors field', body: { errors: { 0: { message: galleryError } } } },
    { issue: 'a blank first message', body: { errors: [{ message: ' \t ' }, { message: galleryError }] } },
    { issue: 'a non-string message', body: { errors: [{ message: 42 }] } },
    { issue: 'a null response', body: null },
  ])('shows the same fallback for $issue as for an unreadable response', async ({ body }) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unreadable', { status: 422 }))
      .mockResolvedValueOnce(Response.json(body, { status: 422 }))
    vi.stubGlobal('fetch', fetcher)
    render(<ClinicMediaGalleryAction />)
    const add = screen.getByRole('button', { name: 'Add to clinic gallery' })
    fireEvent.click(add)
    const fallback = (await screen.findByRole('alert')).textContent
    expect(fallback).toMatch(/\S/u)
    expect(add).toBeEnabled()

    fireEvent.click(add)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(add).toBeEnabled())

    expect(fetcher.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(2)
    expect(screen.getByRole('alert').textContent).toBe(fallback)
  })

  it('reloads after a successful gallery request and shows the confirmation only once', async () => {
    const reload = stubReload()
    const request = vi.fn().mockResolvedValue(new Response())
    vi.stubGlobal('fetch', request)
    const action = render(<ClinicMediaGalleryAction />)

    const add = screen.getByRole('button', { name: 'Add to clinic gallery' })
    fireEvent.click(add)

    expect(add).toBeDisabled()
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(request).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledWith(
      `${window.location.origin}/api/clinicMedia/4/profile-gallery`,
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      }),
    )
    action.unmount()
    const reloaded = render(<ClinicMediaGalleryAction />)
    expect(screen.getByRole('status').textContent).toMatch(/\S/u)
    reloaded.unmount()
    render(<ClinicMediaGalleryAction />)
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  })
})
