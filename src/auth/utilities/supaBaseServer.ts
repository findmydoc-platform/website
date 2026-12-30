import { clearAuthCookiesAtScopes, createServerClient, type CookieOptions } from '@supabase/ssr'
import { cookies } from 'next/headers.js'

const getSupabaseConfig = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!url) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not defined')
  }
  if (!key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_ANON_KEY is not defined')
  }

  return { url, key }
}

export async function createClient(signal?: AbortSignal) {
  const { url, key } = getSupabaseConfig()
  const cookieStore = await cookies()
  return createServerClient(url, key, {
    ...(signal ? { global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', signal }) } } : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
        } catch {}
      },
    },
  })
}

export async function clearLocalAuthSession() {
  const { url } = getSupabaseConfig()
  const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
  const store = await cookies()
  await clearAuthCookiesAtScopes({
    storageKey,
    getAll: () => store.getAll(),
    setAll: (values) => {
      values.forEach(({ name, value, options }) => store.set(name, value, options))
    },
    scopes: [{ path: '/' }],
  })
}

export async function signOutRecoverySession(accessToken: string, signal?: AbortSignal) {
  const admin = await createAdminClient(signal)
  return admin.auth.admin.signOut(accessToken, 'global')
}

export function createVerificationClient(signal?: AbortSignal) {
  return createPendingSessionClient([], signal)
}

export async function revokePendingSession(accessToken: string) {
  const { auth } = createVerificationClient(AbortSignal.timeout(6000))
  const { error } = await auth.admin.signOut(accessToken, 'local')
  if (error) throw new Error('Pending session revocation failed')
}

export async function createCodeExchangeClient() {
  const store = await cookies()
  return createPendingSessionClient(store.getAll())
}

function createPendingSessionClient(incoming: { name: string; value: string }[], signal?: AbortSignal) {
  const { url, key } = getSupabaseConfig()
  const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
  const verifier = `${storageKey}-code-verifier`
  let pendingCookies: { name: string; value: string; options: CookieOptions }[] = []
  const client = createServerClient(url, key, {
    global: {
      fetch: (input, init) =>
        fetch(input, { ...init, cache: 'no-store', redirect: 'error', ...(signal ? { signal } : {}) }),
    },
    cookieOptions: { name: storageKey },
    cookies: {
      getAll: () =>
        incoming.filter(
          ({ name }) => name === verifier || (name.startsWith(verifier) && /^\.\d+$/.test(name.slice(verifier.length))),
        ),
      setAll: (values) => {
        pendingCookies = values
      },
    },
  })
  return {
    auth: client.auth,
    async commitSession() {
      if (!pendingCookies.length) return false
      const store = await cookies()
      await clearAuthCookiesAtScopes({
        storageKey,
        getAll: () => store.getAll(),
        setAll: (values) => {
          values.forEach(({ name, value, options }) => store.set(name, value, options))
        },
        scopes: [{ path: '/' }],
      })
      pendingCookies.forEach(({ name, value, options }) => store.set(name, value, options))
      pendingCookies = []
      return true
    },
  }
}

export async function createAdminClient(signal?: AbortSignal) {
  const { url } = getSupabaseConfig()
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (!serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not defined')
  }

  return createServerClient(url, serviceRoleKey, {
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store', ...(signal ? { signal } : {}) }) },
    cookies: {
      getAll() {
        return []
      },
      setAll() {},
    },
  })
}
