import type { Payload, PayloadRequest, Where } from 'payload'
import type { PlatformStaff } from '@/payload-types'
import { normalizeEmail } from './emailNormalization'

const principals = ['platformStaff', 'clinicStaff', 'patients'] as const
type Writer = { collection: string; id?: number }
type Existing = Pick<PlatformStaff, 'id' | 'role' | 'capabilities'> & { kind: 'existing' }

export async function resolvePrincipalBinding(
  payload: Payload,
  subject: string | null,
  email: string,
  req?: PayloadRequest,
  writer?: Writer,
) {
  let existing: Existing | undefined
  for (const collection of principals) {
    const compareEmail = email && (!writer || writer.collection === 'platformStaff' || collection === 'platformStaff')
    const filters: Where[] = []
    if (subject) filters.push({ supabaseUserId: { equals: subject } })
    if (compareEmail) filters.push({ email: { like: email.replace(/[%_\\]/g, '\\$&') } })
    if (!filters.length) continue
    const match: Where = filters.length > 1 ? { or: filters } : filters[0]!
    const where: Where =
      writer?.collection === collection && writer.id != null
        ? { and: [match, { id: { not_equals: writer.id } }] }
        : match
    const select = { supabaseUserId: true, email: true } as const
    const result = await payload.find({
      collection,
      req,
      depth: 0,
      overrideAccess: true,
      pagination: false,
      limit: compareEmail ? 0 : 1,
      where,
      select: collection === 'platformStaff' ? { ...select, role: true, capabilities: true } : select,
    })
    for (const doc of result.docs) {
      const sameSubject = Boolean(subject) && doc.supabaseUserId === subject
      const sameEmail = compareEmail && normalizeEmail(doc.email) === email
      if (compareEmail && !sameSubject && !sameEmail) continue
      if (writer || existing || !sameSubject || !sameEmail || collection !== 'platformStaff' || !('role' in doc))
        return null
      existing = { kind: 'existing', id: doc.id, role: doc.role, capabilities: doc.capabilities }
    }
  }
  return existing ?? ({ kind: 'new' } as const)
}
