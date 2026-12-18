import type { Payload, PayloadRequest } from 'payload'
import { readClinicAccessState } from '@/auth/utilities/clinicAccessState'

export const normalizeClinicId = (value: unknown): number | null => {
  if (value === null || value === undefined) return null

  const str = String(value).trim()
  if (!str.length) return null

  const withoutPrefix = str.startsWith('clinic-') ? str.slice('clinic-'.length) : str
  const asNumber = Number(withoutPrefix)

  return Number.isFinite(asNumber) ? asNumber : null
}

export async function getUserAssignedClinicId(
  user: PayloadRequest['user'],
  payload: Payload,
  req?: PayloadRequest,
): Promise<number | null> {
  if (!user || user.collection !== 'clinicStaff') {
    return null
  }

  try {
    const accessState = await readClinicAccessState(payload, user.id, req)
    if (!accessState) {
      payload.logger.warn(`No access-ready clinic staff principal found for user ${user.id}`)
      return null
    }

    return normalizeClinicId(accessState.clinic.id)
  } catch (error) {
    payload.logger.error(error, 'Error getting clinic assignment')
    return null
  }
}
