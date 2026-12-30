import { z } from 'zod'

export const workspaceOrigin = 'http://localhost:3000'
export const workspaceRoles = ['admin', 'support', 'content-manager'] as const
export type WorkspaceRole = (typeof workspaceRoles)[number]

const group = z.email().toLowerCase().endsWith('@findmydoc.eu')
const config = z
  .object({
    clientId: z.string().regex(/^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/),
    groups: z.strictObject({ admin: group, support: group, 'content-manager': group }),
    serviceAccount: z.string().regex(/^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/),
    audience: z
      .string()
      .regex(
        /^\/\/iam\.googleapis\.com\/projects\/\d+\/locations\/global\/workloadIdentityPools\/[\w-]+\/providers\/[\w-]+$/,
      ),
    authOrigin: z.string().regex(/^https:\/\/[a-z0-9-]+\.supabase\.co$/),
  })
  .refine((value) => new Set(Object.values(value.groups)).size === workspaceRoles.length)

export type WorkspaceConfiguration = z.infer<typeof config>

export function workspaceRuntime() {
  return (
    process.env.VERCEL_ENV === 'development' &&
    process.env.DEPLOYMENT_ENVIRONMENT === 'development' &&
    (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV ?? 'development') === 'development' &&
    (process.env.NEXT_PUBLIC_VERCEL_ENV ?? 'development') === 'development' &&
    process.env.NEXT_PUBLIC_SERVER_URL === workspaceOrigin
  )
}

export function workspaceConfiguration(): WorkspaceConfiguration | null {
  if (!workspaceRuntime() || !process.env.VERCEL_OIDC_TOKEN || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null
  const result = config.safeParse({
    clientId: process.env.GOOGLE_WORKSPACE_CLIENT_ID,
    groups: {
      admin: process.env.GOOGLE_WORKSPACE_ADMIN_GROUP,
      support: process.env.GOOGLE_WORKSPACE_SUPPORT_GROUP,
      'content-manager': process.env.GOOGLE_WORKSPACE_CONTENT_MANAGER_GROUP,
    },
    serviceAccount: process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT,
    audience: process.env.GOOGLE_WORKLOAD_IDENTITY_AUDIENCE,
    authOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL,
  })
  return result.success ? result.data : null
}
