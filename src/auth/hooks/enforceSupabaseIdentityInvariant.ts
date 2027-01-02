import type { CollectionBeforeChangeHook } from 'payload'
import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { isFindmydocPlatformEmail } from '@/auth/utilities/platformStaffEmailPolicy'
import { resolvePrincipalBinding } from '@/auth/utilities/principalBinding'
import { serializePrincipalBinding } from '@/auth/utilities/principalReservation'

const normalizeSupabaseUserId = (value: unknown): string | null => {
  if (typeof value !== 'string') return null
  const normalized = value.trim()
  return normalized.length > 0 ? normalized : null
}

export const enforceSupabaseIdentityInvariant: CollectionBeforeChangeHook = async ({
  collection,
  data,
  operation,
  originalDoc,
  req,
}) => {
  const hasSubject = Object.hasOwn(data, 'supabaseUserId')
  const subject = normalizeSupabaseUserId(hasSubject ? data.supabaseUserId : originalDoc?.supabaseUserId)
  if (hasSubject) data.supabaseUserId = subject
  const email = normalizeEmail(Object.hasOwn(data, 'email') ? data.email : originalDoc?.email)
  const changing =
    operation === 'create' ||
    subject !== normalizeSupabaseUserId(originalDoc?.supabaseUserId) ||
    email !== normalizeEmail(originalDoc?.email)
  const address = changing && isFindmydocPlatformEmail(email) ? email : ''
  if (!subject && !address) return data
  if (changing) await serializePrincipalBinding(req, subject, address)

  const binding = await resolvePrincipalBinding(req.payload, subject, address, req, {
    collection: collection.slug,
    id: operation === 'update' ? originalDoc?.id : undefined,
  })
  if (!binding) throw new Error('Supabase identity is already assigned to another authentication principal')
  return data
}
