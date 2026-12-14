import type { CollectionBeforeChangeHook } from 'payload'

import { isClinicStaff } from '@/access/isClinicStaff'
import { getUserAssignedClinicId, normalizeClinicId } from '@/access/utils/getClinicAssignment'
import { extractRelationId } from '@/collections/common/mediaPathHelpers'

const DEFAULT_NO_ASSIGNMENT_MESSAGE = 'Clinic staff must be assigned to a clinic before creating or updating records'
const DEFAULT_CLINIC_MISMATCH_MESSAGE = 'Clinic staff cannot assign records to another clinic'

type RelationInput = string | number | { id?: string | number; value?: string | number } | null | undefined

const getRelationId = (value: unknown): string | null => extractRelationId(value as RelationInput)

const getClinicIdFromValue = (value: unknown): number | null => {
  const relationId = getRelationId(value)
  return normalizeClinicId(relationId ?? value)
}

export function beforeChangeAssignClinicFromUser(options?: {
  clinicField?: string
  noAssignmentMessage?: string
  clinicMismatchMessage?: string
}): CollectionBeforeChangeHook {
  const clinicField = options?.clinicField ?? 'clinic'

  return async ({ data, req }) => {
    const draft = { ...(data || {}) } as Record<string, unknown>

    if (!isClinicStaff({ req })) {
      return draft
    }

    const assignedClinicId = await getUserAssignedClinicId(req.user, req.payload)
    if (assignedClinicId === null) {
      throw new Error(options?.noAssignmentMessage ?? DEFAULT_NO_ASSIGNMENT_MESSAGE)
    }

    const incomingClinicId = getClinicIdFromValue(draft[clinicField])
    if (incomingClinicId !== null && incomingClinicId !== assignedClinicId) {
      throw new Error(options?.clinicMismatchMessage ?? DEFAULT_CLINIC_MISMATCH_MESSAGE)
    }

    draft[clinicField] = assignedClinicId

    return draft
  }
}
