import { setImmediate } from 'node:timers/promises'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const routeMocks = vi.hoisted(() => {
  const payloadHandler = vi.fn().mockResolvedValue(Response.json({ source: 'payload' }))
  return {
    after: vi.fn(),
    getPayload: vi.fn().mockResolvedValue({}),
    payloadHandler,
    sendPostHogException: vi.fn().mockResolvedValue(undefined),
  }
})

vi.mock('@payload-config', () => ({ default: Promise.resolve({}) }))
vi.mock('@payloadcms/next/css', () => ({}))
vi.mock('@payloadcms/next/routes', () => ({
  REST_DELETE: vi.fn(() => routeMocks.payloadHandler),
  REST_GET: vi.fn(() => routeMocks.payloadHandler),
  REST_OPTIONS: vi.fn(() => routeMocks.payloadHandler),
  REST_PATCH: vi.fn(() => routeMocks.payloadHandler),
  REST_POST: vi.fn(() => routeMocks.payloadHandler),
  REST_PUT: vi.fn(() => routeMocks.payloadHandler),
}))
vi.mock('next/server.js', () => ({ after: routeMocks.after }))
vi.mock('@/posthog/api', () => ({ sendPostHogException: routeMocks.sendPostHogException }))
vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return { ...actual, getPayload: routeMocks.getPayload }
})

const context = { params: Promise.resolve({ slug: ['posts'] }) }

describe('Payload REST route database availability', () => {
  beforeEach(() => {
    vi.resetModules()
    routeMocks.after.mockReset()
    routeMocks.getPayload.mockReset().mockResolvedValue({})
    routeMocks.payloadHandler.mockReset().mockResolvedValue(Response.json({ source: 'payload' }))
    routeMocks.sendPostHogException.mockReset().mockResolvedValue(undefined)
  })

  it('returns the stable 503 code and an Admin-readable message when connection initialization fails', async () => {
    routeMocks.getPayload.mockRejectedValueOnce(
      Object.assign(new Error('pool client limit reached for internal-test-db'), { code: 'EMAXCONN' }),
    )
    const route = await import('@/app/(payload)/api/[...slug]/route')

    const response = await route.PATCH(new Request('https://preview.findmydoc.eu/api/posts/1', { method: 'PATCH' }), {
      params: Promise.resolve({ slug: ['posts', '1'] }),
    })

    expect(response.status).toBe(503)
    const body: unknown = await response.json()
    expect(body).toEqual({
      error: { code: 'DATABASE_TEMPORARILY_UNAVAILABLE' },
      errors: [{ message: expect.stringMatching(/\S/) }],
    })
    expect(JSON.stringify(body)).not.toContain('internal-test-db')
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(routeMocks.payloadHandler).not.toHaveBeenCalled()
  })

  it('keeps the dashboard bootstrap private when the database cannot initialize', async () => {
    routeMocks.getPayload.mockRejectedValueOnce(Object.assign(new Error('private connection'), { code: '53300' }))
    const route = await import('@/app/(payload)/api/[...slug]/route')
    const response = await route.GET(new Request('https://preview.findmydoc.eu/api/clinic-dashboard/bootstrap'), {
      params: Promise.resolve({ slug: ['clinic-dashboard', 'bootstrap'] }),
    })

    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { code: 'DATABASE_TEMPORARILY_UNAVAILABLE' } })
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(routeMocks.payloadHandler).not.toHaveBeenCalled()
  })

  it('passes a healthy request through to the native Payload handler', async () => {
    const payloadResponse = Response.json({ docs: [{ id: 1 }] })
    routeMocks.payloadHandler.mockResolvedValueOnce(payloadResponse)
    const route = await import('@/app/(payload)/api/[...slug]/route')
    const request = new Request('https://preview.findmydoc.eu/api/posts')

    const response = await route.GET(request, context)

    expect(response).toBe(payloadResponse)
    expect(routeMocks.payloadHandler).toHaveBeenCalledWith(request, context)
  })

  it('keeps an MCP POST open until its complete tool response is available', async () => {
    const result = 'data: {"jsonrpc":"2.0","id":1,"result":{}}\n\n'
    let finish!: () => void
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        finish = () => {
          controller.enqueue(new TextEncoder().encode(result))
          controller.close()
        }
      },
    })
    routeMocks.payloadHandler.mockResolvedValueOnce(
      new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } }),
    )
    const route = await import('@/app/(payload)/api/[...slug]/route')
    const request = new Request('https://preview.findmydoc.eu/api/mcp', { method: 'POST' })
    const mcpContext = { params: Promise.resolve({ slug: ['mcp'] }) }
    let returned = false
    const pending = route.POST(request, mcpContext).then((response) => {
      returned = true
      return response
    })

    try {
      await setImmediate()
      expect(routeMocks.payloadHandler).toHaveBeenCalledWith(request, mcpContext)
      expect(returned).toBe(false)
    } finally {
      finish()
    }

    const response = await pending
    expect(await response.text()).toBe(result)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    expect(response.headers.get('cache-control')).toBe('no-cache')
  })

  it('rethrows a non-database initialization error without invoking Payload a second time', async () => {
    const initializationError = new Error('Payload plugin initialization failed')
    routeMocks.getPayload.mockRejectedValueOnce(initializationError)
    const route = await import('@/app/(payload)/api/[...slug]/route')

    await expect(route.GET(new Request('https://preview.findmydoc.eu/api/posts'), context)).rejects.toBe(
      initializationError,
    )
    expect(routeMocks.payloadHandler).not.toHaveBeenCalled()
  })
})
