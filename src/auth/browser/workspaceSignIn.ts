import { z } from 'zod'
import { challengeLifetime } from '@/auth/workspace/timing'

async function post(
  body: { action: 'start' } | { action: 'extend'; nonce: string } | { action: 'complete'; credential: string },
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch('/api/auth/workspace', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(body.action === 'complete' ? 25000 : 8000)]),
  })
  if (!response.ok) throw new Error('Sign-in not approved')
  return response.json()
}

const challenge = z.strictObject({ clientId: z.string().min(1), nonce: z.string().regex(/^[a-f0-9]{64}$/) })
const approval = z.strictObject({ ok: z.literal(true) })

const extension = approval.extend({ canExtend: z.boolean() })
export type WorkspaceTime = { kind: 'ready' | 'extending' | 'extended' } | { kind: 'warning'; extend?: () => void }

export async function beginWorkspaceSignIn(
  signal: AbortSignal,
  notify: (state: WorkspaceTime) => void,
  expire: () => void,
) {
  const start = Date.now()
  const attempt = challenge.parse(await post({ action: 'start' }, signal))
  signal.throwIfAborted()
  let closed = false
  let renewal: Promise<boolean> | undefined
  let timers: AbortController

  function stop() {
    closed = true
    timers.abort()
  }

  function schedule(from: number, canExtend: boolean) {
    timers = new AbortController()
    const options = { once: true, signal: timers.signal }
    const remaining = Math.max(0, from + challengeLifetime * 1000 - Date.now())
    AbortSignal.timeout(Math.max(0, remaining - 60000)).addEventListener(
      'abort',
      () => notify({ kind: 'warning', extend: canExtend ? extend : undefined }),
      options,
    )
    AbortSignal.timeout(remaining).addEventListener(
      'abort',
      () => {
        stop()
        expire()
      },
      options,
    )
  }

  function extend() {
    if (closed || renewal) return
    timers.abort()
    notify({ kind: 'extending' })
    const from = Date.now()
    renewal = post({ action: 'extend', nonce: attempt.nonce }, signal)
      .then((response) => {
        const { canExtend } = extension.parse(response)
        if (!closed) {
          schedule(from, canExtend)
          notify({ kind: 'extended' })
        }
        return true
      })
      .catch(() => {
        if (!closed) {
          stop()
          expire()
        }
        return false
      })
      .finally(() => {
        renewal = undefined
      })
  }

  signal.addEventListener('abort', stop)
  schedule(start, true)
  return {
    ...attempt,
    async complete(credential?: string) {
      if (closed) throw new Error('Sign-in expired')
      stop()
      if (!credential || (renewal && !(await renewal))) throw new Error('Sign-in not confirmed')
      approval.parse(await post({ action: 'complete', credential }, signal))
    },
  }
}
