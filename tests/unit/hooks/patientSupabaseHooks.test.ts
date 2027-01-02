import { describe, it, expect, vi, beforeEach } from 'vitest'
import { patientSupabaseCreateHook } from '@/collections/Patients/hooks/patientSupabaseCreate'
import { patientSupabaseDeleteHook } from '@/collections/Patients/hooks/patientSupabaseDelete'
import { requireInquiryIdentityScrubBeforePatientDeleteHook } from '@/collections/Patients/hooks/requireInquiryIdentityScrub'
import { inviteSupabaseAccount, deleteSupabaseAccount } from '@/auth/utilities/supabaseProvision'
import type { Payload, PayloadRequest, RequestContext, SanitizedCollectionConfig } from 'payload'
import type { Patient } from '@/payload-types'
import { mockUsers } from '../helpers/mockUsers'
import { createMockPayload, createMockReq } from '../helpers/testHelpers'

const getMocks = () => {
  const payload = {
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    find: vi.fn(),
    findByID: vi.fn(),
  } as unknown as Payload
  const req = { payload, context: {} } as unknown as PayloadRequest
  return { req, payload }
}

const mockCollection = { slug: 'patients' } as unknown as SanitizedCollectionConfig
const emptyContext = {} as unknown as RequestContext

describe('patientSupabaseCreateHook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns data unchanged on non-create operations', async () => {
    const { req } = getMocks()
    const data = { email: 'p@test.com' }
    const result = await patientSupabaseCreateHook({
      data,
      operation: 'update',
      req,
      collection: mockCollection,
      context: emptyContext,
      originalDoc: undefined,
    })
    expect(inviteSupabaseAccount).not.toHaveBeenCalled()
    expect(result).toBe(data)
  })

  it('skips creation when supabaseUserId already present', async () => {
    const { req } = getMocks()
    const data = { email: 'p@test.com', supabaseUserId: 'existing' }
    const result = await patientSupabaseCreateHook({
      data,
      operation: 'create',
      req,
      collection: mockCollection,
      context: emptyContext,
      originalDoc: undefined,
    })
    expect(inviteSupabaseAccount).not.toHaveBeenCalled()
    expect(result).toBe(data)
  })

  it('skips creation when context disables Supabase provisioning', async () => {
    const { req } = getMocks()
    req.context = { skipSupabaseUserCreation: true }
    const data = { email: 'p@test.com', firstName: 'P', lastName: 'T' }

    const result = await patientSupabaseCreateHook({
      data,
      operation: 'create',
      req,
      collection: mockCollection,
      context: emptyContext,
      originalDoc: undefined,
    })

    expect(inviteSupabaseAccount).not.toHaveBeenCalled()
    expect(result).toBe(data)
  })

  it('invites Supabase user with metadata from context when provided', async () => {
    const { req } = getMocks()
    req.context = { userMetadata: { firstName: 'Ctx', lastName: 'User' } }
    const data = { email: 'p@test.com', firstName: 'P', lastName: 'T' }

    const result = await patientSupabaseCreateHook({
      data,
      operation: 'create',
      req,
      collection: mockCollection,
      context: emptyContext,
      originalDoc: undefined,
    })

    expect(inviteSupabaseAccount).toHaveBeenCalledWith(
      {
        email: 'p@test.com',
        userType: 'patient',
        userMetadata: { firstName: 'Ctx', lastName: 'User' },
      },
      expect.any(Object),
    )
    expect((result as { supabaseUserId?: string }).supabaseUserId).toBe('sb-unit-1')
  })

  it('falls back to document metadata when context metadata missing', async () => {
    const { req } = getMocks()
    const data = { email: 'p@test.com', firstName: 'P', lastName: 'T' }

    const result = await patientSupabaseCreateHook({
      data,
      operation: 'create',
      req,
      collection: mockCollection,
      context: emptyContext,
      originalDoc: undefined,
    })

    expect(inviteSupabaseAccount).toHaveBeenCalledWith(
      {
        email: 'p@test.com',
        userType: 'patient',
        userMetadata: { firstName: 'P', lastName: 'T' },
      },
      expect.any(Object),
    )
    expect((result as { supabaseUserId?: string }).supabaseUserId).toBe('sb-unit-1')
  })

  it('normalizes email before sending invite', async () => {
    const { req } = getMocks()
    const data = { email: '  P@TEST.COM  ', firstName: 'P', lastName: 'T' }

    const result = await patientSupabaseCreateHook({
      data,
      operation: 'create',
      req,
      collection: mockCollection,
      context: emptyContext,
      originalDoc: undefined,
    })

    expect(inviteSupabaseAccount).toHaveBeenCalledWith(
      {
        email: 'p@test.com',
        userType: 'patient',
        userMetadata: { firstName: 'P', lastName: 'T' },
      },
      expect.any(Object),
    )
    expect((result as { email?: string }).email).toBe('p@test.com')
  })
})

describe('patientSupabaseDeleteHook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('warns when no supabaseUserId exists', async () => {
    const { req, payload } = getMocks()
    vi.mocked(payload.findByID).mockResolvedValue({
      id: 1,
      email: 'p@test.com',
      firstName: 'P',
      lastName: 'T',
      supabaseUserId: undefined,
      createdAt: '2023-01-01',
      updatedAt: '2023-01-02',
    } as Patient)

    await patientSupabaseDeleteHook({ req, id: '1', collection: mockCollection, context: emptyContext })

    expect(payload.logger.warn).toHaveBeenCalled()
  })

  it('deletes supabase user when supabaseUserId exists', async () => {
    const { req, payload } = getMocks()
    vi.mocked(payload.findByID).mockResolvedValue({
      id: 1,
      email: 'p@test.com',
      firstName: 'P',
      lastName: 'T',
      supabaseUserId: 'sb-unit-1',
      createdAt: '2023-01-01',
      updatedAt: '2023-01-02',
    } as Patient)

    await patientSupabaseDeleteHook({ req, id: '1', collection: mockCollection, context: emptyContext })

    expect(deleteSupabaseAccount).toHaveBeenCalledWith('sb-unit-1')
    expect(payload.logger.info).toHaveBeenCalled()
  })

  it('blocks patient deletion when supabase deletion returns false', async () => {
    const { req, payload } = getMocks()
    vi.mocked(payload.findByID).mockResolvedValue({
      id: 1,
      email: 'p@test.com',
      firstName: 'P',
      lastName: 'T',
      supabaseUserId: 'sb-unit-1',
      createdAt: '2023-01-01',
      updatedAt: '2023-01-02',
    } as Patient)
    vi.mocked(deleteSupabaseAccount).mockResolvedValueOnce(false)

    await expect(
      patientSupabaseDeleteHook({ req, id: '1', collection: mockCollection, context: emptyContext }),
    ).rejects.toThrow('Failed to delete the external account for Patient 1')

    expect(payload.logger.error).toHaveBeenCalled()
  })

  it('blocks patient deletion when supabase deletion throws', async () => {
    const { req, payload } = getMocks()
    vi.mocked(payload.findByID).mockResolvedValue({
      id: 1,
      email: 'p@test.com',
      firstName: 'P',
      lastName: 'T',
      supabaseUserId: 'sb-unit-1',
      createdAt: '2023-01-01',
      updatedAt: '2023-01-02',
    } as Patient)
    vi.mocked(deleteSupabaseAccount).mockRejectedValueOnce(new Error('identity provider unavailable'))

    await expect(
      patientSupabaseDeleteHook({ req, id: '1', collection: mockCollection, context: emptyContext }),
    ).rejects.toThrow('Failed to delete the external account for Patient 1')

    expect(payload.logger.error).toHaveBeenCalled()
  })
})

describe('requireInquiryIdentityScrubBeforePatientDeleteHook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exposes the deletion conflict to a verified inquiry retention operator', async () => {
    const actor = mockUsers.platform(7)
    const payload = createMockPayload()
    const req = createMockReq(actor, payload)
    payload.find.mockResolvedValue({ docs: [{ id: 9 }], totalDocs: 1 })
    payload.findByID.mockResolvedValue({ capabilities: ['inquiry-retention'] })

    await expect(
      requireInquiryIdentityScrubBeforePatientDeleteHook({
        collection: mockCollection,
        context: emptyContext,
        id: 'patient-1',
        req,
      }),
    ).rejects.toMatchObject({ isPublic: true, status: 409 })
    expect(payload.find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'patientClinicInquiries',
        where: {
          and: [{ patient: { equals: 'patient-1' } }, { retentionState: { equals: 'available' } }],
        },
      }),
    )
  })

  it.each([{ capabilities: [] }, null])(
    'keeps the deletion conflict private for an unverified operator (%j)',
    async (operator) => {
      const actor = { ...mockUsers.platform(7), capabilities: ['inquiry-retention'] }
      const payload = createMockPayload()
      const req = createMockReq(actor, payload)
      payload.find.mockResolvedValue({ docs: [{ id: 9 }], totalDocs: 1 })
      payload.findByID.mockResolvedValue(operator)

      await expect(
        requireInquiryIdentityScrubBeforePatientDeleteHook({
          collection: mockCollection,
          context: emptyContext,
          id: 'patient-1',
          req,
        }),
      ).rejects.not.toHaveProperty('isPublic')
    },
  )

  it('keeps the untyped deletion conflict for internal calls without a user', async () => {
    const { req, payload } = getMocks()
    vi.mocked(payload.find).mockResolvedValue({ docs: [{ id: 9 }], totalDocs: 1 } as never)

    await expect(
      requireInquiryIdentityScrubBeforePatientDeleteHook({
        collection: mockCollection,
        context: emptyContext,
        id: 'patient-1',
        req,
      }),
    ).rejects.not.toHaveProperty('isPublic')
  })

  it('allows account deletion after every linked inquiry identity is terminally scrubbed', async () => {
    const { req, payload } = getMocks()
    vi.mocked(payload.find).mockResolvedValue({ docs: [], totalDocs: 0 } as never)

    await expect(
      requireInquiryIdentityScrubBeforePatientDeleteHook({
        collection: mockCollection,
        context: emptyContext,
        id: 'patient-1',
        req,
      }),
    ).resolves.toBeUndefined()
  })
})
