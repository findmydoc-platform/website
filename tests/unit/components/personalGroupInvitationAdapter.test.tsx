import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const admin = vi.hoisted(() => ({
  collection: 'platformStaff',
  dirty: false,
  role: 'support',
  processing: vi.fn(),
  apiURL: '/api/clinicGroups/4',
}))
vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ user: { collection: admin.collection, role: admin.role } }),
  useDocumentInfo: () => ({ id: 4, apiURL: admin.apiURL }),
  useForm: () => ({ setProcessing: admin.processing }),
  useFormModified: () => admin.dirty,
  useFormProcessing: () => false,
}))
import { PersonalGroupInvitation } from '@/app/(payload)/components/PersonalGroupInvitation'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  admin.apiURL = '/api/clinicGroups/4'
  admin.collection = 'platformStaff'
  admin.dirty = false
  admin.role = 'support'
  admin.processing.mockClear()
})
function enterPerson() {
  fireEvent.change(screen.getByLabelText('Personal email'), { target: { value: 'manager@example.test' } })
  fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'New' } })
  fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Manager' } })
  fireEvent.click(screen.getByRole('checkbox'))
}
describe('personal group invitation native Admin transport', () => {
  it.each([
    { collection: 'platformStaff', role: 'content-manager' },
    { collection: 'clinicStaff', role: 'admin' },
  ])('hides invitation controls for $collection with role $role', ({ collection, role }) => {
    admin.collection = collection
    admin.role = role
    render(<PersonalGroupInvitation />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('posts to the invitation action when the native document URL contains query parameters', async () => {
    admin.role = 'admin'
    admin.apiURL = '/api/clinicGroups/4/?locale=en&draft=true#edit'
    const requestedURLs: URL[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = new URL(input, window.location.origin)
        requestedURLs.push(url)
        return url.pathname.endsWith('/personal-invitation')
          ? Response.json({ staffId: 8, invitation: 'prepared' })
          : Response.json({ errors: [{ message: 'Not found' }] }, { status: 404 })
      }),
    )
    render(<PersonalGroupInvitation />)
    enterPerson()
    fireEvent.click(screen.getByRole('button', { name: 'Prepare personal invitation' }))
    expect(await screen.findByRole('status')).toBeVisible()
    expect(requestedURLs[0]).toMatchObject({
      pathname: '/api/clinicGroups/4/personal-invitation',
      search: '',
      hash: '',
    })
  })

  it('announces each supported invitation outcome with its corresponding status', async () => {
    const outcomes = [
      { invitation: 'completed', expectedStatus: /already completed/i },
      { invitation: 'prepared', expectedStatus: /prepared for delivery/i },
      { invitation: 'inactive', expectedStatus: /delivery is inactive/i },
      { invitation: 'ineligible', expectedStatus: /no new invitation/i },
      { invitation: 'deferred', expectedStatus: /awaits .*scheduler/i },
    ]
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    render(<PersonalGroupInvitation />)
    enterPerson()
    const prepare = screen.getByRole('button', { name: 'Prepare personal invitation' })
    const messages = new Set<string>()
    for (const { invitation, expectedStatus } of outcomes) {
      fetcher.mockResolvedValueOnce(Response.json({ staffId: 8, invitation }))
      fireEvent.click(prepare)
      const status = await screen.findByRole('status')
      expect(status).toBeVisible()
      expect(status.textContent, invitation).toMatch(expectedStatus)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      messages.add(status.textContent.trim())
    }
    expect(messages.size).toBe(outcomes.length)
    expect(fetcher).toHaveBeenCalledWith(
      new URL('/api/clinicGroups/4/personal-invitation', window.location.origin).href,
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: 'manager@example.test', firstName: 'New', lastName: 'Manager' }),
      }),
    )
    expect(admin.processing).toHaveBeenLastCalledWith(false)
  })

  it('shows the first server error when preparation fails', async () => {
    const message = 'Group 4 cannot accept this invitation.'
    const body = { errors: [{ message }, { message: 'Later error' }] }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body, { status: 409 })))
    render(<PersonalGroupInvitation />)
    enterPerson()
    fireEvent.click(screen.getByRole('button', { name: 'Prepare personal invitation' }))

    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it.each([
    { issue: 'an unknown outcome', response: Response.json({ staffId: 8, invitation: 'unknown' }) },
    { issue: 'a non-string outcome', response: Response.json({ staffId: 8, invitation: ['prepared'] }) },
    { issue: 'a missing outcome', response: Response.json({ staffId: 8 }) },
    { issue: 'an empty response', response: new Response(null, { status: 204 }) },
    { issue: 'a null response', response: Response.json(null) },
    { issue: 'a conflicting error', response: Response.json({ staffId: 8, invitation: 'prepared', errors: [{}] }) },
    {
      issue: 'a conflicting error message',
      response: Response.json({ staffId: 8, invitation: 'prepared', errors: [{ message: 'Contradictory result' }] }),
    },
    { issue: 'a blank error', response: Response.json({ errors: [{ message: '  ' }] }, { status: 409 }) },
    { issue: 'a non-string error', response: Response.json({ errors: [{ message: 9 }] }, { status: 409 }) },
    { issue: 'a missing error', response: Response.json({ invitation: 'prepared' }, { status: 409 }) },
  ])('keeps the same retry guidance after $issue as after an unreadable error', async ({ response }) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unreadable', { status: 503 }))
      .mockResolvedValueOnce(response)
    vi.stubGlobal('fetch', fetcher)
    render(<PersonalGroupInvitation />)
    enterPerson()
    const prepare = screen.getByRole('button', { name: 'Prepare personal invitation' })
    fireEvent.click(prepare)
    const guidance = (await screen.findByRole('alert')).textContent
    expect(guidance).toMatch(/\S/u)

    fireEvent.click(prepare)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(prepare).toBeEnabled())

    expect(fetcher.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(2)
    expect(screen.getByRole('alert').textContent).toBe(guidance)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('retains the same personal input for retry after an unconfirmed outcome', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('Synthetic invitation transport failure 293.'))
      .mockResolvedValueOnce(Response.json({ staffId: 8, invitation: 'prepared' }))
    vi.stubGlobal('fetch', fetcher)
    render(<PersonalGroupInvitation />)
    enterPerson()
    const prepare = screen.getByRole('button', { name: 'Prepare personal invitation' })
    fireEvent.click(prepare)
    expect(prepare).toBeDisabled()
    expect(admin.processing).toHaveBeenLastCalledWith(true)
    await screen.findByRole('alert')
    expect(screen.getByLabelText('Personal email')).toHaveValue('manager@example.test')
    fireEvent.click(prepare)
    expect(await screen.findByRole('status')).toBeVisible()
    expect(fetcher.mock.calls[0]).toEqual(fetcher.mock.calls[1])
  })
})
