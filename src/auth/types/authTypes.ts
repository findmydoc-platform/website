import type { VALID_USER_TYPES } from '../config/authConfig'
import type { ClinicStaff, Patient, PlatformStaff } from '@/payload-types'
import type { WorkspaceGrant } from '../workspace/approvals'

export interface AuthData {
  supabaseUserId: string
  userEmail: string
  userType: 'clinic' | 'platform' | 'patient'
  firstName?: string
  lastName?: string
  workspace?: WorkspaceGrant
}

export interface UserResult {
  user: ClinicStaff | Patient | PlatformStaff
  collection: 'clinicStaff' | 'patients' | 'platformStaff'
}

export interface UserConfig {
  collection: 'clinicStaff' | 'patients' | 'platformStaff'
  profileCollection: 'clinicStaff' | 'platformStaff' | null
  requiresProfile: boolean
  requiresApproval: boolean
}

export type UserType = (typeof VALID_USER_TYPES)[number]
