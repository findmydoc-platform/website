import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  onExitError: vi.fn(),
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

vi.mock('payload-admin-bar', () => ({
  PayloadAdminBar: ({
    onAuthChange,
    onPreviewExit,
  }: {
    onAuthChange?: (user: { id: string } | null) => void
    onPreviewExit?: () => void | Promise<void>
  }) => {
    const signIn = React.useCallback(
      (bar: HTMLButtonElement | null) => {
        if (bar) onAuthChange?.({ id: 'user-1' })
      },
      [onAuthChange],
    )

    return (
      <button
        ref={signIn}
        type="button"
        onClick={() => void Promise.resolve(onPreviewExit?.()).catch(mocks.onExitError)}
      >
        Exit preview
      </button>
    )
  },
}))

import { AdminBarClientAdapter } from '@/app/(frontend)/AdminBarClientAdapter.client'

const originalFetch = global.fetch

afterEach(() => {
  global.fetch = originalFetch
  vi.clearAllMocks()
})

describe('AdminBarClientAdapter', () => {
  it.each([200, 503])('returns home and refreshes after the preview endpoint responds with %i', async (status) => {
    let respond!: (response: Response) => void
    const request = new Promise<Response>((resolve) => {
      respond = resolve
    })
    const fetchMock = vi.fn(() => request)
    global.fetch = fetchMock

    render(<AdminBarClientAdapter preview />)

    fireEvent.click(await screen.findByRole('button', { name: 'Exit preview' }))

    await waitFor(() => expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/next/exit-preview'))
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.refresh).not.toHaveBeenCalled()

    respond(new Response(null, { status }))

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce())
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith('/')
    expect(mocks.push).toHaveBeenCalledBefore(mocks.refresh)
  })

  it('propagates a rejected preview request without navigating or refreshing', async () => {
    const error = new TypeError('Failed to fetch')
    global.fetch = vi.fn().mockRejectedValue(error)

    render(<AdminBarClientAdapter preview />)

    fireEvent.click(await screen.findByRole('button', { name: 'Exit preview' }))

    await waitFor(() => expect(mocks.onExitError).toHaveBeenCalledWith(error))
    expect(mocks.push).not.toHaveBeenCalled()
    expect(mocks.refresh).not.toHaveBeenCalled()
  })
})
