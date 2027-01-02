import { APIError, type CollectionBeforeChangeHook } from 'payload'
import { lockStaffGrants } from '@/auth/actions/protocol/storage'

type PlatformStaffRole = 'admin' | 'content-manager' | 'support'

const isPlatformStaffRole = (value: unknown): value is PlatformStaffRole =>
  value === 'admin' || value === 'content-manager' || value === 'support'

const isTrustedPlatformStaffOps = (context: unknown): boolean =>
  Boolean(
    context &&
    typeof context === 'object' &&
    (context as { trustedPlatformStaffOps?: unknown }).trustedPlatformStaffOps === true,
  )

const normalizedCapabilities = (value: unknown): string[] =>
  Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === 'string')
        .sort((left, right) => left.localeCompare(right))
    : []

export const guardPlatformStaffRoleChange: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const requestedRole = data.role
  const previousRole = originalDoc?.role
  const capabilitiesChanged =
    JSON.stringify(normalizedCapabilities(data.capabilities)) !==
    JSON.stringify(normalizedCapabilities(originalDoc?.capabilities))
  const roleChanged = isPlatformStaffRole(requestedRole) && requestedRole !== previousRole

  if (!roleChanged && !capabilitiesChanged) return data
  if (isTrustedPlatformStaffOps(req.context)) return data

  if (operation === 'create') {
    throw new APIError('Platform staff accounts must be provisioned through the operations workflow.', 403)
  }

  if (!req.user || req.user.collection !== 'platformStaff') {
    throw new APIError('Only a platform administrator can change staff roles or capabilities.', 403)
  }

  if (String(req.user.id) === String(originalDoc?.id)) {
    throw new APIError(
      'You cannot change your own role or capabilities. Ask another platform administrator to make the change.',
      403,
    )
  }

  const actor = await req.payload.findByID({
    collection: 'platformStaff',
    depth: 0,
    id: req.user.id,
    overrideAccess: true,
    req,
    select: { role: true },
  })

  if (actor.role !== 'admin') {
    throw new APIError('Only a platform administrator can change staff roles or capabilities.', 403)
  }

  return data
}

export const recordPlatformStaffGrants: CollectionBeforeChangeHook = async ({ data, operation, originalDoc, req }) => {
  if (operation !== 'update') return data
  await lockStaffGrants(req, originalDoc.id, async () => {
    const current = await req.payload.findByID({
      collection: 'platformStaff',
      id: originalDoc.id,
      depth: 0,
      overrideAccess: true,
      req,
      select: { role: true, capabilities: true },
    })
    const previous = normalizedCapabilities(originalDoc.capabilities)
    if (
      current.role !== originalDoc.role ||
      JSON.stringify(normalizedCapabilities(current.capabilities)) !== JSON.stringify(previous)
    )
      throw new APIError('Staff access changed. Reload the staff record and try again.', 409)
    return normalizedCapabilities(data.capabilities).filter((value) => !previous.includes(value))
  })
  return data
}
