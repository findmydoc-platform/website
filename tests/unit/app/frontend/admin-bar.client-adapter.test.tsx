import React from 'react'
import '@testing-library/jest-dom'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  pathname: '/',
  push: vi.fn(),
  refresh: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  usePathname: () => mocks.pathname,
  useSelectedLayoutSegments: () => [],
  useRouter: () => ({
    push: mocks.push,
    refresh: mocks.refresh,
  }),
}))

import { AdminBarClientAdapter } from '@/app/(frontend)/AdminBarClientAdapter.client'

function deferredResponse() {
  let respond!: (response: Response) => void
  const request = new Promise<Response>((resolve) => {
    respond = resolve
  })
  return { request, respond }
}

async function renderPreview() {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ user: { id: 'user-1' } }))
  vi.stubGlobal('fetch', fetchMock)
  render(<AdminBarClientAdapter preview />)

  const button = await screen.findByRole('button', { name: 'Exit preview mode' })
  fetchMock.mockClear()
  return { button, fetchMock }
}

afterEach(() => {
  mocks.pathname = '/'
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('AdminBarClientAdapter', () => {
  it.each([
    ['/admin/logout', '/admin/login'],
    ['/logout', '/login/patient'],
    ['/en/logout', '/en/login/patient'],
  ])('discards the previous staff profile across %s and %s', async (logout, login) => {
    const previous = 'first@example.test'
    const current = 'second@example.test'
    const fetchProfile = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ user: { id: 1, email: previous } }))
      .mockResolvedValueOnce(Response.json({ user: { id: 2, email: current } }))
    vi.stubGlobal('fetch', fetchProfile)
    const { rerender } = render(<AdminBarClientAdapter preview={false} />)
    expect(await screen.findByText(previous)).toBeVisible()

    for (const pathname of [logout, login]) {
      mocks.pathname = pathname
      rerender(<AdminBarClientAdapter preview={false} />)
      expect(screen.queryByText(previous)).not.toBeInTheDocument()
      expect(fetchProfile).toHaveBeenCalledOnce()
    }

    mocks.pathname = '/'
    rerender(<AdminBarClientAdapter preview={false} />)
    expect(await screen.findByText(current)).toBeVisible()
    expect(screen.queryByText(previous)).not.toBeInTheDocument()
  })

  it('ignores a late profile response after leaving preview for staff sign-in', async () => {
    const { request, respond } = deferredResponse()
    const fetchProfile = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(request)
      .mockResolvedValueOnce(Response.json({ user: null }))
    vi.stubGlobal('fetch', fetchProfile)
    const { rerender } = render(<AdminBarClientAdapter preview />)

    mocks.pathname = '/admin/login/'
    rerender(<AdminBarClientAdapter preview={false} />)
    const previous = 'late@example.test'
    await act(async () => {
      respond(Response.json({ user: { id: 1, email: previous } }))
    })
    expect(screen.queryByText(previous)).not.toBeInTheDocument()
    expect(fetchProfile).toHaveBeenCalledOnce()

    mocks.pathname = '/posts'
    await act(async () => rerender(<AdminBarClientAdapter preview={false} />))
    expect(fetchProfile).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(previous)).not.toBeInTheDocument()
  })

  it('returns home and refreshes only after the preview endpoint succeeds', async () => {
    const { request, respond } = deferredResponse()
    const { button, fetchMock } = await renderPreview()
    fetchMock.mockReturnValueOnce(request)

    fireEvent.click(button)

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/next/exit-preview')
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.refresh).not.toHaveBeenCalled()

    respond(new Response(null, { status: 200 }))

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/')
    expect(mocks.push).toHaveBeenCalledBefore(mocks.refresh)
  })

  it.each([
    ['HTTP 503', () => Promise.resolve(new Response(null, { status: 503 }))],
    ['network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as const)('keeps preview open on %s and lets the editor retry', async (reason, fail) => {
    const { button, fetchMock } = await renderPreview()
    const warn = vi.spyOn(console, 'warn')
    fetchMock.mockImplementationOnce(fail).mockResolvedValueOnce(new Response(null, { status: 200 }))

    await act(async () => {
      fireEvent.click(button)
    })

    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.refresh).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(reason))

    fireEvent.click(screen.getByRole('button', { name: 'Exit preview mode' }))

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenLastCalledWith('/next/exit-preview')
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/')
    expect(mocks.push).toHaveBeenCalledBefore(mocks.refresh)
  })
})
