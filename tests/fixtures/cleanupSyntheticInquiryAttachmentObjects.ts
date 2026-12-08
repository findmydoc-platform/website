import type { Payload, Where } from 'payload'
import { createS3InquiryAttachmentStorage } from '@/features/inquiryCommunication/storage'

export async function cleanupSyntheticInquiryAttachmentObjects(
  payload: Payload,
  { limit, where }: { limit: number; where: Where },
): Promise<void> {
  const { docs } = await payload.find({
    collection: 'inquiryAttachments',
    depth: 0,
    limit,
    overrideAccess: true,
    where,
  })
  const objectKeys = docs.flatMap(({ draftObjectKey, readyObjectKey }) =>
    [draftObjectKey, readyObjectKey].filter((key): key is string => Boolean(key)),
  )
  await createS3InquiryAttachmentStorage().deleteObjects(objectKeys)
}
