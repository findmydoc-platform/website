import type { Access, FieldAccess, PayloadRequest } from 'payload'

const clinicTrustManagerRoles = ['admin', 'support'] as const

const isPlatformUser = (user: PayloadRequest['user']): boolean => {
  return Boolean(user && user.collection === 'platformStaff')
}

const isClinicUser = (user: PayloadRequest['user']): boolean => {
  return Boolean(user && user.collection === 'clinicStaff')
}

const hasClinicTrustManagerRole = async (req: PayloadRequest): Promise<boolean> => {
  if (!isPlatformUser(req.user)) return false
  if (!req.payload || typeof req.payload.find !== 'function') return false

  try {
    const result = await req.payload.find({
      collection: 'platformStaff',
      depth: 0,
      limit: 1,
      pagination: false,
      req,
      where: {
        and: [
          { id: { equals: req.user?.id } },
          {
            role: {
              in: [...clinicTrustManagerRoles],
            },
          },
        ],
      },
    })

    return result.docs.length > 0
  } catch {
    req.payload.logger.warn(
      { event: 'access.clinic_trust.lookup_failed', reason: 'role_lookup_failed', errorType: 'dependency_failure' },
      'Unable to resolve platform staff role for clinic trust access',
    )
    return false
  }
}

export const platformOnlyFieldAccess: FieldAccess = ({ req }) => {
  return isPlatformUser(req.user)
}

export const platformSelfFieldAccess: FieldAccess = ({ doc, id, req }) => {
  const targetId = id ?? doc?.id
  return Boolean(isPlatformUser(req.user) && targetId != null && String(targetId) === String(req.user?.id))
}

export const clinicOnlyFieldAccess: FieldAccess = ({ req }) => {
  return isClinicUser(req.user)
}

export const staffProfileFieldReadAccess: FieldAccess = ({ req }) => {
  return Boolean(req.user && (req.user.collection === 'platformStaff' || req.user.collection === 'clinicStaff'))
}

export const computedOnlyFieldAccess: FieldAccess = () => false

export const platformClinicTrustAccess: Access = async ({ req }) => {
  return hasClinicTrustManagerRole(req)
}

export const platformClinicTrustFieldAccess: FieldAccess = async ({ req }) => {
  return hasClinicTrustManagerRole(req)
}
