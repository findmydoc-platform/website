import { isValidEmail, normalizeEmail } from '../../auth/utilities/emailNormalization'
import { TransactionalEmailError } from './errors'

function invalid(): never {
  throw new TransactionalEmailError('environment-unavailable')
}

export function normalizePreviewRecipients(input: unknown, mode: 'stored' | 'batch' = 'stored'): string[] {
  if (!Array.isArray(input)) invalid()
  const recipients = new Set<string>()
  for (const value of input) {
    if (typeof value !== 'string') invalid()
    const address = normalizeEmail(value)
    if (!isValidEmail(address) || /[*?]/.test(address) || (mode === 'stored' && recipients.has(address))) invalid()
    recipients.add(address)
  }
  return [...recipients]
}

export function validatePreviewDigests(input: unknown, keys?: readonly { version: string }[]): string[] {
  if (
    !Array.isArray(input) ||
    input.some((value) => typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}:[a-f0-9]{64}$/.test(value)) ||
    new Set(input).size !== input.length ||
    (keys && input.some((value) => !keys.some(({ version }) => value.startsWith(version + ':'))))
  )
    invalid()
  return input
}
