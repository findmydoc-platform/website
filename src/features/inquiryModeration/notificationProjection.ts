import type { PayloadRequest } from 'payload'
import type { NotificationMember } from '@/features/clinicNotifications/contracts'

const idOf = (value: number | { id: number } | null) => (typeof value === 'number' ? value : value?.id)

export async function readPersonalInquiryAppeals(
  req: PayloadRequest,
  sources: readonly { member: NotificationMember; clinicId: string }[],
  staffId: number,
) {
  const personal = new Set<string>()
  const appeals = sources.filter(({ member }) => member.eventType === 'inquiry_appeal_decided')
  if (!appeals.length) return personal
  const options = { depth: 0, overrideAccess: true, pagination: false, req }
  const decisions = await req.payload.find({
    ...options,
    collection: 'inquiryModerationEvents',
    limit: appeals.length,
    where: {
      and: [
        { id: { in: appeals.map(({ member }) => member.sourceOccurrence.id) } },
        { eventType: { equals: 'appeal-decided' } },
      ],
    },
    select: { moderationCase: true, inquiry: true, clinic: true, sequence: true },
  })
  const caseIds = [...new Set(decisions.docs.map(({ moderationCase }) => idOf(moderationCase)))].filter(
    (id) => id !== undefined,
  )
  if (!caseIds.length) return personal
  const cases = await req.payload.find({
    ...options,
    collection: 'inquiryModerationCases',
    limit: caseIds.length,
    where: {
      and: [
        { id: { in: caseIds } },
        { affectedActorKind: { equals: 'clinic' } },
        { affectedClinicStaff: { equals: staffId } },
        { appealActorKind: { equals: 'clinic' } },
        { appealClinicStaff: { equals: staffId } },
      ],
    },
    select: { inquiry: true, clinic: true, appealOutcome: true },
  })
  if (!cases.docs.length) return personal
  const submissions = await req.payload.find({
    ...options,
    collection: 'inquiryModerationEvents',
    limit: cases.docs.length,
    where: {
      and: [
        { moderationCase: { in: cases.docs.map(({ id }) => id) } },
        { eventType: { equals: 'appeal-submitted' } },
        { actorKind: { equals: 'clinic' } },
        { actorId: { equals: String(staffId) } },
      ],
    },
    select: { moderationCase: true, sequence: true },
  })
  const decisionsById = new Map(decisions.docs.map((event) => [String(event.id), event]))
  const casesById = new Map(cases.docs.map((record) => [record.id, record]))
  const submissionsByCase = new Map(submissions.docs.map((event) => [idOf(event.moderationCase), event]))
  for (const { member, clinicId } of appeals) {
    if (member.eventType !== 'inquiry_appeal_decided') continue
    const decision = decisionsById.get(member.sourceOccurrence.id)
    if (
      !decision ||
      String(idOf(decision.clinic)) !== clinicId ||
      String(idOf(decision.inquiry)) !== member.sourceRecord.id
    )
      continue
    const caseId = idOf(decision.moderationCase)
    if (caseId === undefined) continue
    const record = casesById.get(caseId)
    const submission = submissionsByCase.get(caseId)
    if (!record || !submission || submission.sequence >= decision.sequence) continue
    if (idOf(record.clinic) !== idOf(decision.clinic) || idOf(record.inquiry) !== idOf(decision.inquiry)) continue
    if (record.appealOutcome === (member.outcome === 'confirmed' ? 'upheld' : 'overturned')) {
      personal.add(member.notificationId)
    }
  }
  return personal
}
