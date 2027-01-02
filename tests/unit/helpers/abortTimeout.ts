import { vi } from 'vitest'

export function mockAbortTimeout() {
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((delay) => {
    const deadline = new AbortController()
    setTimeout(() => deadline.abort(), delay)
    return deadline.signal
  })
}

export function stallMembershipCheck(onAbort?: () => Promise<void>) {
  const network = globalThis.fetch
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (!request.url.includes('/hasMember/')) return network(request)
    await new Promise<void>((resolve) => request.signal.addEventListener('abort', () => resolve(), { once: true }))
    await onAbort?.()
    throw request.signal.reason
  })
}
