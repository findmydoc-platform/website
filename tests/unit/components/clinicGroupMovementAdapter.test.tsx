import '@testing-library/jest-dom'
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest'
const admin = vi.hoisted(() => ({
  apiURL: '/api/clinics/4',
  dirty: false,
  user: { collection: 'platformStaff', role: 'support' },
  processing: false,
  setProcessing: vi.fn(),
}))
vi.mock('@payloadcms/ui', () => ({
  useAuth: () => ({ user: admin.user }),
  useConfig: () => ({ config: { routes: { api: '/api' } } }),
  useDocumentInfo: () => ({ id: 4, apiURL: admin.apiURL, data: { group: 1 }, initialData: { group: 99 } }),
  useForm: () => ({ setProcessing: admin.setProcessing }),
  useFormModified: () => admin.dirty,
  useFormProcessing: () => admin.processing,
}))
import { ClinicGroupMovement } from '@/app/(payload)/components/ClinicGroupMovement'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
beforeEach(() => {
  admin.apiURL = '/api/clinics/4'
  admin.dirty = false
  admin.processing = false
  admin.user = { collection: 'platformStaff', role: 'support' }
  admin.setProcessing.mockClear()
})

const destination = { id: 2, name: 'Destination network' }

function stubReload() {
  const reload = vi.fn()
  const { origin } = window.location
  vi.stubGlobal('window', Object.create(window, { location: { value: { origin, reload } } }))
  return reload
}

async function submitMove() {
  render(<ClinicGroupMovement />)
  await screen.findByRole('option', { name: destination.name })
  fireEvent.change(screen.getByLabelText('Destination'), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('checkbox'))
  const action = screen.getByRole('button', { name: 'Move clinic' })
  fireEvent.click(action)
  return action
}

describe('Clinic group movement transport', () => {
  it.each([
    { collection: 'platformStaff', role: 'content-manager' },
    { collection: 'clinicStaff', role: 'admin' },
  ])('does not request or offer groups to $collection with role $role', (user) => {
    admin.user = user
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)

    render(<ClinicGroupMovement />)

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each([
    { issue: 'a string pagination flag', page: { docs: [], hasNextPage: 'false' } },
    { issue: 'no pagination flag', page: { docs: [] } },
    { issue: 'a non-array group list', page: { docs: {}, hasNextPage: false } },
    { issue: 'a null group', page: { docs: [null], hasNextPage: false } },
    { issue: 'a string ID', page: { docs: [{ id: '3', name: 'Third group' }], hasNextPage: false } },
    { issue: 'a zero ID', page: { docs: [{ id: 0, name: 'Third group' }], hasNextPage: false } },
    { issue: 'a fractional ID', page: { docs: [{ id: 3.5, name: 'Third group' }], hasNextPage: false } },
    {
      issue: 'an unsafe ID',
      page: { docs: [{ id: Number.MAX_SAFE_INTEGER + 1, name: 'Third group' }], hasNextPage: false },
    },
    { issue: 'a non-string name', page: { docs: [{ id: 3, name: 7 }], hasNextPage: false } },
    { issue: 'an empty name', page: { docs: [{ id: 3, name: '' }], hasNextPage: false } },
    { issue: 'an overlong name', page: { docs: [{ id: 3, name: 'n'.repeat(201) }], hasNextPage: false } },
    {
      issue: 'an overlong whitespace-only name',
      page: { docs: [{ id: 3, name: ' '.repeat(201) }], hasNextPage: false },
    },
  ])('discards all choices when a later page has $issue', async ({ page }) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ docs: [{ id: 2, name: 'Earlier network' }], hasNextPage: true }))
      .mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(Response.json({ docs: [], hasNextPage: false }))
    vi.stubGlobal('fetch', fetcher)

    render(<ClinicGroupMovement />)

    expect((await screen.findByRole('alert')).textContent).toMatch(/\S/u)
    expect(screen.queryByRole('option', { name: 'Earlier network' })).not.toBeInTheDocument()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('requires fresh confirmation when switching to a group with a whitespace-only name', async () => {
    const reload = stubReload()
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ docs: [destination], hasNextPage: true }))
      .mockResolvedValueOnce(Response.json({ docs: [{ id: 37, name: ' \t ' }], hasNextPage: false }))
      .mockResolvedValueOnce(Response.json({ id: 4, group: 37 }))
    vi.stubGlobal('fetch', fetcher)

    render(<ClinicGroupMovement />)

    const named = await screen.findByRole<HTMLOptionElement>('option', { name: destination.name })
    const unnamed = screen.getByRole<HTMLOptionElement>('option', { name: 'Unnamed group (ID 37)' })
    const select = screen.getByRole('combobox')
    const confirmation = screen.getByRole('checkbox')
    const action = screen.getByRole('button', { name: 'Move clinic' })
    fireEvent.change(select, { target: { value: named.value } })
    fireEvent.click(confirmation)
    expect(action).toBeEnabled()

    fireEvent.change(select, { target: { value: unnamed.value } })
    expect(confirmation).not.toBeChecked()
    expect(action).toBeDisabled()
    fireEvent.click(confirmation)
    fireEvent.click(action)

    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(fetcher).toHaveBeenCalledWith(
      new URL('/api/clinics/4/group-membership', window.location.origin).href,
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ fromGroupId: 1, toGroupId: 37 }) }),
    )
  })

  it('loads all pages with the operator session and reloads after a successful move', async () => {
    const reload = stubReload()
    const firstGroup = { id: 3, name: 'A'.repeat(200) }
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ docs: [firstGroup], hasNextPage: true }))
      .mockResolvedValueOnce(Response.json({ docs: [destination], hasNextPage: false }))
      .mockResolvedValueOnce(Response.json({ id: 4, group: 2 }))
    vi.stubGlobal('fetch', fetcher)

    await submitMove()

    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(screen.getByRole('option', { name: firstGroup.name })).toHaveValue('3')
    expect(fetcher).toHaveBeenNthCalledWith(
      1,
      '/api/clinicGroups?depth=0&limit=100&sort=name,id&page=1',
      expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }),
    )
    expect(fetcher).toHaveBeenNthCalledWith(
      2,
      '/api/clinicGroups?depth=0&limit=100&sort=name,id&page=2',
      expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }),
    )
  })

  it.each([
    { query: 'an empty query', apiURL: '/api/clinics/4?', search: '' },
    { query: 'a locale', apiURL: '/api/clinics/4?locale=de', search: '?locale=de' },
    { query: 'a draft and locale', apiURL: '/api/clinics/4/?draft=true&locale=de', search: '?draft=true&locale=de' },
  ])('moves the clinic when the document URL has $query', async ({ apiURL, search }) => {
    admin.apiURL = apiURL
    const reload = stubReload()
    const fetcher = vi.fn(async (_url: string, options?: RequestInit) =>
      options?.method === 'POST'
        ? Response.json({ id: 4, group: 2 })
        : Response.json({ docs: [destination], hasNextPage: false }),
    )
    vi.stubGlobal('fetch', fetcher)

    await submitMove()

    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    const request = fetcher.mock.calls.find(([, options]) => options?.method === 'POST')
    assert.isDefined(request)
    expect(new URL(request[0], window.location.origin)).toMatchObject({
      origin: window.location.origin,
      pathname: '/api/clinics/4/group-membership',
      search,
    })
  })

  it('detaches a clinic with a null destination and locks the form until the request completes', async () => {
    admin.user.role = 'admin'
    const reload = stubReload()
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ docs: [], hasNextPage: false }))
      .mockResolvedValueOnce(Response.json({ id: 4, group: null }))
    vi.stubGlobal('fetch', fetcher)
    render(<ClinicGroupMovement />)
    const select = screen.getByRole('combobox')
    await waitFor(() => expect(select).toBeEnabled())

    fireEvent.change(select, { target: { value: 'independent' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Move clinic' }))

    expect(select).toBeDisabled()
    expect(admin.setProcessing).toHaveBeenCalledWith(true)
    expect(fetcher).toHaveBeenCalledWith(
      new URL('/api/clinics/4/group-membership', window.location.origin).href,
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromGroupId: 1, toGroupId: null }),
      }),
    )
    await waitFor(() => expect(reload).toHaveBeenCalledOnce())
    expect(admin.setProcessing).toHaveBeenLastCalledWith(false)
  })

  it('cancels the pending page request when the clinic form closes', () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ docs: [], hasNextPage: false }))
    vi.stubGlobal('fetch', fetcher)
    const { unmount } = render(<ClinicGroupMovement />)
    const signal = fetcher.mock.calls[0]?.[1]?.signal
    expect(signal?.aborted).toBe(false)

    unmount()

    expect(signal?.aborted).toBe(true)
  })

  it('uses the saved current group and dedicated command, and shows a rejected stale operation without claiming success', async () => {
    const reload = stubReload()
    const fetcher = vi.fn(async (_url: unknown, options?: RequestInit) =>
      options?.method === 'POST'
        ? Response.json({ errors: [{ message: 'Synthetic clinic membership conflict 208.' }] }, { status: 409 })
        : Response.json({ docs: [destination], hasNextPage: false }),
    )
    vi.stubGlobal('fetch', fetcher)
    await submitMove()
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Synthetic clinic membership conflict 208.'),
    )
    expect(fetcher).toHaveBeenCalledWith(
      new URL('/api/clinics/4/group-membership', window.location.origin).href,
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ fromGroupId: 1, toGroupId: 2 }),
      }),
    )
    expect(reload).not.toHaveBeenCalled()
    expect(admin.setProcessing).toHaveBeenLastCalledWith(false)
  })

  it.each([
    { issue: 'a non-string message', body: { errors: [{ message: { code: 9 } }] } },
    { issue: 'a blank first message', body: { errors: [{ message: '  ' }, { message: 'Later error' }] } },
    { issue: 'a non-array errors field', body: { errors: { 0: { message: 'Invalid error' } } } },
  ])('shows the same move guidance for $issue as for an unreadable response', async ({ body }) => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ docs: [destination], hasNextPage: false }))
      .mockResolvedValueOnce(new Response('unreadable', { status: 409 }))
      .mockResolvedValueOnce(Response.json(body, { status: 409 }))
    vi.stubGlobal('fetch', fetcher)
    const action = await submitMove()
    const guidance = (await screen.findByRole('alert')).textContent
    expect(guidance).toMatch(/\S/u)
    expect(action).toBeEnabled()

    fireEvent.click(action)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await waitFor(() => expect(action).toBeEnabled())

    expect(fetcher.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(2)
    expect(screen.getByRole('alert').textContent).toBe(guidance)
  })

  it.each(['dirty', 'processing'] as const)('blocks membership changes while the clinic form is %s', async (state) => {
    admin[state] = true
    const fetcher = vi.fn(async () => Response.json({ docs: [destination], hasNextPage: false }))
    vi.stubGlobal('fetch', fetcher)
    render(<ClinicGroupMovement />)
    await screen.findByRole('option', { name: destination.name })
    fireEvent.change(screen.getByLabelText('Destination'), { target: { value: 'independent' } })
    fireEvent.click(screen.getByRole('checkbox'))
    const action = screen.getByRole('button')
    expect(action).toBeDisabled()
    fireEvent.click(action)
    expect(fetcher).toHaveBeenCalledOnce()
  })
})
