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

  it.each([
    { name: 'the current support role', roles: ['support'], current: 'support', expected: { role: 'support' } },
    { name: 'a first admin assignment', roles: ['admin'], current: null, expected: { role: 'admin' } },
    { name: 'overlapping groups on first sign-in', roles: ['admin', 'support'], current: null, expected: 'denied' },
    { name: 'overlapping groups on recheck', roles: ['admin', 'support'], current: 'admin', expected: 'denied' },
    { name: 'a role mismatch', roles: ['support'], current: 'admin', expected: 'denied' },
  ] as const)('checks direct membership for $name', ({ roles, current, expected }) => {
    expect(workspaceDecision({ status: 'active', roles: [...roles] }, current)).toEqual(expected)
  })

  it('denies access without revocation on incomplete evidence', () => {
    expect(workspaceDecision({ status: 'active', roles: null }, 'admin')).toBe('denied')
    expect(workspaceDecision(null, 'admin')).toBe('denied')
  })
})
