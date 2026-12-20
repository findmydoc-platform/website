export type RecoveryPasswordInput = { password?: string; confirmPassword?: string }

type PasswordResetOutcome =
  | { status: 'completed'; destination: 'patient' | 'admin' | 'inquiry-continuation' }
  | { status: 'retry' | 'invalid' | 'password-rejected' }

function readCompletion(body: unknown): PasswordResetOutcome {
  if (!body || typeof body !== 'object' || !('redirectTo' in body)) return { status: 'invalid' }
  const pending = 'inquiryContinuationPending' in body ? body.inquiryContinuationPending : false
  if (typeof pending !== 'boolean') return { status: 'invalid' }
  if (body.redirectTo === '/login/patient?status=recovery-complete') {
    return { status: 'completed', destination: pending ? 'inquiry-continuation' : 'patient' }
  }
  if (!pending && body.redirectTo === '/admin/login?status=recovery-complete') {
    return { status: 'completed', destination: 'admin' }
  }
  return { status: 'invalid' }
}

export async function completePasswordReset(
  csrf: string,
  { password, confirmPassword }: RecoveryPasswordInput,
): Promise<PasswordResetOutcome> {
  try {
    const response = await fetch('/auth/password/complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csrf, password, confirmPassword }),
      redirect: 'error',
    })
    if (response.status === 503) return { status: 'retry' }
    if (response.status === 422) return { status: 'password-rejected' }
    if (!response.ok) return { status: 'invalid' }
    return readCompletion(await response.json().catch(() => null))
  } catch {
    return { status: 'retry' }
  }
}
