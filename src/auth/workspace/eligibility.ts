import type { Payload } from 'payload'
import type { WorkspaceRole } from './configuration'

export type WorkspaceEvidence = {
  status: 'active' | 'suspended'
  roles: WorkspaceRole[] | null
}

export function workspaceDecision(evidence: WorkspaceEvidence | null, logger: Pick<Payload['logger'], 'warn'>) {
  if (!evidence) return 'denied'
  const { status, roles } = evidence
  if (roles && roles.length > 1) logger.warn({ event: 'auth.workspace.role_overlap', roles })
  if (roles?.length === 0) return 'removed'
  if (status === 'suspended') return 'suspended'
  if (!roles) return 'denied'
  const specialists = roles.filter((role) => role !== 'admin')
  if (specialists.length > 1) return 'ambiguous'
  return { role: specialists[0] ?? 'admin' } as const
}
