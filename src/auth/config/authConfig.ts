export const VALID_USER_TYPES = ['clinic', 'platform', 'patient'] as const
export type UserType = (typeof VALID_USER_TYPES)[number]

export const USER_CONFIG = {
  clinic: {
    collection: 'clinicStaff' as const,
    profileCollection: null,
    requiresProfile: false,
    requiresApproval: true,
  },
  platform: {
    collection: 'platformStaff' as const,
    profileCollection: null,
    requiresProfile: false,
    requiresApproval: false,
  },
  patient: {
    collection: 'patients' as const,
    profileCollection: null,
    requiresProfile: false,
    requiresApproval: false,
  },
} as const

export function getUserConfig(userType: string): import('@/auth/types/authTypes').UserConfig {
  if (!VALID_USER_TYPES.includes(userType as UserType)) {
    throw new Error(`Invalid user type: ${userType}`)
  }
  return USER_CONFIG[userType as UserType]
}
