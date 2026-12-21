import { APIError, type PayloadRequest } from 'payload'
import { requireNotificationTransaction } from '@/collections/clinicNotifications/common'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { readClinicTargetAccess } from '@/auth/utilities/clinicPrincipalAccess'
import { clinicAssignmentRelationId as relationId } from '@/auth/utilities/clinicStaffAssignment'
import {
  guardClinicAuthorizationKeys,
  guardNotificationAuthorizationSession,
  notificationClinicAuthorizationKey,
  clinicGroupAuthorizationKey,
  clinicStaffAuthorizationKey,
} from '@/features/clinicNotifications/authorizationBarrier'

const denied = () => new APIError('Clinic treatment access is unavailable for this operation.', 403)

export async function assertClinicTreatmentTarget(req: PayloadRequest, clinicId: number | string): Promise<void> {
  const target = relationId(clinicId)
  if (!target) throw denied()
  if (req.routeParams && Object.hasOwn(req.routeParams, 'clinicId') && relationId(req.routeParams.clinicId) !== target)
    throw denied()
  if (req.user?.collection === 'clinicStaff') {
    if (!(await readClinicTargetAccess(req.payload, req.user.id, target, req))) throw denied()
  } else if (req.user && !isPlatformStaff({ req })) throw denied()
}

export async function protectClinicTreatments(req: PayloadRequest, clinicIds: readonly number[]): Promise<void> {
  requireNotificationTransaction(req, await req.transactionID)
  if (!clinicIds.length) throw denied()
  const ids = [...new Set(clinicIds)]
  const keys = ids.map(notificationClinicAuthorizationKey)
  if (req.user?.collection === 'clinicStaff') keys.push(clinicStaffAuthorizationKey(req.user.id))
  for (const id of ids) {
    const clinic = await req.payload.findByID({ collection: 'clinics', id, depth: 0, overrideAccess: true, req })
    const group = relationId(clinic.group)
    if (group) keys.push(clinicGroupAuthorizationKey(group))
  }
  await guardClinicAuthorizationKeys(req, keys)
  for (const id of ids) await assertClinicTreatmentTarget(req, id)
  await guardNotificationAuthorizationSession({ req })
  requireNotificationTransaction(req, await req.transactionID)
}
