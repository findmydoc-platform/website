import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useSelectedLayoutSegments: () => [],
  useRouter: () => ({
    push: mocks.push,
    refresh: mocks.refresh,
  }),
}))

import { AdminBarClientAdapter } from '@/app/(frontend)/AdminBarClientAdapter.client'

async function renderPreview() {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ user: { id: 'user-1' } }))
  vi.stubGlobal('fetch', fetchMock)
  render(<AdminBarClientAdapter preview />)

  const button = await screen.findByRole('button', { name: 'Exit preview mode' })
  fetchMock.mockClear()
  return { button, fetchMock }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('AdminBarClientAdapter', () => {
  it('returns home and refreshes only after the preview endpoint succeeds', async () => {
    let respond!: (response: Response) => void
    const request = new Promise<Response>((resolve) => {
      respond = resolve
    })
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
