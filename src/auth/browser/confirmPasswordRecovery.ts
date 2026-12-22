import { RECOVERY_COMPLETION_PATH } from '@/i18n/patientAuthPath'

type RecoveryConfirmationResult = 'confirmed' | 'invalid' | 'retry'

export async function confirmPasswordRecovery(csrf: string): Promise<RecoveryConfirmationResult> {
  try {
    const response = await fetch('/auth/callback?flow=recovery', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csrf }),
      redirect: 'error',
    })
    if (!response.ok) return response.status === 503 ? 'retry' : 'invalid'

    const body: unknown = await response.json().catch(() => null)
    if (typeof body !== 'object' || body === null || !('redirectTo' in body)) return 'invalid'
    return body.redirectTo === RECOVERY_COMPLETION_PATH ? 'confirmed' : 'invalid'
  } catch {
    return 'retry'
  }
}
