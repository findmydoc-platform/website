import { PATIENT_INQUIRIES_PATHS } from '@/i18n/patientInquiriesPath'

export type PatientVerificationResult = 'invalid' | 'retry' | 'completed' | 'inquiry-continuation'

export async function confirmPatientEmail(csrf: string): Promise<PatientVerificationResult> {
  try {
    const response = await fetch('/auth/callback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ csrf }),
      redirect: 'error',
    })
    if (!response.ok) return response.status === 503 ? 'retry' : 'invalid'

    const body: unknown = await response.json().catch(() => null)
    if (
      !body ||
      typeof body !== 'object' ||
      !('redirectTo' in body) ||
      body.redirectTo !== PATIENT_INQUIRIES_PATHS.de
    ) {
      return 'invalid'
    }
    if (!('inquiryContinuationPending' in body)) return 'completed'
    if (typeof body.inquiryContinuationPending !== 'boolean') return 'invalid'
    return body.inquiryContinuationPending ? 'inquiry-continuation' : 'completed'
  } catch {
    return 'retry'
  }
}
