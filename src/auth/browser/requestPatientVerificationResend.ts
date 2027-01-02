export const patientVerificationResendAction = '/api/auth/register/patient/resend'

export async function requestPatientVerificationResend(email: string): Promise<void> {
  const response = await fetch(patientVerificationResendAction, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
    redirect: 'error',
  })
  if (!response.ok) throw new Error('REQUEST_UNAVAILABLE')
}
