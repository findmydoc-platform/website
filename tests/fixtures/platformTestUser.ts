import type { Payload } from 'payload'
import type { PlatformStaff } from '@/payload-types'

export interface CreateRoleUserOptions {
  emailPrefix: string
  firstName?: string
  lastName?: string
  supabaseUserId?: string
  createdStaffIds?: Array<number | string>
}

export async function createPlatformTestUser(payload: Payload, options: CreateRoleUserOptions): Promise<PlatformStaff> {
  const user = (await payload.create({
    collection: 'platformStaff',
    data: {
      email: `${options.emailPrefix}@findmydoc.eu`,
      firstName: options.firstName ?? 'Platform',
      lastName: options.lastName ?? 'Tester',
      role: 'support',
      supabaseUserId: options.supabaseUserId ?? `sb-${options.emailPrefix}`,
    },
    context: { trustedPlatformStaffOps: true },
    overrideAccess: true,
    depth: 0,
  })) as PlatformStaff
  options.createdStaffIds?.push(`platform:${user.id}`)
  return user
}
