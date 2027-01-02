import type { UiCopyLocale } from '@/i18n/requestLocale'

export const passwordResetRequestAction = '/api/auth/password/reset'

type PasswordResetRequest = { email: string; locale?: UiCopyLocale }
export type RecoveryRequestFailure = 'invalid-email' | 'retry'

export async function requestPasswordReset({
  email,
  locale,
}: PasswordResetRequest): Promise<RecoveryRequestFailure | void> {
  try {
    const response = await fetch(passwordResetRequestAction, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, locale }),
    })

    if (!response.ok) return response.status === 400 ? 'invalid-email' : 'retry'
  } catch {
    return 'retry'
  }
}
