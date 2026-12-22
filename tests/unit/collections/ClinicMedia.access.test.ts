import { describe, test, expect, vi, beforeEach } from 'vitest'
import { readClinicPrincipalAccess } from '@/auth/utilities/clinicPrincipalAccess'
import { ClinicMedia } from '@/collections/ClinicMedia'
import { createAccessArgs, createMockReq, createMockPayload, type MockPayload } from '../helpers/testHelpers'
import { mockUsers } from '../helpers/mockUsers'
import type { AccessArgs } from 'payload'
import type { ClinicMedia as ClinicMediaDoc } from '@/payload-types'

vi.mock('@/auth/utilities/clinicPrincipalAccess', () => ({ readClinicPrincipalAccess: vi.fn() }))

const mockClinicId = 123

describe('ClinicMedia Collection Access Control', () => {
  let payload: MockPayload

  beforeEach(() => {
    payload = createMockPayload()
    vi.resetAllMocks()
  })

  describe('Read Access', () => {
    test('Clinic Staff document read is scoped to their clinic', async () => {
      const clinicId = 555
      vi.mocked(readClinicPrincipalAccess).mockResolvedValueOnce({ clinics: [{ id: clinicId }] } as never)
      const req = createMockReq(mockUsers.clinic(2, clinicId), payload)
      const result = await ClinicMedia.access!.read!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, { payload }),
      )
      expect(result).toEqual({ clinic: { equals: clinicId } })
    })

    test('Patient static file read is limited to published media from approved clinics', async () => {
      const result = await ClinicMedia.access!.read!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(mockUsers.patient(), {
          extra: { isReadingStaticFile: true },
        }),
      )

      expect(result).toEqual({
        and: [{ status: { equals: 'published' } }, { 'clinic.status': { equals: 'approved' } }],
      })
    })

    test('Anonymous static file read is limited to published media from approved clinics', async () => {
      const result = await ClinicMedia.access!.read!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(mockUsers.anonymous(), {
          extra: { isReadingStaticFile: true },
        }),
      )

      expect(result).toEqual({
        and: [{ status: { equals: 'published' } }, { 'clinic.status': { equals: 'approved' } }],
      })
    })

    test('Clinic Staff static file read keeps clinic scoping', async () => {
      const clinicId = 777
      vi.mocked(readClinicPrincipalAccess).mockResolvedValueOnce({ clinics: [{ id: clinicId }] } as never)
      const req = createMockReq(mockUsers.clinic(2, clinicId), payload)

      const result = await ClinicMedia.access!.read!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, {
          payload,
          extra: { isReadingStaticFile: true },
        }),
      )

      expect(result).toEqual({ clinic: { equals: clinicId } })
    })
  })

  describe('Create Access', () => {
    test('Clinic staff cannot create for a different incoming clinic', async () => {
      const user = mockUsers.clinic(2, 999)
      const req = createMockReq(user, payload)
      const can = await ClinicMedia.access!.create!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, {
          payload,
          extra: { data: { clinic: mockClinicId } },
        }),
      )
      expect(can).toBe(false)
    })

    test('Clinic staff without assignment cannot create', async () => {
      const user = { ...mockUsers.clinic(2), clinic: undefined, accountCompletion: undefined }
      payload.find.mockResolvedValue({ docs: [] })
      const req = createMockReq(user, payload)
      expect(req.user).toMatchObject({
        id: 2,
        collection: 'clinicStaff',
        clinic: undefined,
        accountCompletion: undefined,
      })
      expect(req.user).not.toHaveProperty('clinicId')
      const can = await ClinicMedia.access!.create!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, {
          payload,
          extra: { data: { clinic: mockClinicId } },
        }),
      )
      expect(can).toBe(false)
    })

    test('Clinic staff cannot create when data.clinic is missing', async () => {
      const user = mockUsers.clinic(2, mockClinicId)
      const req = createMockReq(user, payload)
      const can = await ClinicMedia.access!.create!(
        createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, {
          payload,
          extra: { data: {} },
        }),
      )
      expect(can).toBe(false)
    })
  })

  describe('Update/Delete Access', () => {
    test('Clinic staff without assignment cannot update/delete', async () => {
      const user = { ...mockUsers.clinic(2), clinic: undefined, accountCompletion: undefined }
      payload.find.mockResolvedValue({ docs: [] })
      const req = createMockReq(user, payload)
      expect(req.user).toMatchObject({
        id: 2,
        collection: 'clinicStaff',
        clinic: undefined,
        accountCompletion: undefined,
      })
      expect(req.user).not.toHaveProperty('clinicId')
      expect(
        await ClinicMedia.access!.update!(createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, { payload })),
      ).toBe(false)
      expect(
        await ClinicMedia.access!.delete!(createAccessArgs<AccessArgs<Partial<ClinicMediaDoc>>>(req.user, { payload })),
      ).toBe(false)
    })
  })
})
