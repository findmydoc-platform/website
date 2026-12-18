import type { SeedRunSummary } from '@/components/organisms/DeveloperDashboard/Seeding/SeedingCardView'

const pollIntervalMs = 1000

export function observeSeedRun(
  read: (signal: AbortSignal) => Promise<SeedRunSummary | null>,
  advanceIfIdle: (snapshot: SeedRunSummary | null) => Promise<unknown>,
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
