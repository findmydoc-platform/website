import { vi } from 'vitest'

export function stubResizeObserver() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
}

export function stubResizeNotifications() {
  const observers = new Map<() => void, Set<Element>>()
  function resize(element: Element) {
    for (const [notify, targets] of observers) if (targets.has(element)) notify()
  }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe(element: Element) {
        const targets = observers.get(this.callback) ?? new Set<Element>()
        targets.add(element)
        observers.set(this.callback, targets)
      }
      disconnect() {
        observers.delete(this.callback)
      }
    },
  )
  return { resize, activeCount: () => observers.size }
}
