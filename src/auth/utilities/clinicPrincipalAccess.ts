import type { Clinic, ClinicStaff } from '@/payload-types'
import type { Payload, PayloadRequest, Where } from 'payload'
import { isClinicParticipationApproved } from './clinicParticipation'
import {
  readClinicStaffAssignment,
  clinicAssignmentRelationId,
  isClinicPersonalIdentityReady,
  type ClinicStaffAssignment,
} from './clinicStaffAssignment'
import { readClinicAccessState, type ClinicAccessState } from './clinicAccessState'

export type ClinicPrincipalAccess = { staff: ClinicStaff; clinics: Clinic[] }

type ClinicTarget = Pick<Clinic, 'id' | 'group' | 'deletedAt' | 'participationStatus' | 'status'>

function clinicAccessScope() {
  const clinics = new Set<number>()
  const groups = new Set<number | null>()
  return {
    include(assignment: ClinicStaffAssignment) {
      if (assignment.scope === 'local') clinics.add(assignment.clinicId)
      if (assignment.scope === 'group') groups.add(assignment.groupId)
    },
    allows(clinic: ClinicTarget) {
      return (
        isClinicParticipationApproved(clinic) &&
        (clinics.has(clinic.id) || groups.has(clinicAssignmentRelationId(clinic.group)))
      )
    },
  }
}

export async function readStaffedClinicIds(
  req: PayloadRequest,
  targets: readonly ClinicTarget[],
): Promise<Set<number>> {
  const approved = targets.filter(isClinicParticipationApproved)
  if (!approved.length) return new Set()
  const clinicIds = approved.map((clinic) => clinic.id)
  const groupIds = [...new Set(approved.flatMap((clinic) => clinicAssignmentRelationId(clinic.group) ?? []))]
  const authorityReq = { ...req, user: null, headers: new Headers() }
  const scopes: Where[] = [{ and: [{ assignmentScope: { equals: 'local' } }, { clinic: { in: clinicIds } }] }]
  if (groupIds.length) {
    const groups = await req.payload.find({
      collection: 'clinicGroups',
      depth: 0,
      limit: groupIds.length,
      overrideAccess: true,
      pagination: false,
      req: authorityReq,
      select: { name: true },
      where: { id: { in: groupIds } },
    })
    if (groups.docs.length)
      scopes.push({
        and: [{ assignmentScope: { equals: 'group' } }, { group: { in: groups.docs.map(({ id }) => id) } }],
      })
  }
  const access = clinicAccessScope()
  for (let page = 1; ; page++) {
    const staff = await req.payload.find({
      collection: 'clinicStaff',
      depth: 0,
      limit: 100,
      overrideAccess: true,
      page,
      req: authorityReq,
      select: {
        activationReadiness: true,
        assignmentScope: true,
        authSync: { status: true },
        clinic: true,
        createdAt: true,
        group: true,
        status: true,
        supabaseUserId: true,
        updatedAt: true,
      },
      sort: 'id',
      where: { and: [{ or: scopes }, { status: { equals: 'approved' } }, { 'authSync.status': { equals: 'synced' } }] },
    })
    for (const row of staff.docs) {
      const principal = { ...row, collection: 'clinicStaff' as const }
      if (!isClinicPersonalIdentityReady(principal)) continue
      const assignment = readClinicStaffAssignment(principal)
      if (assignment) access.include(assignment)
    }
    if (!staff.hasNextPage) break
  }
  const candidates = approved.filter(access.allows).map(({ id }) => id)
  if (!candidates.length) return new Set()
  const current = await req.payload.find({
    collection: 'clinics',
    depth: 0,
    limit: candidates.length,
    overrideAccess: true,
    pagination: false,
    req: authorityReq,
    select: { deletedAt: true, group: true, participationStatus: true, status: true },
    where: { id: { in: candidates } },
  })
  return new Set(current.docs.filter(access.allows).map(({ id }) => id))
}

export async function readClinicPrincipalAccess(
  payload: Payload,
  principalId: number | string,
  req?: PayloadRequest,
): Promise<ClinicPrincipalAccess | null> {
  const staff = (
    await payload.find({
      collection: 'clinicStaff',
      depth: 0,
      limit: 1,
      pagination: false,
      overrideAccess: true,
      req,
      where: { id: { equals: principalId } },
    })
  ).docs[0]
  if (!staff) return null
  if (
    req?.user?.collection === 'clinicStaff' &&
    (String(req.user.id) !== String(staff.id) ||
      (req.user.supabaseUserId && req.user.supabaseUserId !== staff.supabaseUserId))
  )
    return null
  if (!isClinicPersonalIdentityReady(staff)) {
    const legacy = await readClinicAccessState(payload, principalId, req)
    return legacy ? { staff: legacy.staff, clinics: [legacy.clinic] } : null
  }
  const assignment = readClinicStaffAssignment(staff)
  if (!assignment || assignment.scope === 'unassigned') return { staff, clinics: [] }
  if (assignment.scope === 'group') {
    const group = await payload.findByID({
      collection: 'clinicGroups',
      id: assignment.groupId,
      depth: 0,
      overrideAccess: true,
      disableErrors: true,
      req,
    })
    if (!group) return { staff, clinics: [] }
  }
  const scope: Where =
    assignment.scope === 'local' ? { id: { equals: assignment.clinicId } } : { group: { equals: assignment.groupId } }
  const access = clinicAccessScope()
  access.include(assignment)
  const clinics: Clinic[] = []
  for (let page = 1; ; page++) {
    const result = await payload.find({
      collection: 'clinics',
      depth: 0,
      limit: 100,
      page,
      sort: ['name', 'id'],
      overrideAccess: true,
      req,
      where: {
        and: [
          scope,
          {
            or: [
              { participationStatus: { equals: 'approved' } },
              { and: [{ participationStatus: { exists: false } }, { status: { equals: 'approved' } }] },
            ],
          },
          { status: { not_equals: 'rejected' } },
          { deletedAt: { exists: false } },
        ],
      },
    })
    clinics.push(...result.docs.filter(access.allows))
    if (!result.hasNextPage) break
  }
  return { staff, clinics }
}

export async function readClinicTargetAccess(
  payload: Payload,
  principalId: number | string,
  targetClinicId: number | string,
  req?: PayloadRequest,
): Promise<ClinicAccessState | null> {
  const targetId = clinicAssignmentRelationId(targetClinicId)
  if (!targetId) return null
  const access = await readClinicPrincipalAccess(payload, principalId, req)
  const clinic = access?.clinics.find(({ id }) => id === targetId)
  return clinic && access ? { staff: access.staff, clinic } : null
}
