import type { WorkspaceRole } from './configuration'

export type WorkspaceEvidence = {
  status: 'active' | 'suspended'
  roles: WorkspaceRole[] | null
}

export function workspaceDecision(evidence: WorkspaceEvidence | null, expectedRole: WorkspaceRole | null) {
  if (!evidence) return 'denied'
  const { status, roles } = evidence
  if (roles?.length === 0) return 'removed'
  if (status === 'suspended') return 'suspended'
  if (roles?.length !== 1 || (expectedRole !== null && roles[0] !== expectedRole)) return 'denied'
  return { role: roles[0]! }
}
