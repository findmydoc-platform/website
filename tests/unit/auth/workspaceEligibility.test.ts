import { describe, expect, it, vi } from 'vitest'

import { workspaceDecision } from '@/auth/workspace/eligibility'

describe('Workspace eligibility decision', () => {
  it.each([
    { roles: [], expected: 'removed' },
    { roles: ['admin'], expected: { role: 'admin' } },
    { roles: ['support'], expected: { role: 'support' } },
    { roles: ['content-manager'], expected: { role: 'content-manager' } },
    { roles: ['admin', 'support'], expected: { role: 'support' } },
    { roles: ['admin', 'content-manager'], expected: { role: 'content-manager' } },
    { roles: ['support', 'content-manager'], expected: 'ambiguous' },
    { roles: ['admin', 'support', 'content-manager'], expected: 'ambiguous' },
  ] as const)('checks the permissions shared by $roles and warns only about overlap', ({ roles, expected }) => {
    const logger = { warn: vi.fn() }
    const evidence = { status: 'active' as const, roles: [...roles], email: 'private@example.invalid' }
    expect(workspaceDecision(evidence, logger)).toEqual(expected)
    if (roles.length > 1)
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith({ event: 'auth.workspace.role_overlap', roles })
    else expect(logger.warn).not.toHaveBeenCalled()
  })

  it('distinguishes confirmed group loss from suspension even when the account is inactive', () => {
    const logger = { warn: vi.fn() }
    expect(workspaceDecision({ status: 'suspended', roles: [] }, logger)).toBe('removed')
    expect(workspaceDecision({ status: 'suspended', roles: null }, logger)).toBe('suspended')
    expect(workspaceDecision({ status: 'suspended', roles: ['admin'] }, logger)).toBe('suspended')
    expect(workspaceDecision({ status: 'suspended', roles: ['admin', 'support'] }, logger)).toBe('suspended')
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith({
      event: 'auth.workspace.role_overlap',
      roles: ['admin', 'support'],
    })
  })

  it('denies access without revocation on incomplete evidence', () => {
    const logger = { warn: vi.fn() }
    expect(workspaceDecision({ status: 'active', roles: null }, logger)).toBe('denied')
    expect(workspaceDecision(null, logger)).toBe('denied')
    expect(logger.warn).not.toHaveBeenCalled()
  })
})
