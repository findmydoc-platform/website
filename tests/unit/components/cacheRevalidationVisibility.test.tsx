import React from 'react'
import '@testing-library/jest-dom'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CacheRevalidationVisibilityViewModel } from '@/features/adminDashboard/cacheRevalidationViewModel'

type MockPayloadButtonProps = React.ComponentPropsWithoutRef<'button'> & {
  icon?: React.ReactNode
  tooltip?: string
}

vi.mock('@payloadcms/ui/elements/Button', () => ({
  Button: ({
    children,
    icon,
    tooltip,
    buttonStyle: _buttonStyle,
    margin: _margin,
    size: _size,
    ...buttonProps
  }: MockPayloadButtonProps & {
    buttonStyle?: string
    margin?: boolean
    size?: string
  }) => (
    <button title={tooltip} {...buttonProps}>
      {icon}
      {children}
    </button>
  ),
}))

import { CacheRevalidationVisibilityCardView } from '@/components/organisms/CacheRevalidationVisibility/CacheRevalidationVisibilityCardView'
import { loadCacheRevalidationVisibility } from '@/dashboard/adminDashboard/browser/load-cache-revalidation-visibility'
import CacheRevalidationVisibilityWidget from '@/dashboard/adminDashboard/CacheRevalidationVisibilityWidget.client'

const originalFetch = global.fetch

afterEach(() => {
  global.fetch = originalFetch
})

const createJsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  })

const createSnapshot = (
  overrides: Partial<CacheRevalidationVisibilityViewModel> = {},
): CacheRevalidationVisibilityViewModel => ({
  limit: overrides.limit ?? 200,
  count: overrides.count ?? 1,
  totalRecorded: overrides.totalRecorded ?? 1,
  droppedOldestCount: overrides.droppedOldestCount ?? 0,
  events: overrides.events ?? [
    {
      id: 'event-1',
      timestamp: '2026-07-08T10:00:00.000Z',
      event: 'cache.revalidation.failed',
      operation: 'update',
      source: { kind: 'payload-hook', id: 'posts:123' },
      subject: { kind: 'collection', id: '123', collection: 'posts' },
      cacheClasses: ['aggregated-public'],
      surfaceIds: ['posts-list'],
      tagCount: 2,
      pathCount: 1,
      failureCount: 1,
      tagsPreview: ['collection:posts', 'surface:posts-list'],
      pathsPreview: ['/posts'],
      failuresPreview: [{ kind: 'tag', identifier: 'collection:posts', message: 'redacted' }],
      tagsTruncated: false,
      pathsTruncated: false,
      failuresTruncated: false,
    },
  ],
})

describe('CacheRevalidationVisibilityCardView', () => {
  it('renders empty, denied, loading, and error states without cache action controls', () => {
    const onRefresh = vi.fn()

    const { rerender } = render(
      <CacheRevalidationVisibilityCardView
        accessDenied={false}
        error={null}
        loading={true}
        snapshot={null}
        onRefresh={onRefresh}
      />,
    )
    const announcement = () => screen.getByRole('region').querySelector('[aria-live=polite]')
    expect(announcement()?.textContent ?? '').toMatch(/\S/)
    const loading = announcement()?.textContent
    expect(screen.getByRole('button')).toBeDisabled()

    rerender(
      <CacheRevalidationVisibilityCardView
        accessDenied
        error={null}
        loading={false}
        snapshot={null}
        onRefresh={onRefresh}
      />,
    )
    expect(announcement()?.textContent ?? '').toMatch(/\S/)
    expect(announcement()?.textContent).not.toEqual(loading)
    const denied = announcement()?.textContent
    expect(screen.queryByRole('article')).not.toBeInTheDocument()

    rerender(
      <CacheRevalidationVisibilityCardView
        accessDenied={false}
        error="Synthetic dashboard failure 794"
        loading={false}
        snapshot={null}
        onRefresh={onRefresh}
      />,
    )
    expect(announcement()).toHaveTextContent('Synthetic dashboard failure 794')

    rerender(
      <CacheRevalidationVisibilityCardView
        accessDenied={false}
        error={null}
        loading={false}
        snapshot={createSnapshot({ count: 0, totalRecorded: 0, events: [] })}
        onRefresh={onRefresh}
      />,
    )
    expect(announcement()?.textContent ?? '').toMatch(/\S/)
    expect(announcement()?.textContent).not.toEqual(denied)
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /revalidate/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /flush/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /purge/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument()
  })

  it('renders redacted success and failure summaries and supports manual refresh', () => {
    const onRefresh = vi.fn()
    render(
      <CacheRevalidationVisibilityCardView
        accessDenied={false}
        error={null}
        loading={false}
        snapshot={createSnapshot()}
        onRefresh={onRefresh}
      />,
    )

    expect(screen.getByRole('heading', { level: 4 })).toBeInTheDocument()
    expect(screen.getByText('cache.revalidation.failed')).toBeInTheDocument()
    expect(screen.getByText(/Operation:/)).toHaveTextContent('update')
    expect(screen.getByText(/Failures:/)).toHaveTextContent('1')
    expect(screen.getByText(/Surfaces:/)).toHaveTextContent('posts-list')
    expect(screen.getByText(/Failure preview:/)).toHaveTextContent('tag:collection:posts')
    expect(screen.queryByText(/raw backend stack/i)).not.toBeInTheDocument()

    const refreshButton = screen.getByRole('button', { name: 'Refresh cache revalidation visibility' })
    expect(refreshButton).toHaveClass('cache-visibility-touch-action')

    fireEvent.click(refreshButton)
    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('keeps event history outside the live region and wraps long source subjects', () => {
    render(
      <CacheRevalidationVisibilityCardView
        accessDenied={false}
        error={null}
        loading={false}
        snapshot={createSnapshot({
          events: [
            {
              ...createSnapshot().events[0]!,
              source: {
                kind: 'payload-hook',
                id: 'source-with-a-very-long-unbroken-identifier-that-must-wrap-on-mobile-viewports',
              },
              subject: {
                kind: 'collection',
                collection: 'posts',
                id: 'subject-with-a-very-long-unbroken-identifier-that-must-wrap-on-mobile-viewports',
              },
            },
          ],
        })}
        onRefresh={vi.fn()}
      />,
    )

    const eventName = screen.getByText('cache.revalidation.failed')
    const operationLine = screen.getByText(/Operation:/)

    expect(eventName.closest('[aria-live]')).toBeNull()
    expect(operationLine).toHaveStyle({ overflowWrap: 'anywhere' })
  })
})

describe('loadCacheRevalidationVisibility', () => {
  it('authenticates the cancellable request and returns only redacted audit data', async () => {
    const { signal } = new AbortController()
    const snapshot = createSnapshot()
    const event = snapshot.events[0]!
    const fetchMock = vi.fn<typeof fetch>(async () =>
      createJsonResponse({
        ...snapshot,
        events: [
          {
            ...event,
            extra: 'private event details',
            failuresPreview: [{ ...event.failuresPreview[0], message: 'raw backend stack' }],
          },
        ],
      }),
    )
    global.fetch = fetchMock

    const result = await loadCacheRevalidationVisibility(signal)

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/cache-revalidation/visibility',
      expect.objectContaining({ credentials: 'include' }),
    )
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(signal)
    expect(result).toEqual({ kind: 'loaded', snapshot })
  })

  it('distinguishes malformed audit data from a denied or failed request', async () => {
    const snapshot = createSnapshot()
    global.fetch = vi.fn(async () =>
      createJsonResponse({
        ...snapshot,
        events: [{ ...snapshot.events[0], source: null }],
      }),
    )

    const result = await loadCacheRevalidationVisibility(new AbortController().signal)

    expect(result.kind).toBe('malformed')
  })

  it('keeps invalid JSON out of the audit error message', async () => {
    global.fetch = vi.fn(async () => new Response('private response body'))

    const result = await loadCacheRevalidationVisibility(new AbortController().signal)

    expect(result).toEqual({ kind: 'malformed', message: expect.not.stringContaining('private') })
  })

  it('distinguishes permission denial from other HTTP failures without reading the error body', async () => {
    global.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('private response body', { status: 403 }))
      .mockResolvedValueOnce(new Response('private response body', { status: 503, statusText: 'Audit unavailable' }))

    const { signal } = new AbortController()
    await expect(loadCacheRevalidationVisibility(signal)).resolves.toEqual({ kind: 'access-denied' })
    await expect(loadCacheRevalidationVisibility(signal)).resolves.toEqual({
      kind: 'failed',
      message: '503 Audit unavailable',
    })
  })

  it('discards an audit response cancelled while the body is being read', async () => {
    const controller = new AbortController()
    const response = createJsonResponse(createSnapshot())
    vi.spyOn(response, 'json').mockImplementation(async () => {
      controller.abort()
      return createSnapshot()
    })
    global.fetch = vi.fn(async () => response)

    await expect(loadCacheRevalidationVisibility(controller.signal)).resolves.toEqual({ kind: 'aborted' })
  })
})

describe('CacheRevalidationVisibilityWidget', () => {
  it('displays newly recorded audit events on refresh', async () => {
    global.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(createJsonResponse(createSnapshot({ count: 0, events: [] })))
      .mockResolvedValueOnce(createJsonResponse(createSnapshot()))

    render(<CacheRevalidationVisibilityWidget />)

    await waitFor(() => expect(screen.getByRole('button')).toBeEnabled())
    expect(screen.getByRole('region').querySelector('[aria-live=polite]')?.textContent ?? '').toMatch(/\S/)
    expect(screen.queryByRole('article')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Refresh cache revalidation visibility' }))

    expect(await screen.findByRole('article')).toHaveTextContent('cache.revalidation.failed')
  })

  it('removes previously visible events when refresh is denied', async () => {
    global.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(createJsonResponse(createSnapshot()))
      .mockResolvedValueOnce(createJsonResponse({ error: 'Access denied' }, 403))

    render(<CacheRevalidationVisibilityWidget />)
    expect(await screen.findByRole('article')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button'))

    await waitFor(() => expect(screen.getByRole('button')).toBeEnabled())
    expect(screen.getByRole('region').querySelector('[aria-live=polite]')?.textContent ?? '').toMatch(/\S/)
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  it('keeps the latest audit visible when a superseded request resolves late', async () => {
    let finishFirstRequest!: (response: Response) => void
    const firstRequest = new Promise<Response>((resolve) => {
      finishFirstRequest = resolve
    })
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockReturnValueOnce(firstRequest)
      .mockResolvedValueOnce(createJsonResponse(createSnapshot()))
    global.fetch = fetchMock

    render(<CacheRevalidationVisibilityWidget />, { reactStrictMode: true })
    expect(await screen.findByRole('article')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0]?.[1]?.signal?.aborted).toBe(true)

    await act(async () => {
      finishFirstRequest(createJsonResponse({ error: 'Access denied' }, 403))
    })
    expect(screen.getByRole('article')).toHaveTextContent('cache.revalidation.failed')
    expect(screen.getByRole('button')).toBeEnabled()
  })

  it('aborts the pending audit request when the widget unmounts', () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(createJsonResponse(createSnapshot()))
    global.fetch = fetchMock

    const { unmount } = render(<CacheRevalidationVisibilityWidget />)
    const signal = fetchMock.mock.calls[0]?.[1]?.signal
    expect(signal?.aborted).toBe(false)
    unmount()

    expect(signal?.aborted).toBe(true)
  })

  it('shows the request failure and enables a retry', async () => {
    global.fetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503, statusText: 'Audit unavailable' }))
      .mockResolvedValueOnce(createJsonResponse(createSnapshot()))

    render(<CacheRevalidationVisibilityWidget />)
    await waitFor(() => expect(screen.getByRole('button')).toBeEnabled())
    const announcement = screen.getByRole('region').querySelector('[aria-live=polite]')
    expect(announcement).toHaveTextContent('503 Audit unavailable')

    fireEvent.click(screen.getByRole('button'))
    expect(await screen.findByRole('article')).toBeInTheDocument()
    expect(announcement).toBeEmptyDOMElement()
  })

  it('rejects malformed nested endpoint data at the dashboard adapter boundary', async () => {
    global.fetch = vi.fn(async () =>
      createJsonResponse({
        ...createSnapshot(),
        events: [{ ...createSnapshot().events[0], source: null }],
      }),
    )

    render(<CacheRevalidationVisibilityWidget />)

    await waitFor(() => expect(screen.getByRole('button')).toBeEnabled())
    expect(screen.getByRole('region').querySelector('[aria-live=polite]')?.textContent ?? '').toMatch(/\S/)
    expect(screen.queryByText('cache.revalidation.failed')).not.toBeInTheDocument()
  })
})
