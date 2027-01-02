import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { advanceSeedRun, readSeedRun, retrySeedRun, startSeedRun } from '@/dashboard/adminDashboard/browser/seedRuns'

const completed = {
  runId: 'run-1',
  type: 'baseline',
  reset: false,
  queue: 'seed:run-1',
  status: 'completed',
  createdAt: '2026-03-19T09:00:00.000Z',
  jobs: [
    {
      id: 'job-1',
      order: 1,
      status: 'succeeded',
      stepName: 'globals',
      kind: 'globals',
      created: 2,
      updated: 1,
      warnings: [],
      failures: [],
      input: { runId: 'run-1' },
    },
  ],
  logs: [{ id: 'log-1', severity: 'INFO', text: 'Globals saved', runId: 'run-1' }],
  progress: { completed: 1, total: 1, percent: 100 },
  hasActiveJob: false,
  finalFlush: { status: 'executed', tagCount: 2, pathCount: 1, failureCount: 0 },
}

const queued = {
  ...completed,
  status: 'queued',
  jobs: completed.jobs.map((job) => ({ ...job, status: 'queued', created: 0, updated: 0 })),
  logs: [],
  progress: { completed: 0, total: 1, percent: 0 },
  finalFlush: undefined,
}

describe('seed run browser commands', () => {
  const fetch = vi.fn<typeof globalThis.fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetch.mockReset())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the requested run with the session and abort signal and strips server-only fields', async () => {
    fetch.mockResolvedValue(Response.json(completed))
    const { signal } = new AbortController()

    const run = await readSeedRun('run-1', signal)

    expect(fetch).toHaveBeenCalledWith('/api/seed?runId=run-1', { credentials: 'include', signal })
    expect(run?.jobs[0]).toMatchObject({ status: 'succeeded', created: 2, updated: 1 })
    expect(run?.jobs[0]).not.toHaveProperty('input')
    expect(run?.logs).toEqual([{ id: 'log-1', severity: 'INFO', text: 'Globals saved' }])
    expect(run?.finalFlush).toMatchObject({ status: 'executed', tagCount: 2, pathCount: 1 })
    expect(run).not.toHaveProperty('createdAt')
  })

  it('advances the specified run and clears it when the server no longer has it', async () => {
    fetch.mockResolvedValue(Response.json({ message: 'Seed run not found' }))

    await expect(advanceSeedRun('run/2&reset=1')).resolves.toBeNull()
    expect(fetch).toHaveBeenCalledWith('/api/seed/advance?runId=run%2F2%26reset%3D1', { credentials: 'include' })
  })

  it('starts a demo reset with the current session and returns the queued run', async () => {
    fetch.mockResolvedValue(Response.json({ ...queued, type: 'demo', reset: true }, { status: 202 }))

    await expect(startSeedRun('demo', { reset: true })).resolves.toMatchObject({
      kind: 'queued',
      snapshot: { runId: 'run-1', status: 'queued', type: 'demo', reset: true },
    })
    expect(fetch).toHaveBeenCalledWith('/api/seed?type=demo&reset=1', { credentials: 'include', method: 'POST' })
  })

  it('distinguishes an active run from a rejected start while retaining the server message', async () => {
    const active = 'A seed run is already active.'
    const denied = 'Seeding disabled for this account'
    fetch
      .mockResolvedValueOnce(Response.json({ error: active }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ error: denied }, { status: 403 }))

    await expect(startSeedRun('baseline')).resolves.toEqual({ kind: 'existing', message: active })
    await expect(startSeedRun('baseline')).resolves.toEqual({ kind: 'failed', message: denied })
  })

  it.each([
    [undefined, '/api/seed/retry?runId=old%2Frun'],
    ['job&1', '/api/seed/retry?runId=old%2Frun&jobId=job%261'],
  ])('queues a retry with jobId %s', async (jobId, url) => {
    fetch.mockResolvedValue(Response.json(queued, { status: 202 }))

    await expect(retrySeedRun('old/run', jobId)).resolves.toMatchObject({ runId: 'run-1' })
    expect(fetch).toHaveBeenCalledWith(url, { credentials: 'include', method: 'POST' })
  })

  it('uses the HTTP status when retry fails without a JSON error', async () => {
    fetch.mockResolvedValue(new Response('Unavailable', { status: 503, statusText: 'Service Unavailable' }))
    await expect(retrySeedRun('run-1')).rejects.toThrow('503 Service Unavailable')
  })

  it('only accepts a missing run as a read result', async () => {
    const missing = { message: 'No seed run yet' }
    fetch.mockResolvedValueOnce(Response.json(missing)).mockResolvedValueOnce(Response.json(missing))
    await expect(readSeedRun()).resolves.toBeNull()
    await expect(retrySeedRun('run-1')).rejects.toThrow('Unexpected response')
  })

  it('rejects a snapshot if nested job data cannot be displayed safely', async () => {
    fetch.mockResolvedValue(Response.json({ ...completed, jobs: [{ ...completed.jobs[0], warnings: [{}] }] }))
    await expect(readSeedRun('run-1')).rejects.toThrow('Unexpected response')
  })
})
