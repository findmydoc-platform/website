import { z } from 'zod'

async function post(
  body: { action: 'start' } | { action: 'complete'; credential: string },
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetch('/api/auth/workspace', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    body: JSON.stringify(body),
    signal: AbortSignal.any([signal, AbortSignal.timeout(body.action === 'start' ? 8000 : 25000)]),
  })
  if (!response.ok) throw new Error('Sign-in not approved')
  return response.json()
}

const challenge = z.strictObject({ clientId: z.string().min(1), nonce: z.string().regex(/^[a-f0-9]{64}$/) })
const approval = z.strictObject({ ok: z.literal(true) })

export async function beginWorkspaceSignIn(signal: AbortSignal) {
  return challenge.parse(await post({ action: 'start' }, signal))
}

export async function completeWorkspaceSignIn(credential: string, signal: AbortSignal) {
  approval.parse(await post({ action: 'complete', credential }, signal))
}
