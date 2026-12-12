import type { PayloadRequest } from 'payload'
import { appendCopyRecordOnce } from '@/features/uiCopy/author/drafts'

const deliveryLock = 'ui-copy-delivery:lock'

export async function withUiCopyDeliveryGuard<T>(req: PayloadRequest, run: () => Promise<T>): Promise<T | null> {
  if (req.transactionID != null) return null
  const lock = await appendCopyRecordOnce(req, deliveryLock, { acquiredAt: Date.now() })
  if (!lock) return null
  // The key is unique in Payload. Never steal this lock while a storage request may still be running.
  try {
    return await run()
  } finally {
    await req.payload.delete({ collection: 'payload-kv', req, overrideAccess: true, depth: 0, id: lock.id })
  }
}
