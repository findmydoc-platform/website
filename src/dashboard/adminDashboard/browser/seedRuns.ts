import { z } from 'zod/mini'

import type { SeedRunType, SeedRunViewModel } from '@/features/adminDashboard/seedingViewModel'

const optionalText = z.optional(
  z.pipe(
    z.string(),
    z.transform((value) => value || undefined),
  ),
)
const chunk = {
  chunkIndex: z.optional(z.number()),
  chunkTotal: z.optional(z.number()),
}

const seedRun = z.object({
  runId: z.string(),
  type: z.enum(['baseline', 'demo']),
  reset: z.boolean(),
  queue: z.string(),
  title: optionalText,
  status: z.enum(['queued', 'running', 'completed', 'partial', 'failed', 'cancelled']),
  createdAt: z.string(),
  completedAt: optionalText,
  activeStepName: optionalText,
  jobs: z.array(
    z.object({
      id: z.string(),
      order: z.number(),
      status: z.enum(['queued', 'running', 'succeeded', 'failed', 'cancelled', 'skipped']),
      title: optionalText,
      stepName: z.string(),
      kind: z.string(),
      collection: optionalText,
      fileName: optionalText,
      ...chunk,
      created: z.number(),
      updated: z.number(),
      warnings: z.array(z.string()),
      failures: z.array(z.string()),
    }),
  ),
  logs: z.array(
    z.object({
      id: z.string(),
      severity: z.enum(['INFO', 'WARN', 'ERROR']),
      text: z.string(),
      title: optionalText,
      jobId: optionalText,
      stepName: optionalText,
      ...chunk,
    }),
  ),
  progress: z.object({ completed: z.number(), total: z.number(), percent: z.number() }),
  hasActiveJob: z.boolean(),
  finalFlush: z.optional(
    z.object({
      status: z.enum(['executed', 'failed', 'skipped']),
      tagCount: z.number(),
      pathCount: z.number(),
      failureCount: z.number(),
      reason: z.optional(z.enum(['no-public-work', 'incomplete-atomic-group', 'planner-error', 'executor-error'])),
    }),
  ),
})

const runQuery = (runId?: string | null) => (runId ? `?${new URLSearchParams({ runId })}` : '')

async function parseSeedRun(response: Response): Promise<SeedRunViewModel | null> {
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null)
    if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') {
      throw new Error(body.error)
    }
    throw new Error(`${response.status} ${response.statusText}`.trim())
  }

  const data: unknown = await response.json()
  const parsed = seedRun.safeParse(data)
  if (parsed.success) {
    const { createdAt: _createdAt, ...run } = parsed.data
    return run
  }
  if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') return null
  throw new Error('Unexpected response')
}

export async function readSeedRun(runId?: string | null, signal?: AbortSignal): Promise<SeedRunViewModel | null> {
  return parseSeedRun(await fetch(`/api/seed${runQuery(runId)}`, { credentials: 'include', signal }))
}

export async function advanceSeedRun(runId?: string | null): Promise<SeedRunViewModel | null> {
  return parseSeedRun(await fetch(`/api/seed/advance${runQuery(runId)}`, { credentials: 'include' }))
}

async function queuedSeedRun(response: Response): Promise<SeedRunViewModel> {
  const snapshot = await parseSeedRun(response)
  if (!snapshot) throw new Error('Unexpected response')
  return snapshot
}

type StartSeedResult = { kind: 'queued'; snapshot: SeedRunViewModel } | { kind: 'existing' | 'failed'; message: string }

export async function startSeedRun(type: SeedRunType, options?: { reset?: boolean }): Promise<StartSeedResult> {
  const params = new URLSearchParams({ type })
  if (options?.reset) params.set('reset', '1')
  try {
    const response = await fetch(`/api/seed?${params}`, { credentials: 'include', method: 'POST' })
    return { kind: 'queued', snapshot: await queuedSeedRun(response) }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { kind: message.includes('already active') ? 'existing' : 'failed', message }
  }
}

export async function retrySeedRun(runId: string, jobId?: string): Promise<SeedRunViewModel> {
  const params = new URLSearchParams({ runId })
  if (jobId) params.set('jobId', jobId)
  return queuedSeedRun(await fetch(`/api/seed/retry?${params}`, { credentials: 'include', method: 'POST' }))
}
