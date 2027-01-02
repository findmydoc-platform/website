import type { PayloadRequest } from 'payload'
import { readClinicPrincipalAccess } from '@/auth/utilities/clinicPrincipalAccess'
import { readClinicInquiryNotificationProjections } from '@/features/inquiryCommunication/notificationProjection'
import { readPersonalInquiryAppeals } from '@/features/inquiryModeration/notificationProjection'
import {
  clinicStaffAuthorizationKey,
  guardClinicAuthorizationKeys,
  notificationClinicAuthorizationKey,
} from './authorizationBarrier'
import type { NotificationMember } from './contracts'
import { readClinicReviewNotificationProjections } from './reviewProjection'

type Source = { member: NotificationMember; clinicId: string }
type Projection = { visible: false } | { visible: true; displayName?: string; rating?: number }

const sourceKey = ({ member, clinicId }: Source) =>
  JSON.stringify([
    clinicId,
    member.sourceRecord.kind,
    member.sourceRecord.id,
    ...(member.eventType === 'inquiry_appeal_decided' ? [member.sourceOccurrence.id, member.outcome] : []),
  ])

async function currentAccess(req: PayloadRequest, sources: Source[]) {
  if (req.user?.collection !== 'clinicStaff') return null
  if (await req.transactionID) {
    const targets = sources
      .filter(({ member }) => member.sourceRecord.kind === 'inquiry')
      .map(({ clinicId }) => clinicId)
    if (targets.length)
      await guardClinicAuthorizationKeys(req, [
        clinicStaffAuthorizationKey(req.user.id),
        ...targets.map(notificationClinicAuthorizationKey),
      ])
  }
  return readClinicPrincipalAccess(req.payload, req.user.id, req)
}

export function createNotificationSourceProjector(req: PayloadRequest, includeDisplay = true) {
  const projections = new Map<string, Projection>()
  const preload = async (sources: readonly Source[]) => {
    const pending = new Map<string, Source>()
    for (const source of sources) {
      const key = sourceKey(source)
      if (!projections.has(key)) pending.set(key, source)
    }
    if (!pending.size) return
    const distinct = [...pending.values()]
    const access = await currentAccess(req, distinct)
    const clinics = new Set(access?.clinics.map(({ id }) => String(id)))
    const eligible: Source[] = []
    for (const [key, source] of pending) {
      if (clinics.has(source.clinicId)) eligible.push(source)
      else projections.set(key, { visible: false })
    }
    if (!access) return
    for (let offset = 0; offset < eligible.length; offset += 100) {
      const batch = eligible.slice(offset, offset + 100)
      const reviews = batch.filter(({ member }) => member.sourceRecord.kind === 'review')
      const inquiries = batch.filter(({ member }) => member.sourceRecord.kind === 'inquiry')
      if (reviews.length) {
        const review = await readClinicReviewNotificationProjections(
          req,
          reviews.map(({ member }) => member.sourceRecord.id),
          includeDisplay,
        )
        for (const source of reviews) {
          projections.set(sourceKey(source), review(source.member.sourceRecord.id, source.clinicId))
        }
      }
      if (inquiries.length) {
        const inquiry = await readClinicInquiryNotificationProjections(
          req,
          inquiries.map(({ member }) => member.sourceRecord.id),
          access.staff.id,
          includeDisplay,
        )
        const appeals = await readPersonalInquiryAppeals(req, inquiries, access.staff.id)
        for (const source of inquiries) {
          const { member, clinicId } = source
          const personal = member.eventType !== 'inquiry_appeal_decided' || appeals.has(member.notificationId)
          projections.set(sourceKey(source), personal ? inquiry(member.sourceRecord.id, clinicId) : { visible: false })
        }
      }
    }
  }
  const project = async (member: NotificationMember, clinicId: string) => {
    const key = sourceKey({ member, clinicId })
    if (!projections.has(key)) await preload([{ member, clinicId }])
    return projections.get(key)!
  }
  return Object.assign(project, { preload })
}
