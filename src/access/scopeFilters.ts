/**
 * Scope-based Access Control Filters
 *
 * Reusable access functions for clinic/patient-scoped resources.
 * These functions implement the permission matrix logic for resources
 * that require scope filtering based on user roles.
 */

import type { Access, Where } from 'payload'
import { isPlatformStaff } from './isPlatformStaff'
import { isClinicStaff } from './isClinicStaff'
import { currentClinicReviewScope } from './clinicReviewScope'
import { isPatient } from './isPatient'
import { getUserAssignedClinicId } from './utils/getClinicAssignment'
import {
  buildPublicReviewResponseParentConditions,
  buildPublicReviewWhere,
} from '@/collections/reviews/publicProjection'

/**
 * Platform Staff: Full access to all records
 * Clinic Staff: Only records from their assigned clinic
 */
export const platformOrOwnClinicResource: Access = async ({ req }) => {
  // Platform Staff: Full access
  if (isPlatformStaff({ req })) {
    return true
  }

  // Clinic Staff: Only their assigned clinic's resources
  if (isClinicStaff({ req })) {
    const clinicId = await getUserAssignedClinicId(req.user, req.payload)
    if (clinicId) {
      return {
        clinic: {
          equals: clinicId,
        },
      }
    }
  }

  // No access for others
  return false
}

/**
 * Platform Staff: Full access to all records
 * Patient: Only their own records
 */
export const platformOrOwnPatientResource: Access = async ({ req }) => {
  // Platform Staff: Full access
  if (isPlatformStaff({ req })) {
    return true
  }

  // Patient: Only their own records
  if (isPatient({ req })) {
    return {
      patient: {
        equals: req.user?.id,
      },
    }
  }

  // No access for others
  return false
}

/**
 * Platform Staff: Full access to all content (including drafts)
 * All other users: Only published content
 */
export const platformOnlyOrPublished: Access = ({ req: { user } }) => {
  // Platform Staff: Full access to all content including drafts
  if (user && user.collection === 'platformStaff') {
    return true
  }

  // All other users (Clinic Staff, Patients, Anonymous): Only published content
  return {
    _status: {
      equals: 'published',
    },
  }
}

/**
 * Platform Staff: All reviews for moderation
 * Clinic Staff: Approved reviews for their assigned clinic
 * Patients and anonymous users: Active public review projections
 */
export const platformOrApprovedReviewsByClinic: Access = async ({ req }) => {
  if (isPlatformStaff({ req })) {
    return true
  }

  if (isClinicStaff({ req })) {
    const scope = await currentClinicReviewScope(req)
    return scope ? { and: [{ status: { equals: 'approved' } }, scope] } : false
  }

  return buildPublicReviewWhere()
}

/**
 * Platform Staff: All response records
 * Clinic Staff: Response records for their assigned clinic, including moderation history
 * Patients and anonymous users: Only the currently approved, non-blocked response projection
 */
export const platformClinicOrPublicReviewResponse: Access = async ({ req }): Promise<boolean | Where> => {
  if (isPlatformStaff({ req })) {
    return true
  }

  if (isClinicStaff({ req })) {
    return currentClinicReviewScope(req, 'clinic')
  }

  return {
    and: [
      ...buildPublicReviewResponseParentConditions(),
      {
        'publishedResponse.body': {
          exists: true,
        },
      },
      {
        'publishedResponse.isBlocked': {
          not_equals: true,
        },
      },
    ],
  } satisfies Where
}

/**
 * Payload version documents wrap collection fields in `version`.
 */
export const platformOrOwnClinicReviewWorkflowVersions: Access = async ({ req }) => {
  if (isPlatformStaff({ req })) {
    return true
  }

  if (isClinicStaff({ req })) {
    return currentClinicReviewScope(req, 'version.clinic')
  }

  return false
}
