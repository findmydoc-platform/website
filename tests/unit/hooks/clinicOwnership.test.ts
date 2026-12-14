import { describe, expect, it, vi } from 'vitest'
import type { PayloadRequest } from 'payload'

import { beforeChangeAssignClinicFromUser } from '@/hooks/clinicOwnership'

type MockPayload = {
  find: ReturnType<typeof vi.fn>
  findByID: ReturnType<typeof vi.fn>
  logger: {
    warn: ReturnType<typeof vi.fn>
    error: ReturnType<typeof vi.fn>
  }
}

const createReq = (user?: unknown, payloadOverrides?: Partial<MockPayload>) => {
  const payload: MockPayload = {
    find: vi.fn(),
    findByID: vi.fn(),
    logger: {
      warn: vi.fn(),
      error: vi.fn(),
    },
    ...payloadOverrides,
  }

  const req = {
    user,
    payload,
  } as unknown as PayloadRequest

  return { req, payload }
}

describe('clinic ownership hooks', () => {
  describe('beforeChangeAssignClinicFromUser', () => {
    it('assigns clinic on create for clinic users when clinic is omitted', async () => {
      const { req, payload } = createReq({ id: 10, collection: 'clinicStaff' })
      payload.find
        .mockResolvedValueOnce({
          docs: [
            {
              id: 10,
              clinic: 44,
              status: 'approved',
              authSync: { status: 'synced' },
              supabaseUserId: 'clinic-subject',
              assignmentScope: 'local',
              activationReadiness: {
                version: 'identity-v1',
                principalId: String(10),
                subject: 'clinic-subject',
                establishedAt: '2026-10-17T10:00:00.000Z',
              },
              accountCompletion: {
                source: 'initial-password',
                subject: 'clinic-subject',
                clinicId: '44',
                evidenceAt: '2026-01-01T00:00:00.000Z',
                observedAt: '2026-01-01T00:00:00.000Z',
              },
            },
          ],
        })
        .mockResolvedValueOnce({ docs: [{ id: 44, status: 'approved' }] })
      const hook = beforeChangeAssignClinicFromUser({ clinicField: 'clinic' })

      const result = await hook({
        data: { firstName: 'John' },
        operation: 'create',
        req,
        originalDoc: undefined,
        collection: { slug: 'doctors' } as never,
        context: {} as never,
      })

      expect(result).toEqual({ firstName: 'John', clinic: 44 })
    })

    it('throws when clinic users submit a foreign clinic', async () => {
      const { req, payload } = createReq({ id: 10, collection: 'clinicStaff' })
      payload.find
        .mockResolvedValueOnce({
          docs: [
            {
              id: 10,
              clinic: 44,
              status: 'approved',
              authSync: { status: 'synced' },
              supabaseUserId: 'clinic-subject',
              assignmentScope: 'local',
              activationReadiness: {
                version: 'identity-v1',
                principalId: String(10),
                subject: 'clinic-subject',
                establishedAt: '2026-10-17T10:00:00.000Z',
              },
              accountCompletion: {
                source: 'initial-password',
                subject: 'clinic-subject',
                clinicId: '44',
                evidenceAt: '2026-01-01T00:00:00.000Z',
                observedAt: '2026-01-01T00:00:00.000Z',
              },
            },
          ],
        })
        .mockResolvedValueOnce({ docs: [{ id: 44, status: 'approved' }] })
      const hook = beforeChangeAssignClinicFromUser({ clinicField: 'clinic' })

      await expect(
        hook({
          data: { clinic: 99 },
          operation: 'create',
          req,
          originalDoc: undefined,
          collection: { slug: 'doctors' } as never,
          context: {} as never,
        }),
      ).rejects.toThrow('Clinic staff cannot assign records to another clinic')
    })

    it('throws when clinic users do not have an assigned clinic', async () => {
      const { req, payload } = createReq({ id: 10, collection: 'clinicStaff' })
      payload.find.mockResolvedValueOnce({ docs: [] })

      const hook = beforeChangeAssignClinicFromUser({ clinicField: 'clinic' })

      await expect(
        hook({
          data: { firstName: 'John' },
          operation: 'create',
          req,
          originalDoc: undefined,
          collection: { slug: 'doctors' } as never,
          context: {} as never,
        }),
      ).rejects.toThrow('Clinic staff must be assigned to a clinic before creating or updating records')
    })

    it('leaves platform payload unchanged', async () => {
      const { req } = createReq({ id: 1, collection: 'platformStaff' })
      const hook = beforeChangeAssignClinicFromUser({ clinicField: 'clinic' })

      const result = await hook({
        data: { clinic: 33, firstName: 'Jane' },
        operation: 'create',
        req,
        originalDoc: undefined,
        collection: { slug: 'doctors' } as never,
        context: {} as never,
      })

      expect(result).toEqual({ clinic: 33, firstName: 'Jane' })
    })
  })
})
