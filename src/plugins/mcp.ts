import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { UnauthorizedError, type CollectionSlug, type Plugin } from 'payload'
import { isPlatformAdminUser } from '@/access/isPlatformAdmin'
import { generatedCollectionAccess } from '@/security/generatedCollectionAccess'
import { buildMcpApiKeyFields } from '@/features/mcp/apiKeyFields'
import { mcpTaskGrantSections, mcpTaskTools } from '@/features/mcp/taskRegistry'
import { mapTaskToolGrants } from '@/features/mcp/taskTools'

const mcpUserCollection: CollectionSlug = 'platformStaff'

export const isPlatformStaffMcpUser = (user: unknown): boolean => {
  if (typeof user !== 'object' || user === null) return false
  return (user as Record<string, unknown>).collection === mcpUserCollection
}

export const createMcpPlugin = (): Plugin =>
  mcpPlugin({
    collections: {},
    userCollection: mcpUserCollection,
    mcp: { tools: mcpTaskTools },

    overrideApiKeyCollection: (collection) => {
      return {
        ...collection,
        fields: buildMcpApiKeyFields(collection.fields, mcpTaskGrantSections),
        admin: {
          ...collection.admin,
          description: 'API keys grant access to specific MCP tasks.',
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

      return mapTaskToolGrants(req, mcpAccessSettings, mcpTaskTools)
    },
  })
