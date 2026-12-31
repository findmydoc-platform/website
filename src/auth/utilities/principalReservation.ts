import { createHmac } from 'node:crypto'
import type { PayloadRequest } from 'payload'
import { currentBindingLocks, withBindingLocks } from '@/auth/actions/protocol/storage'

function bindingDigests(req: PayloadRequest, subject: string | null, email: string) {
  const secret = req.payload.secret
  if (!secret) throw new Error('Missing principal transaction.')
  const digest = (value: string | null) => (value ? createHmac('sha256', secret).update(value).digest('hex') : null)
  return { subject: digest(subject), email: digest(email) }
}

export async function serializePrincipalBinding(req: PayloadRequest, subject: string | null, email: string) {
  const digests = bindingDigests(req, subject, email)
  const held = currentBindingLocks(req)
  if (held) {
    if (held.digests.subject !== digests.subject || held.digests.email !== digests.email)
      throw new Error('Principal identity changed.')
    return held.check(req)
  }
  await withBindingLocks(req, digests)
}

export async function withPrincipalBinding<T>(
  req: PayloadRequest,
  subject: string | null,
  email: string,
  work: (check: () => Promise<void>) => Promise<T>,
) {
  return withBindingLocks(req, bindingDigests(req, subject, email), work)
}
