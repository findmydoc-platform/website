import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { UnauthorizedError, type CollectionSlug, type Plugin } from 'payload'
import { z } from 'zod'
import { isPlatformAdminUser } from '@/access/isPlatformAdmin'
import { withAuthorizedMcpTrash } from '@/access/mcpTrashAccess'
import { generatedCollectionAccess } from '@/security/generatedCollectionAccess'
import type { PayloadMcpApiKey } from '@/payload-types'
import { buildMcpApiKeyFields } from '@/features/mcp/apiKeyFields'
import { readClinicProfile, updateClinicProfile } from '@/features/mcp/clinicProfileTools'
import { uploadEditorialImageTool } from '@/features/mcp/editorialImageTool'
import { mapEditorialImageGrants } from '@/features/mcp/editorialImageGrants'
import { createPostDraft, updatePostDraft } from '@/features/mcp/mcpPostDrafts'
import { publishPost } from '@/features/mcp/mcpPostPublication'
import { mcpTaskGrantSections, mcpTaskTools } from '@/features/mcp/taskRegistry'
import { mapTaskToolGrants } from '@/features/mcp/taskTools'

type McpCollectionConfig = {
  description: string
  createOptionalFields?: string[]
  enabled: {
    find: boolean
    create: boolean
    update: boolean
    delete: boolean
  }
}

const mcpUserCollection: CollectionSlug = 'platformStaff'
const customToolGrantAliases = new Set([
  ...mcpTaskTools.map(({ name }) => name),
  createPostDraft.name,
  updatePostDraft.name,
  publishPost.name,
  readClinicProfile.name,
  updateClinicProfile.name,
])

export const isPlatformStaffMcpUser = (user: unknown): boolean => {
  if (typeof user !== 'object' || user === null) return false
  return (user as Record<string, unknown>).collection === mcpUserCollection
}

export const mcpReadCollectionSlugs = [
  'pages',
  'posts',
  'clinics',
  'clinicGroups',
  'doctors',
  'clinicMedia',
  'doctorMedia',
  'treatments',
  'medical-specialties',
  'accreditation',
  'categories',
  'tags',
  'countries',
  'cities',
  'clinictreatments',
  'doctortreatments',
  'doctorspecialties',
  'reviews',
] as const

const mcpWriteCollections = new Set<string>([
  'clinics',
  'doctors',
  'clinictreatments',
  'doctortreatments',
  'doctorspecialties',
  'posts',
  'tags',
  'accreditation',
  'categories',
  'medical-specialties',
  'treatments',
  'countries',
])

const mcpCollectionDescriptions: Record<(typeof mcpReadCollectionSlugs)[number], string> = {
  pages: 'Published pages and structured content for the website.',
  posts: 'Editorial posts and long-form articles.',
  clinics: 'Clinic profiles and directory listings.',
  clinicGroups: 'Clinic groups available for assignment during profile creation.',
  doctors: 'Doctor profiles linked to clinics and specialties.',
  clinicMedia: 'Clinic-owned images and their metadata.',
  doctorMedia: 'Doctor-owned images and their metadata.',
  treatments: 'Treatment catalog entries used by clinics and doctors.',
  'medical-specialties': 'Medical specialty taxonomy for discovery and filtering.',
  accreditation: 'Accreditation references for clinics and doctors.',
  categories: 'Content categories for organizing posts and pages.',
  tags: 'Content tags used for discovery and metadata.',
  countries: 'Country reference data for locations.',
  cities: 'City reference data for locations.',
  clinictreatments: 'Clinic-to-treatment offerings with EUR pricing and public activation status.',
  doctortreatments: 'Doctor-to-treatment offerings.',
  doctorspecialties: 'Doctor-to-specialty relationships.',
  reviews: 'Approved patient reviews and ratings.',
}

const mcpCollections = mcpReadCollectionSlugs.reduce<Record<string, McpCollectionConfig>>((acc, slug) => {
  const writable = mcpWriteCollections.has(slug)
  acc[slug] = {
    description: mcpCollectionDescriptions[slug],
    // The plugin patch lets Payload generate these required fields during creation.
    ...(slug === 'clinics' || slug === 'doctors' ? { createOptionalFields: ['slug'] } : {}),
    enabled: {
      find: true,
      create: writable,
      update: writable,
      delete: false,
    },
  }
  return acc
}, {})

const createTrashTool = (collection: 'clinics' | 'doctors', name: string, label: string) => ({
  name,
  description: `Move one ${label} to the trash using the current staff member’s access rights.`,
  parameters: { id: z.union([z.string().min(1), z.number().int().positive()]) },
  handler: async (args: Record<string, unknown>, req: import('payload').PayloadRequest) => {
    const id = args.id
    if (typeof id !== 'string' && typeof id !== 'number') throw new Error(`Invalid ${label} ID`)
    await withAuthorizedMcpTrash({ req, collection, id }, () =>
      req.payload.update({
        collection,
        id,
        data: { deletedAt: new Date().toISOString() },
        overrideAccess: false,
        req,
        user: req.user,
      }),
    )
    return { content: [{ type: 'text' as const, text: `${label} ${id} moved to trash.` }] }
  },
})

const createDeleteLinkTool = (
  collection: 'clinictreatments' | 'doctortreatments' | 'doctorspecialties',
  name: string,
  label: string,
) => ({
  name,
  description: `Delete one ${label} link using the current staff member’s access rights.`,
  parameters: { id: z.union([z.string().min(1), z.number().int().positive()]) },
  handler: async (args: Record<string, unknown>, req: import('payload').PayloadRequest) => {
    const id = args.id
    if (typeof id !== 'string' && typeof id !== 'number') throw new Error(`Invalid ${label} ID`)
    await req.payload.delete({ collection, id, overrideAccess: false, req, user: req.user })
    return { content: [{ type: 'text' as const, text: `${label} link ${id} deleted.` }] }
  },
})

export const createMcpPlugin = (): Plugin =>
  mcpPlugin({
    collections: mcpCollections,
    userCollection: mcpUserCollection,
    mcp: {
      tools: [
        ...mcpTaskTools,
        readClinicProfile,
        updateClinicProfile,
        createTrashTool('clinics', 'trashClinic', 'Clinic'),
        createTrashTool('doctors', 'trashDoctor', 'Doctor'),
        createDeleteLinkTool('clinictreatments', 'deleteClinicTreatment', 'Clinic treatment'),
        createDeleteLinkTool('doctortreatments', 'deleteDoctorTreatment', 'Doctor treatment'),
        createDeleteLinkTool('doctorspecialties', 'deleteDoctorSpecialty', 'Doctor specialty'),
        createPostDraft,
        updatePostDraft,
        publishPost,
        uploadEditorialImageTool,
      ],
    },

    overrideApiKeyCollection: (collection) => {
      return {
        ...collection,
        fields: buildMcpApiKeyFields(collection.fields, customToolGrantAliases, mcpTaskGrantSections),
        admin: {
          ...collection.admin,
          hidden: ({ user }) => !isPlatformAdminUser(user),
        },
        access: {
          ...collection.access,
          ...generatedCollectionAccess['payload-mcp-api-keys'],
        },
      }
    },

    overrideAuth: async (req, getDefaultMcpAccessSettings) => {
      const mcpAccessSettings = await getDefaultMcpAccessSettings()

      if (!isPlatformStaffMcpUser(mcpAccessSettings.user as unknown)) {
        throw new UnauthorizedError()
      }

      const settings = mapTaskToolGrants(req, mapEditorialImageGrants(mcpAccessSettings), mcpTaskTools)
      const postGrants = settings.posts as PayloadMcpApiKey['posts']
      const clinicGrants = settings.clinics as PayloadMcpApiKey['clinics']
      return {
        ...settings,
        'payload-mcp-tool': {
          ...settings['payload-mcp-tool'],
          [createPostDraft.name]: postGrants?.create === true,
          [updatePostDraft.name]: postGrants?.update === true,
          [publishPost.name]: postGrants?.update === true,
          [readClinicProfile.name]: clinicGrants?.find === true,
          [updateClinicProfile.name]: clinicGrants?.update === true,
        },
      }
    },
  })
