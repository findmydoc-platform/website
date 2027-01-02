'use client'

import React, { useCallback, useRef, useState } from 'react'
import { ConfirmationModal, toast, useAuth, useModal } from '@payloadcms/ui'

import {
  normalizeSeedingWidgetControls,
  SeedingCardView,
  modeFromRuntimeEnv,
  type DashboardUserType,
  type SeedLogLine,
  type SeedingCardMode,
  type SeedingWidgetControls,
  type SeedRunSummary,
} from '@/components/organisms/DeveloperDashboard/Seeding/SeedingCardView'
import { formatSeedRetryTitle, formatSeedRunTitle, formatSeedStepTitle } from '@/features/seeding/labels'
import {
  advanceSeedRun as requestSeedAdvance,
  readSeedRun,
  retrySeedRun as requestSeedRetry,
  startSeedRun,
} from './browser/seedRuns'
import { observeSeedRun } from './observe-seed-run'

type SeedRunType = SeedRunSummary['type']

type SeedingCardAdapterProps = {
  mode?: SeedingCardMode
  controls?: unknown
  forcedUserType?: DashboardUserType
}

const STORAGE_KEY = 'developer-dashboard:seed-run-id'

const isDashboardUserType = (value: unknown): value is DashboardUserType => {
  return value === 'platform' || value === 'clinic' || value === 'patient' || value === 'unknown'
}

const isTerminalRunStatus = (status: SeedRunSummary['status']): boolean => {
  return status === 'completed' || status === 'partial' || status === 'failed' || status === 'cancelled'
}

const clipLogLines = (lines: SeedLogLine[], maxLines: number): SeedLogLine[] => {
  if (lines.length <= maxLines) return lines

  const skipped = lines.length - maxLines
  return [
    { id: 'truncated', severity: 'INFO', text: `Output truncated: ${skipped} older line(s) hidden.` },
    ...lines.slice(lines.length - maxLines),
  ]
}

const formatLogEntry = (entry: SeedRunSummary['logs'][number]): SeedLogLine => {
  const parts: string[] = []
  if (entry.jobId) {
    parts.push(`#${entry.jobId.slice(0, 8)}`)
  }
  if (entry.title) {
    parts.push(entry.title)
  } else if (entry.stepName) {
    parts.push(formatSeedStepTitle(entry.stepName))
  }
  if (typeof entry.chunkIndex === 'number' && typeof entry.chunkTotal === 'number') {
    parts.push(`chunk ${entry.chunkIndex}/${entry.chunkTotal}`)
  }

  const prefix = parts.length > 0 ? `${parts.join(' · ')} · ` : ''

  return {
    id: entry.id,
    severity: entry.severity,
    text: `${prefix}${entry.text}`,
  }
}

const buildLogLines = (args: {
  error: string | null
  run: SeedRunSummary | null
  controls: SeedingWidgetControls
}): SeedLogLine[] => {
  const lines: SeedLogLine[] = []

  if (args.error) {
    lines.push({ id: 'transport-error', severity: 'ERROR', text: `Seed request failed: ${args.error}` })
  }

  if (!args.run) {
    return clipLogLines(lines, args.controls.maxLines)
  }

  for (const entry of args.run.logs) {
    lines.push(formatLogEntry(entry))
  }

  return clipLogLines(lines, args.controls.maxLines)
}

const toLogText = (lines: SeedLogLine[]): string => lines.map((line) => `[${line.severity}] ${line.text}`).join('\n')

const downloadFile = (filename: string, content: string, mimeType: string): void => {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')

  anchor.href = url
  anchor.download = filename

  document.body.append(anchor)
  anchor.click()
  anchor.remove()

  URL.revokeObjectURL(url)
}

const readStoredRunId = (): string | null => {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

const writeStoredRunId = (runId: string | null): void => {
  if (typeof window === 'undefined') return
  try {
    if (runId) {
      window.localStorage.setItem(STORAGE_KEY, runId)
    } else {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  } catch {}
}

export const SeedingCardAdapter: React.FC<SeedingCardAdapterProps> = (props) => {
  const [loading, setLoading] = useState(false)
  const [run, setRun] = useState<SeedRunSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [baselineSeededThisSession, setBaselineSeededThisSession] = useState(false)
  const [demoSeededThisSession, setDemoSeededThisSession] = useState(false)
  const requestLockRef = useRef(false)

  const { user } = useAuth()
  const { openModal } = useModal()
  const signedInUserType = user?.userType
  const userType: DashboardUserType =
    props.forcedUserType ?? (isDashboardUserType(signedInUserType) ? signedInUserType : 'unknown')

  const controls = normalizeSeedingWidgetControls(props.controls)

  const mode =
    props.mode ??
    modeFromRuntimeEnv({
      publicDeploymentEnv: process.env.NEXT_PUBLIC_DEPLOYMENT_ENV,
      nodeEnv: process.env.NODE_ENV,
      vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
    })

  const isPlatform = userType === 'platform'

  const applyRunSnapshot = useCallback((snapshot: SeedRunSummary | null) => {
    setRun(snapshot)
    if (snapshot && !isTerminalRunStatus(snapshot.status)) {
      writeStoredRunId(snapshot.runId)
    } else {
      writeStoredRunId(null)
    }
  }, [])

  const runRequest = useCallback(async <T,>(operation: () => Promise<T>): Promise<T | null> => {
    if (requestLockRef.current) {
      return null
    }

    requestLockRef.current = true
    setLoading(true)
    try {
      return await operation()
    } finally {
      requestLockRef.current = false
      setLoading(false)
    }
  }, [])

  const loadSeedRun = useCallback(
    async (
      requestedRunId?: string | null,
      options?: { restoreTerminal?: boolean; signal?: AbortSignal },
    ): Promise<SeedRunSummary | null> => {
      setError(null)

      try {
        const snapshot = await readSeedRun(requestedRunId, options?.signal)
        if (options?.signal?.aborted) return null
        if (snapshot && options?.restoreTerminal === false && isTerminalRunStatus(snapshot.status)) {
          applyRunSnapshot(null)
          return null
        }

        applyRunSnapshot(snapshot)
        return snapshot
      } catch (loadError: unknown) {
        if (options?.signal?.aborted) return null
        const message = loadError instanceof Error ? loadError.message : String(loadError)
        setError(message)
        if (requestedRunId) {
          applyRunSnapshot(null)
        }
        return null
      }
    },
    [applyRunSnapshot],
  )

  const advanceSeedRun = useCallback(
    async (requestedRunId?: string | null): Promise<SeedRunSummary | null> => {
      return runRequest(async () => {
        setError(null)

        try {
          const snapshot = await requestSeedAdvance(requestedRunId)
          applyRunSnapshot(snapshot)
          return snapshot
        } catch (advanceError: unknown) {
          const message = advanceError instanceof Error ? advanceError.message : String(advanceError)
          setError(message)
          return null
        }
      })
    },
    [applyRunSnapshot, runRequest],
  )

  const advanceSeedRunIfIdle = useCallback(
    async (snapshot: SeedRunSummary | null): Promise<SeedRunSummary | null> => {
      if (!snapshot) return null
      if (isTerminalRunStatus(snapshot.status)) return snapshot
      if (snapshot.hasActiveJob) return snapshot
      if (requestLockRef.current) return snapshot

      return advanceSeedRun(snapshot.runId)
    },
    [advanceSeedRun],
  )

  const activeRunId = run?.runId ?? null
  const activeRunStatus = run?.status ?? null

  const restoreActiveSeedRun = useCallback(
    (card: HTMLDivElement | null) => {
      if (!card || !isPlatform) return
      const scope = new AbortController()

      void Promise.resolve().then(() => {
        if (scope.signal.aborted) return
        const storedRunId = readStoredRunId()
        if (!storedRunId) {
          applyRunSnapshot(null)
          return
        }
        void loadSeedRun(storedRunId, { restoreTerminal: false, signal: scope.signal }).then((snapshot) => {
          if (!scope.signal.aborted && snapshot) void advanceSeedRunIfIdle(snapshot)
        })
      })
      return () => scope.abort()
    },
    [advanceSeedRunIfIdle, applyRunSnapshot, isPlatform, loadSeedRun],
  )

  const monitorSeedRun = useCallback(
    (widget: HTMLDivElement | null) => {
      if (!widget || !isPlatform || !activeRunId || !activeRunStatus || isTerminalRunStatus(activeRunStatus)) return
      return observeSeedRun((signal) => loadSeedRun(activeRunId, { signal }), advanceSeedRunIfIdle)
    },
    [advanceSeedRunIfIdle, activeRunId, activeRunStatus, isPlatform, loadSeedRun],
  )

  const runSeed = useCallback(
    async (type: SeedRunType, opts?: { reset?: boolean }) => {
      const outcome = await runRequest(async () => {
        setError(null)

        const result = await startSeedRun(type, opts)
        if (result.kind === 'queued') {
          applyRunSnapshot(result.snapshot)
          if (type === 'baseline') setBaselineSeededThisSession(true)
          if (type === 'demo') setDemoSeededThisSession(true)

          toast.success(
            `Seed run queued: ${formatSeedRunTitle(type, opts?.reset ?? false)} · ${result.snapshot.progress.total} job(s)`,
          )
        } else {
          setError(result.message)
          toast.error(`Seed failed: ${result.message}`)
        }
        return result
      })
      if (outcome?.kind === 'existing') await loadSeedRun()
      if (outcome?.kind !== 'queued') return null
      await advanceSeedRunIfIdle(outcome.snapshot)
      return outcome.snapshot
    },
    [advanceSeedRunIfIdle, applyRunSnapshot, loadSeedRun, runRequest],
  )

  const retrySeedRun = useCallback(
    async (runId: string, jobId?: string) => {
      const snapshot = await runRequest(async () => {
        setError(null)

        try {
          const snapshot = await requestSeedRetry(runId, jobId)
          applyRunSnapshot(snapshot)
          toast.success(
            `Retry queued: ${snapshot.title ?? formatSeedRetryTitle(formatSeedRunTitle(snapshot.type, snapshot.reset))} · ${snapshot.progress.total} job(s)`,
          )

          return snapshot
        } catch (retryError: unknown) {
          const message = retryError instanceof Error ? retryError.message : String(retryError)
          setError(message)
          toast.error(`Retry failed: ${message}`)
          return null
        }
      })
      await advanceSeedRunIfIdle(snapshot)
      return snapshot
    },
    [advanceSeedRunIfIdle, applyRunSnapshot, runRequest],
  )

  const canReset = mode !== 'production'

  const baselineResetModalSlug = 'developer-dashboard-seeding-baseline-reset'
  const demoResetModalSlug = 'developer-dashboard-seeding-demo-reset'

  const onSeedBaseline = useCallback(async () => {
    if (canReset && baselineSeededThisSession) {
      openModal(baselineResetModalSlug)
      return
    }

    await runSeed('baseline')
  }, [baselineResetModalSlug, baselineSeededThisSession, canReset, openModal, runSeed])

  const onConfirmBaselineReset = useCallback(async () => {
    await runSeed('baseline', { reset: true })
  }, [runSeed])

  const onSeedDemo = useCallback(async () => {
    if (!demoSeededThisSession) {
      await runSeed('demo')
      return
    }

    if (canReset) openModal(demoResetModalSlug)
  }, [canReset, demoResetModalSlug, demoSeededThisSession, openModal, runSeed])

  const onConfirmDemoReset = useCallback(async () => {
    await runSeed('demo', { reset: true })
  }, [runSeed])

  const baselineButtonLabel = canReset && baselineSeededThisSession ? 'Reseed Baseline (Reset)' : 'Seed Baseline'
  const demoButtonLabel = demoSeededThisSession ? 'Reseed Demo (Reset)' : 'Seed Demo'

  const logLines = buildLogLines({ error, run, controls })

  const onCopyLogs = useCallback(async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard) {
        toast.error('Copy failed: Clipboard API unavailable')
        return
      }

      await navigator.clipboard.writeText(toLogText(logLines))
      toast.success('Logs copied to clipboard')
    } catch (copyError: unknown) {
      const message = copyError instanceof Error ? copyError.message : String(copyError)
      toast.error(`Copy failed: ${message}`)
    }
  }, [logLines])

  const onExportLogFile = useCallback(() => {
    const timestamp = new Date().toISOString().replaceAll(':', '-')
    downloadFile(`seed-logs-${timestamp}.log`, toLogText(logLines), 'text/plain;charset=utf-8')
    toast.success('Exported .log file')
  }, [logLines])

  const onExportJSONFile = useCallback(() => {
    const timestamp = new Date().toISOString().replaceAll(':', '-')

    const jsonPayload = JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        controls,
        run,
        error,
        lines: logLines,
      },
      null,
      2,
    )

    downloadFile(`seed-logs-${timestamp}.json`, jsonPayload, 'application/json;charset=utf-8')
    toast.success('Exported .json file')
  }, [controls, error, logLines, run])

  return (
    <div ref={monitorSeedRun} style={{ display: 'contents' }}>
      <SeedingCardView
        cardRef={restoreActiveSeedRun}
        mode={mode}
        userType={userType}
        isPlatformUser={isPlatform}
        loading={loading}
        error={error}
        run={run}
        controls={controls}
        logLines={logLines}
        baselineButtonLabel={baselineButtonLabel}
        demoButtonLabel={demoButtonLabel}
        onSeedBaseline={onSeedBaseline}
        onSeedDemo={onSeedDemo}
        onRetryUnfinishedJobs={() => {
          if (run?.runId) {
            void retrySeedRun(run.runId)
          }
        }}
        onRetryJob={(jobId) => {
          if (run?.runId) {
            void retrySeedRun(run.runId, jobId)
          }
        }}
        onCopyLogs={onCopyLogs}
        onExportLogFile={onExportLogFile}
        onExportJSONFile={onExportJSONFile}
      />

      <ConfirmationModal
        heading="Reset baseline seed?"
        body={
          'This will delete demo data first (posts, clinics, doctors, reviews, etc.), then delete baseline reference data (treatments, categories, tags, etc.), and finally re-seed baseline. Available to platform users outside production.'
        }
        confirmLabel="Confirm reset"
        modalSlug={baselineResetModalSlug}
        onConfirm={onConfirmBaselineReset}
      />

      <ConfirmationModal
        heading="Reset demo seed?"
        body={
          'This will delete demo data (posts, clinics, doctors, reviews, etc.) and then re-seed it. Baseline reference data is not removed.'
        }
        confirmLabel="Confirm reset"
        modalSlug={demoResetModalSlug}
        onConfirm={onConfirmDemoReset}
      />
    </div>
  )
}

export type {
  SeedRunSummary,
  SeedingCardMode,
  DashboardUserType,
  SeedingWidgetControls,
} from '@/components/organisms/DeveloperDashboard/Seeding/SeedingCardView'
