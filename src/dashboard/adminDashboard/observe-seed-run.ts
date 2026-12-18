import type { SeedRunViewModel } from '@/features/adminDashboard/seedingViewModel'

const pollIntervalMs = 1000

export function observeSeedRun(
  read: (signal: AbortSignal) => Promise<SeedRunViewModel | null>,
  advanceIfIdle: (snapshot: SeedRunViewModel | null) => Promise<unknown>,
) {
  const scope = new AbortController()
  let reading = false
  const timer = window.setInterval(async () => {
    if (reading || scope.signal.aborted) return
    reading = true
    try {
      const snapshot = await read(scope.signal)
      if (!scope.signal.aborted) await advanceIfIdle(snapshot)
    } finally {
      reading = false
    }
  }, pollIntervalMs)
  return () => {
    scope.abort()
    window.clearInterval(timer)
  }
}
