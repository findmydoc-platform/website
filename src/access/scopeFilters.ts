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

export const platformOrOwnClinicResource: Access = async ({ req }) => {
  if (isPlatformStaff({ req })) {
    return true
  }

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

  return false
}

export const platformOrOwnPatientResource: Access = async ({ req }) => {
  if (isPlatformStaff({ req })) {
    return true
  }

  if (isPatient({ req })) {
    return {
      patient: {
        equals: req.user?.id,
      },
    }
  }

  return false
}

export const platformOnlyOrPublished: Access = ({ req: { user } }) => {
  if (user && user.collection === 'platformStaff') {
    return true
  }

  return {
    _status: {
      equals: 'published',
    },
  }
}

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

export const platformOrOwnClinicReviewWorkflowVersions: Access = async ({ req }) => {
  if (isPlatformStaff({ req })) {
    return true
  }

  if (isClinicStaff({ req })) {
    return currentClinicReviewScope(req, 'version.clinic')
  }

  return false
}
