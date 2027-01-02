import { randomUUID } from 'node:crypto'
import { getPayload, handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import type { PlatformStaff } from '@/payload-types'
import { syntheticSessionClaims } from '../fixtures/supabaseSession'

const provider = vi.hoisted(() => ({ getUser: vi.fn(), getSession: vi.fn(), getClaims: vi.fn() }))
vi.mock('@/auth/utilities/supaBaseServer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/utilities/supaBaseServer')>()),
  createClient: async () => ({ auth: provider }),
}))

describe('Platform staff access through Supabase sessions', () => {
  let payload: Payload
  let admin: PlatformStaff
  const subject = randomUUID()
  const email = `staff-session-${subject}@findmydoc.eu`
  const passwordSession = randomUUID()
  const googleSession = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    admin = await payload.create({
      collection: 'platformStaff',
      context: { trustedPlatformStaffOps: true },
      data: { email, supabaseUserId: subject, firstName: 'Session', lastName: 'Admin', role: 'admin' },
      overrideAccess: true,
    })
    provider.getUser.mockResolvedValue({
      data: {
        user: {
          id: subject,
          email,
          app_metadata: { user_type: 'platform', provider: 'email', providers: ['email', 'google'] },
          identities: [{ provider: 'google', id: 'google-account' }],
        },
      },
      error: null,
    })
    provider.getClaims.mockImplementation(async (token: string) => {
      const password = token === 'password-session'
      return syntheticSessionClaims(
        subject,
        password ? 'password' : 'oauth',
        password ? passwordSession : googleSession,
      )
    })
  })

  afterAll(async () => {
    if (admin) await payload.delete({ collection: 'platformStaff', id: admin.id, overrideAccess: true })
  })

  it.each(['cookie', 'bearer'] as const)(
    'rejects an unapproved Google %s session at the Admin and REST boundaries',
    async (transport) => {
      provider.getSession.mockResolvedValue({
        data: { session: { access_token: transport === 'cookie' ? 'google-session' : 'password-session' } },
        error: null,
      })
      const headers = new Headers()
      if (transport === 'bearer') headers.set('Authorization', 'Bearer google-session')
      const { user } = await payload.auth({ headers })
      expect.soft(user).toBeNull()
      const response = await handleEndpoints({
        config,
        request: new Request(`https://payload-http-boundary.test/api/platformStaff/${admin.id}`, { headers }),
      })
      expect([401, 403, 404]).toContain(response.status)
      expect(await response.text()).not.toContain(email)
    },
  )

  it('keeps the existing password session and principal when the same account has a Google identity', async () => {
    provider.getSession.mockResolvedValue({ data: { session: { access_token: 'password-session' } }, error: null })
    const { user } = await payload.auth({ headers: new Headers() })
    expect(user).toMatchObject({ collection: 'platformStaff', id: admin.id, role: 'admin' })
    const response = await handleEndpoints({
      config,
      request: new Request(`https://payload-http-boundary.test/api/platformStaff/${admin.id}`, {
        headers: { Authorization: 'Bearer password-session' },
      }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ id: admin.id, role: 'admin' })
    const stored = await payload.findByID({ collection: 'platformStaff', id: admin.id, depth: 0, overrideAccess: true })
    expect(stored).toMatchObject({ id: admin.id, role: 'admin', supabaseUserId: subject })
  })

  it('denies a linked staff password session when a production release has no approved policy', async () => {
    try {
      vi.stubEnv('VERCEL', '1')
      vi.stubEnv('VERCEL_ENV', 'production')
      vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'production')
      vi.stubEnv('VERCEL_TARGET_ENV', 'production')
      vi.stubEnv('NEXT_PUBLIC_DEPLOYMENT_ENV', 'production')
      vi.stubEnv('NEXT_PUBLIC_VERCEL_ENV', 'production')
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://findmydoc.eu')
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://offline.supabase.co')
      vi.stubEnv('DEPLOYMENT_COMMIT_SHA', 'a'.repeat(40))
      vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_offline')
      vi.stubEnv('RELEASE_VERSION', 'v1.0.0')
      provider.getSession.mockResolvedValue({ data: { session: { access_token: 'password-session' } }, error: null })
      const headers = new Headers({ host: 'findmydoc.eu' })
      expect.soft((await payload.auth({ headers })).user).toBeNull()
      headers.set('authorization', 'Bearer password-session')
      const response = await handleEndpoints({
        config,
        request: new Request(`https://findmydoc.eu/api/platformStaff/${admin.id}`, { headers }),
      })
      expect([401, 403, 404]).toContain(response.status)
      expect(await response.text()).not.toContain(email)
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
