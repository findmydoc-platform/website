import { vi } from 'vitest'

export function mockAbortTimeout() {
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((delay) => {
    const deadline = new AbortController()
    setTimeout(() => deadline.abort(), delay)
    return deadline.signal
  })
}
