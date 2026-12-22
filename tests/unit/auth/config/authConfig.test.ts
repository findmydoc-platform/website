import { describe, it, expect } from 'vitest'
import { USER_CONFIG, VALID_USER_TYPES, getUserConfig } from '@/auth/config/authConfig'

describe('authConfig', () => {
  describe('VALID_USER_TYPES', () => {
    it('should contain exactly the supported user types', () => {
      expect([...VALID_USER_TYPES].sort()).toEqual(['clinic', 'patient', 'platform'])
      expect(Object.keys(USER_CONFIG).sort()).toEqual([...VALID_USER_TYPES].sort())
    })
  })

  describe('getUserConfig', () => {
    it('should return clinic config for clinic user type', () => {
      const result = getUserConfig('clinic')
      expect(result).toEqual({
        collection: 'clinicStaff',
        profileCollection: null,
        requiresProfile: false,
        requiresApproval: true,
      })
    })

    it('should return platform config for platform user type', () => {
      const result = getUserConfig('platform')
      expect(result).toEqual({
        collection: 'platformStaff',
        profileCollection: null,
        requiresProfile: false,
        requiresApproval: false,
      })
    })

    it('should return patient config for patient user type', () => {
      const result = getUserConfig('patient')
      expect(result).toEqual({
        collection: 'patients',
        profileCollection: null,
        requiresProfile: false,
        requiresApproval: false,
      })
    })

    it('should throw error for invalid user type', () => {
      expect(() => {
        getUserConfig('invalid')
      }).toThrow('Invalid user type: invalid')
    })

    it('should throw error for empty string', () => {
      expect(() => {
        getUserConfig('')
      }).toThrow('Invalid user type: ')
    })

    it('should throw error for null', () => {
      expect(() => {
        getUserConfig(null as unknown as string)
      }).toThrow('Invalid user type: null')
    })
  })
})
