import type { PayloadRequest } from 'payload'
import type { PatientClinicInquiry } from '@/payload-types'
import { inquiryPackageTombstoneKey, isInquiryHardDeleteOperation } from '@/features/inquiryAggregate/tombstones'
import { readInquiryIdentitySuspension } from '@/features/inquiryModeration/service'
import { inquiryRetentionStateFromEvidence } from './service'

const mayShowInquiryNotificationName = (
  inquiry: Pick<PatientClinicInquiry, 'id' | 'retentionState'>,
  operations: ReadonlyMap<string, string>,
): boolean => {
  const deletion = operations.get(inquiryPackageTombstoneKey(inquiry.id, 'hard-deleted'))
  const barrier = isInquiryHardDeleteOperation(deletion)
  const anonymized = operations.has(inquiryPackageTombstoneKey(inquiry.id, 'anonymized'))
  return inquiryRetentionStateFromEvidence(inquiry, barrier, anonymized) === 'available'
}

type InquirySource = Pick<PatientClinicInquiry, 'id' | 'clinic' | 'fullName' | 'retentionState'>

export async function readClinicInquiryNotificationProjections(
  req: PayloadRequest,
  inquiryIds: string[],
  staffId: number,
  includeDisplay: boolean,
) {
  const ids = [...new Set(inquiryIds)]
  const { docs } = await req.payload.find({
    collection: 'patientClinicInquiries',
    depth: 0,
    limit: ids.length,
    pagination: false,
    overrideAccess: true,
    req,
    select: {
      clinic: true,
      ...(includeDisplay ? ({ fullName: true, retentionState: true } as const) : {}),
    },
    where: { id: { in: ids } },
  })
  const inquiries = new Map<string, InquirySource>(docs.map((inquiry) => [String(inquiry.id), inquiry]))
  let operations: ReadonlyMap<string, string> | undefined
  if (
    includeDisplay &&
    docs.length &&
    !(await readInquiryIdentitySuspension(req, { id: staffId, kind: 'clinic' }, Date.now()))
  ) {
    const keys = docs.flatMap(({ id }) => [
      inquiryPackageTombstoneKey(id, 'anonymized'),
      inquiryPackageTombstoneKey(id, 'hard-deleted'),
    ])
    const proofs = await req.payload.find({
      collection: 'inquiryDeletionProofs',
      depth: 0,
      limit: keys.length,
      pagination: false,
      overrideAccess: true,
      req,
      select: { tombstoneKey: true, operation: true },
      where: { tombstoneKey: { in: keys } },
    })
    operations = new Map(proofs.docs.map(({ tombstoneKey, operation }) => [tombstoneKey, operation]))
  }
  return (inquiryId: string, clinicId: string) => {
    const inquiry = inquiries.get(inquiryId)
    if (!inquiry) return { visible: true } as const
    const sourceClinic = typeof inquiry.clinic === 'object' ? inquiry.clinic?.id : inquiry.clinic
    if (String(sourceClinic) !== clinicId) return { visible: false } as const
    const displayName =
      operations && mayShowInquiryNotificationName(inquiry, operations) ? inquiry.fullName?.trim() : undefined
    return { visible: true, ...(displayName ? { displayName } : {}) } as const
  }
}
