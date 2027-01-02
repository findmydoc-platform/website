import { z } from 'zod'

const origins = {
  development: 'http://localhost:3000',
  preview: 'https://preview.findmydoc.eu',
  production: 'https://findmydoc.eu',
} as const
export const workspaceRoles = ['admin', 'support', 'content-manager'] as const
export type WorkspaceRole = (typeof workspaceRoles)[number]

const group = z.email().toLowerCase().endsWith('@findmydoc.eu')
export const workspaceSettings = z
  .strictObject({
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

export type WorkspaceConfiguration = z.infer<typeof workspaceSettings> &
  NonNullable<ReturnType<typeof workspaceRuntime>>

export function workspaceRuntime() {
  const environment = process.env.VERCEL_ENV
  if (environment !== 'development' && environment !== 'preview' && environment !== 'production') return null
  const origin = origins[environment]
  if (
    process.env.DEPLOYMENT_ENVIRONMENT !== environment ||
    (process.env.NEXT_PUBLIC_DEPLOYMENT_ENV ?? environment) !== environment ||
    (process.env.NEXT_PUBLIC_VERCEL_ENV ?? environment) !== environment ||
    (process.env.VERCEL_TARGET_ENV ?? environment) !== environment ||
    process.env.NEXT_PUBLIC_SERVER_URL !== origin
  )
    return null
  if (environment !== 'production' && process.env.RELEASE_VERSION !== undefined) return null
  if (environment === 'development') {
    if (process.env.VERCEL === '1' || process.env.VERCEL_DEPLOYMENT_ID) return null
  } else if (process.env.VERCEL !== '1' || !process.env.VERCEL_DEPLOYMENT_ID) return null
  if (environment === 'preview' && process.env.GOOGLE_WORKSPACE_PREVIEW_ENABLED !== 'true') return null
  return { environment, origin } as const
}

export function workspaceConfiguration(headers?: Headers): WorkspaceConfiguration | null {
  const target = workspaceRuntime()
  if (!target || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null
  if (target.environment === 'development' && !process.env.VERCEL_OIDC_TOKEN) return null
  if (headers?.get('host') !== new URL(target.origin).host) return null
  const result = workspaceSettings.safeParse({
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
  return result.success ? { ...target, ...result.data } : null
}
