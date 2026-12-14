/**
 * Unit Tests for Scope Filter Functions
 *
 * Tests all scope-based access control filters that implement
 * the permission matrix logic for clinic and patient resources.
 */

import { describe, it, beforeEach, vi } from 'vitest'
import { createAccessArgs, expectAccess, clearAllMocks } from '../helpers/testHelpers'
import { mockUsers } from '../helpers/mockUsers'

// Import all scope filter functions
import {
  platformOrOwnClinicResource,
  platformOrOwnPatientResource,
  platformOnlyOrPublished,
  platformOrApprovedReviewsByClinic,
  platformClinicOrPublicReviewResponse,
} from '@/access/scopeFilters'

vi.mock('@/access/clinicReviewScope', () => ({
  currentClinicReviewScope: vi.fn(async () => ({ clinic: { equals: 123 } })),
}))

// Mock the utility function
vi.mock('@/access/utils/getClinicAssignment', () => ({
  getUserAssignedClinicId: vi.fn(),
}))

// Import the mocked function so we can control its return value
import { getUserAssignedClinicId } from '@/access/utils/getClinicAssignment'
const mockGetUserAssignedClinicId = vi.mocked(getUserAssignedClinicId)

describe('Scope Filter Functions', () => {
  beforeEach(() => {
    clearAllMocks()
    mockGetUserAssignedClinicId.mockReset()
  })

  describe('platformOrOwnClinicResource', () => {
    it('Platform Staff gets full access (returns true)', async () => {
      const result = await platformOrOwnClinicResource(createAccessArgs(mockUsers.platform()))
      expectAccess.full(result)
    })

    it('Clinic Staff gets scoped access (returns clinic filter)', async () => {
      // Mock clinic assignment
      mockGetUserAssignedClinicId.mockResolvedValue(123)

      const result = await platformOrOwnClinicResource(createAccessArgs(mockUsers.clinic()))
      expectAccess.scoped(result, {
        clinic: {
          equals: 123,
        },
      })
    })

    it('Clinic Staff without clinic assignment gets no access', async () => {
      // Mock no clinic assignment
      mockGetUserAssignedClinicId.mockResolvedValue(null)

      const result = await platformOrOwnClinicResource(createAccessArgs(mockUsers.clinic()))
      expectAccess.none(result)
    })

    it('Patient gets no access (returns false)', async () => {
      const result = await platformOrOwnClinicResource(createAccessArgs(mockUsers.patient()))
      expectAccess.none(result)
    })

    it('Anonymous gets no access (returns false)', async () => {
      const result = await platformOrOwnClinicResource(createAccessArgs(mockUsers.anonymous()))
      expectAccess.none(result)
    })
  })

  describe('platformOrOwnPatientResource', () => {
    it('Platform Staff gets full access', async () => {
      const result = await platformOrOwnPatientResource(createAccessArgs(mockUsers.platform()))
      expectAccess.full(result)
    })

    it('Patient gets own resource access only', async () => {
      const patientUser = mockUsers.patient(123)
      const result = await platformOrOwnPatientResource(createAccessArgs(patientUser))
      expectAccess.scoped(result, {
        patient: {
          equals: 123,
        },
      })
    })

    it('Clinic Staff gets no access', async () => {
      const result = await platformOrOwnPatientResource(createAccessArgs(mockUsers.clinic()))
      expectAccess.none(result)
    })

    it('Anonymous gets no access', async () => {
      const result = await platformOrOwnPatientResource(createAccessArgs(mockUsers.anonymous()))
      expectAccess.none(result)
    })
  })

  describe('platformOnlyOrPublished', () => {
    it('Platform Staff gets full access to all content', () => {
      const result = platformOnlyOrPublished(createAccessArgs(mockUsers.platform()))
      expectAccess.full(result)
    })

    it('Clinic Staff gets published content only', () => {
      const result = platformOnlyOrPublished(createAccessArgs(mockUsers.clinic()))
      expectAccess.scoped(result, {
        _status: {
          equals: 'published',
        },
      })
    })

    it('Patient gets published content only', () => {
      const result = platformOnlyOrPublished(createAccessArgs(mockUsers.patient()))
      expectAccess.scoped(result, {
        _status: {
          equals: 'published',
        },
      })
    })

    it('Anonymous gets published content only', () => {
      const result = platformOnlyOrPublished(createAccessArgs(mockUsers.anonymous()))
      expectAccess.scoped(result, {
        _status: {
          equals: 'published',
        },
      })
    })
  })

  describe('review publication scope', () => {
    it('keeps own-clinic approved rows visible for read-only moderation status', async () => {
      mockGetUserAssignedClinicId.mockResolvedValue(123)

      const result = await platformOrApprovedReviewsByClinic(createAccessArgs(mockUsers.clinic()))

      expectAccess.scoped(result, {
        and: [{ status: { equals: 'approved' } }, { clinic: { equals: 123 } }],
      })
    })

    it('limits public review responses to readable review measures', async () => {
      const result = await platformClinicOrPublicReviewResponse(createAccessArgs(mockUsers.anonymous()))

      expectAccess.scoped(result, {
        and: [
          { 'review.status': { equals: 'approved' } },
          { 'review.deletedAt': { exists: false } },
          { 'review.withdrawalState': { equals: 'active' } },
          { 'review.publicMeasure': { in: ['none', 'context', 'redaction'] } },
          { 'publishedResponse.body': { exists: true } },
          { 'publishedResponse.isBlocked': { not_equals: true } },
        ],
      })
    })
  })
})
