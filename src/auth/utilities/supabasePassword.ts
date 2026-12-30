import { createClient, type User } from '@supabase/supabase-js'
import { z } from 'zod'

function configuration() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('Supabase Auth unavailable.')
  return { url, key }
}

export async function verifySupabaseUser(accessToken: string): Promise<User | null> {
  const { url, key } = configuration()
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(10_000) }),
    },
  })
  const { data, error } = await client.auth.getUser(accessToken)
  if (error) {
    if (error.status && [400, 401, 403, 404].includes(error.status)) return null
    throw new Error('Supabase Auth unavailable.')
  }
  return data.user
}

export async function updateSupabasePassword(accessToken: string, password: string) {
  const { url, key } = configuration()
  const response = await fetch(new URL('/auth/v1/user', url), {
    method: 'PUT',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'X-Supabase-Api-Version': '2024-01-01',
    },
    body: JSON.stringify({ password }),
  })
  const body: unknown = await response.json()
  if (!response.ok) {
    const field = z.string().optional().catch(undefined)
    const detail = z.object({ code: field, error_code: field }).safeParse(body)
    const current = detail.data?.code
    const legacy = detail.data?.error_code
    const version = z.iso.date().safeParse(response.headers.get('X-Supabase-Api-Version'))
    return {
      data: { user: null },
      error: {
        status: response.status,
        code: version.success && version.data >= '2024-01-01' ? (current ?? legacy) : (legacy ?? current),
      },
    }
  }
  const identity = z.object({ id: z.uuid() }).safeParse(body)
  if (!identity.success) throw new Error('Supabase Auth unavailable.')
  return { data: { user: identity.data }, error: null }
}

export async function authenticateSupabasePassword(email: string, password: string) {
  const { url, key } = configuration()
  const response = await fetch(new URL('/auth/v1/token?grant_type=password', url), {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  })
  const body: unknown = await response.json()
  const session = z
    .object({ access_token: z.string().min(1).max(8192), user: z.object({ id: z.uuid() }) })
    .safeParse(body)
  if (!response.ok || !session.success) throw new Error('Supabase Auth unavailable.')
  return { accessToken: session.data.access_token, subject: session.data.user.id }
}
