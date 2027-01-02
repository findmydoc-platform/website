import { Patients } from '@/collections/Patients'
import { describe, expect, it } from 'vitest'
import { mockUsers } from '../helpers/mockUsers'
import { createAccessArgs } from '../helpers/testHelpers'
import { makePermissionSuite } from './generatePermissionSuite'

makePermissionSuite('patients', Patients)

describe.each(['email', 'supabaseUserId'])('patient identity field %s', (name) => {
  it.each([
    { actor: 'patient editing their own profile', user: mockUsers.patient(), allowed: false },
    { actor: 'platform staff', user: mockUsers.platform(), allowed: true },
    { actor: 'clinic staff', user: mockUsers.clinic(), allowed: false },
    { actor: 'anonymous visitor', user: mockUsers.anonymous(), allowed: false },
  ])('allows updates by $actor only when authorized', async ({ user, allowed }) => {
    const field = Patients.fields.find((candidate) => 'name' in candidate && candidate.name === name)
    if (!field || !('access' in field) || !field.access?.update) throw new Error('Missing identity field access')
    const args = { ...createAccessArgs(user), id: mockUsers.patient().id }
    expect(await field.access.update(args)).toBe(allowed)
  })
})
