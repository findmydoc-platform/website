import { beforeEach, describe, expect, it, vi } from 'vitest'
import { findUserBySupabaseId, isClinicUserApproved } from '@/auth/utilities/userLookup'
import { AUTH_FLOW_ERROR_CODES } from '@/auth/errors/authFlowError'
import { getUserConfig } from '@/auth/config/authConfig'
import { createMockPayload } from '../../helpers/testHelpers'
import type { Payload } from 'payload'

const accessStateMocks = vi.hoisted(() => ({
  readClinicPrincipalAccess: vi.fn(),
}))

vi.mock('@/auth/utilities/clinicPrincipalAccess', () => accessStateMocks)

const mockPayload = createMockPayload()

beforeEach(() => {
  vi.clearAllMocks()
  accessStateMocks.readClinicPrincipalAccess.mockResolvedValue(null)
})

describe('userLookup utilities', () => {
  it('only accepts the current staff principal named in the workspace approval', async () => {
    const user = { id: 12, supabaseUserId: 'subject', email: 'staff@findmydoc.eu', role: 'support' }
    const input = {
      supabaseUserId: user.supabaseUserId,
      userType: 'platform' as const,
      userEmail: user.email,
      workspace: { staffId: user.id, role: 'support' as const, sessionId: 'session', expiresAt: Date.now() + 1000 },
    }
    const payload = mockPayload as unknown as Payload
    mockPayload.find.mockResolvedValueOnce({ docs: [user], totalDocs: 1 }).mockResolvedValue({ docs: [] })
    expect(await findUserBySupabaseId(payload, input)).toEqual(user)
    for (const changed of [
      { role: 'admin' },
      { id: 13 },
      { supabaseUserId: 'other' },
      { email: 'other@findmydoc.eu' },
    ]) {
      mockPayload.find.mockResolvedValueOnce({ docs: [{ ...user, ...changed }], totalDocs: 1 })
      expect(await findUserBySupabaseId(payload, input)).toBeNull()
    }
    mockPayload.find.mockResolvedValueOnce({ docs: [user], totalDocs: 1 })
    expect(await findUserBySupabaseId(payload, { ...input, userType: 'clinic' })).toBeNull()
    mockPayload.find.mockResolvedValueOnce({ docs: [null], totalDocs: 1 })
    expect(await findUserBySupabaseId(payload, input)).toBeNull()
  })
  it('looks up a clinic principal in clinicStaff and checks the other direct collections', async () => {
    const clinicPrincipal = { id: 12, supabaseUserId: 'supabase-123', collection: 'clinicStaff' }
    mockPayload.find.mockResolvedValueOnce({ docs: [clinicPrincipal], totalDocs: 1 }).mockResolvedValue({ docs: [] })

    await expect(
      findUserBySupabaseId(mockPayload as unknown as Payload, {
        supabaseUserId: 'supabase-123',
        userType: 'clinic',
        userEmail: 'clinic@example.com',
      }),
    ).resolves.toEqual(clinicPrincipal)

    expect(mockPayload.find).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        collection: 'clinicStaff',
        depth: 0,
        where: { supabaseUserId: { equals: 'supabase-123' } },
      }),
    )
    expect(mockPayload.find).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ collection: 'platformStaff', depth: 0 }),
    )
    expect(mockPayload.find).toHaveBeenNthCalledWith(3, expect.objectContaining({ collection: 'patients', depth: 0 }))
  })

  it('rejects a second staff record with the same subject even when the query is paginated', async () => {
    mockPayload.find.mockImplementation(async ({ collection, limit }) => ({
      docs: collection === 'platformStaff' ? [{ id: 21 }, { id: 22 }].slice(0, limit) : [],
      totalDocs: collection === 'platformStaff' ? 2 : 0,
    }))
    await expect(
      findUserBySupabaseId(mockPayload as unknown as Payload, {
        supabaseUserId: 'duplicate',
        userType: 'platform',
        userEmail: 'staff@example.com',
      }),
    ).resolves.toBeNull()
  })

  it('fails closed when the identity also resolves in another principal collection', async () => {
    mockPayload.find.mockImplementation(async ({ collection }) => ({
      docs: collection === 'clinicStaff' ? [{ id: 12 }] : collection === 'platformStaff' ? [{ id: 13 }] : [],
    }))

    await expect(
      findUserBySupabaseId(mockPayload as unknown as Payload, {
        supabaseUserId: 'supabase-duplicate',
        userType: 'clinic',
        userEmail: 'clinic@example.com',
      }),
    ).rejects.toMatchObject({
      code: AUTH_FLOW_ERROR_CODES.USER_LOOKUP_FAILED,
      message: expect.stringMatching(/more than one Payload principal/i),
      retryable: false,
    })
    expect(mockPayload.find).toHaveBeenCalledTimes(3)
    expect(mockPayload.find.mock.calls.map(([query]) => query.collection)).toEqual([
      'clinicStaff',
      'platformStaff',
      'patients',
    ])
  })

  it.each([
    { docs: [], totalDocs: 0 },
    { docs: [{ id: 21 }], totalDocs: 2 },
  ])('does not resolve a missing or ambiguous identity from a partial response (%j)', async (result) => {
    mockPayload.find.mockResolvedValueOnce(result).mockResolvedValue({ docs: [], totalDocs: 0 })
    await expect(
      findUserBySupabaseId(mockPayload as unknown as Payload, {
        supabaseUserId: 'missing-or-unresolved',
        userType: 'platform',
        userEmail: 'staff@example.com',
      }),
    ).resolves.toBeNull()
  })

  it('requires synced clinic staff assigned to an approved clinic', async () => {
    accessStateMocks.readClinicPrincipalAccess.mockResolvedValue({ clinics: [{ id: 4 }], staff: { id: 12 } })

    await expect(isClinicUserApproved(mockPayload as unknown as Payload, '12')).resolves.toBe(true)
    expect(accessStateMocks.readClinicPrincipalAccess).toHaveBeenCalledWith(mockPayload, '12', undefined)
  })

  it('maps clinic authentication directly to clinicStaff', () => {
    expect(getUserConfig('clinic')).toMatchObject({ collection: 'clinicStaff', requiresApproval: true })
  })
})
