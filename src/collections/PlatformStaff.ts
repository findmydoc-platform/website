import type { CollectionConfig, Where } from 'payload'
import { isPlatformStaff } from '@/access/isPlatformStaff'
import { platformOnlyFieldAccess, platformSelfFieldAccess } from '@/access/fieldAccess'
import { enforceSupabaseIdentityInvariant } from '@/auth/hooks/enforceSupabaseIdentityInvariant'
import { supabaseStrategy } from '@/auth/strategies/supabaseStrategy'
import { guardPlatformStaffRoleChange, recordPlatformStaffGrants } from './PlatformStaff/hooks/guardRoleChange'
import { revalidatePlatformAuthorPosts } from './PlatformStaff/hooks/revalidatePlatformAuthorPosts'
import { stableIdBeforeChangeHook, stableIdField } from './common/stableIdField'

export const PlatformStaff: CollectionConfig = {
  slug: 'platformStaff',
  auth: {
    useSessions: false,
    disableLocalStrategy: true,
    strategies: [supabaseStrategy],
  },
  admin: {
    group: 'User Management',
    useAsTitle: 'email',
    defaultColumns: ['email', 'firstName', 'lastName', 'role'],
    description: 'Platform staff authentication principals',
    components: {
      beforeList: ['@/app/(payload)/components/AdminNotice/PlatformStaffAdminGuidance#PlatformStaffAdminGuidance'],
    },
  },
  access: {
    unlock: () => false,
    read: isPlatformStaff,
    create: () => false,
    update: isPlatformStaff,
    delete: () => false,
  },
  hooks: {
    afterChange: [revalidatePlatformAuthorPosts],
    beforeChange: [
      stableIdBeforeChangeHook,
      enforceSupabaseIdentityInvariant,
      guardPlatformStaffRoleChange,
      recordPlatformStaffGrants,
    ],
  },
  fields: [
    {
      name: 'provisioningGuidance',
      type: 'ui',
      admin: {
        components: {
          Field: '@/app/(payload)/components/AdminNotice/PlatformStaffAdminGuidance#PlatformStaffAdminGuidance',
        },
      },
    },
    stableIdField(),
    {
      name: 'supabaseUserId',
      label: 'Supabase User ID',
      type: 'text',
      unique: true,
      index: true,
      access: {
        create: () => false,
        read: () => false,
        update: () => false,
      },
      admin: {
        hidden: true,
        readOnly: true,
      },
    },
    {
      name: 'email',
      type: 'email',
      label: 'Email',
      access: {
        create: () => false,
        read: platformOnlyFieldAccess,
        update: () => false,
      },
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'firstName',
      type: 'text',
      label: 'First Name',
      access: {
        create: () => false,
        read: platformOnlyFieldAccess,
        update: () => false,
      },
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'lastName',
      type: 'text',
      label: 'Last Name',
      access: {
        create: () => false,
        read: platformOnlyFieldAccess,
        update: () => false,
      },
      admin: {
        readOnly: true,
      },
    },
    {
      name: 'profileImage',
      type: 'upload',
      relationTo: 'userProfileMedia',
      filterOptions: ({ id }): Where | false =>
        id == null
          ? false
          : {
              and: [{ 'user.relationTo': { equals: 'platformStaff' } }, { 'user.value': { equals: id } }],
            },
      access: {
        create: () => false,
        read: platformOnlyFieldAccess,
        update: platformSelfFieldAccess,
      },
      admin: {
        description: 'Upload or choose your own profile image. You can also replace or remove it.',
      },
    },
    {
      name: 'role',
      type: 'select',
      label: 'Role',
      required: true,
      options: [
        { label: 'Admin', value: 'admin' },
        { label: 'Support', value: 'support' },
        { label: 'Content Manager', value: 'content-manager' },
      ],
      defaultValue: 'support',
      admin: {
        description: 'Choose the access level for this staff member',
      },
    },
    {
      name: 'capabilities',
      type: 'select',
      hasMany: true,
      defaultValue: [],
      options: [
        { label: 'Conversation moderation', value: 'conversation-moderation' },
        { label: 'Inquiry retention operations', value: 'inquiry-retention' },
      ],
      admin: {
        description: 'Grant additive access to focused platform operations',
      },
    },
  ],
  timestamps: true,
}
