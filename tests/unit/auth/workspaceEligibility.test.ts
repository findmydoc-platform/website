import { describe, expect, it } from 'vitest'

import { workspaceDecision } from '@/auth/workspace/eligibility'

describe('Workspace eligibility decision', () => {
  it('treats confirmed absence from every group as removal even for a suspended account', () => {
    expect(workspaceDecision({ status: 'active', roles: [] }, 'admin')).toBe('removed')
    expect(workspaceDecision({ status: 'suspended', roles: [] }, 'admin')).toBe('removed')
  })

  it('keeps suspension distinct from group loss when membership is unknown or present', () => {
    expect(workspaceDecision({ status: 'suspended', roles: null }, 'admin')).toBe('suspended')
    expect(workspaceDecision({ status: 'suspended', roles: ['admin'] }, 'admin')).toBe('suspended')
  })

  it('accepts a single direct role for an active account when the current staff role matches or is unassigned', () => {
    expect(workspaceDecision({ status: 'active', roles: ['support'] }, 'support')).toEqual({ role: 'support' })
    expect(workspaceDecision({ status: 'active', roles: ['admin'] }, null)).toEqual({ role: 'admin' })
  })

  it('denies access without revocation on overlap, role drift or incomplete evidence', () => {
    expect(workspaceDecision({ status: 'active', roles: ['admin', 'support'] }, null)).toBe('denied')
    expect(workspaceDecision({ status: 'active', roles: ['admin', 'support'] }, 'admin')).toBe('denied')
    expect(workspaceDecision({ status: 'active', roles: ['support'] }, 'admin')).toBe('denied')
    expect(workspaceDecision({ status: 'active', roles: null }, 'admin')).toBe('denied')
    expect(workspaceDecision(null, 'admin')).toBe('denied')
  })
})
