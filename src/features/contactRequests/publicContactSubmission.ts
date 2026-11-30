import { z } from 'zod'

export const publicContactSlug = 'public-contact'
export const maximumContactRequestBytes = 32 * 1024

const contactEmail = z.string().max(254).email()
const maximumContactMessageBytes = 16 * 1024
const maximumContactNameLength = 200
// Keep existing contact and legacy clinic form fields bounded. Notifications only use the message.
const trackingFields = new Set(['clinic', 'source'])
const legacyClinicFields = new Set([
  'clinic_id',
  'clinic_slug',
  'doctor_id',
  'phone_number',
  'preferred_date',
  'preferred_time',
  'treatment_id',
])

type SubmissionField = { field: string; value: string }

function validContactMessage(value: string): boolean {
  return (
    value.trim().length > 0 &&
    new TextEncoder().encode(value).byteLength <= maximumContactMessageBytes &&
    !value.includes('\0')
  )
}

export function contactMessageField(data: readonly SubmissionField[] | null | undefined): string | null {
  const matches = data?.filter(({ field }) => field === 'message') ?? []
  const message = matches[0]?.value
  return matches.length === 1 && typeof message === 'string' && validContactMessage(message) ? message : null
}

export function readPublicContactSubmission(
  data: unknown,
): { message: string | null; submissionData: SubmissionField[] } | null {
  if (!Array.isArray(data) || data.length > 12) return null

  const fields = new Map<string, string>()
  for (const item of data) {
    if (!item || typeof item !== 'object') return null
    const { field, value } = item as Record<string, unknown>
    if (typeof field !== 'string' || typeof value !== 'string' || fields.has(field)) return null
    fields.set(field, value)
  }

  const email = fields.get('email')
  if (!contactEmail.safeParse(email).success) return null
  for (const [key, value] of fields) {
    if (key === 'email' || key === 'name' || key === 'message') continue
    if (trackingFields.has(key) && /^[a-zA-Z0-9_-]{1,120}$/.test(value)) continue
    if (legacyClinicFields.has(key) && value.length <= 256 && !value.includes('\0')) continue
    return null
  }

  const submissionData = Array.from(fields, ([field, value]) => ({ field, value }))
  const name = fields.get('name')
  const message = fields.get('message')
  if (name === undefined && message === undefined) return { message: null, submissionData }
  if (!name || name.trim().length === 0 || name.length > maximumContactNameLength || name.includes('\0')) return null
  return typeof message === 'string' && validContactMessage(message) ? { message, submissionData } : null
}
