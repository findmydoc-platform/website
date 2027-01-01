import { createHash, randomUUID } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { vi } from 'vitest'

export const workspaceOrigin = 'http://localhost:3000'
export const previewOrigin = 'https://preview.findmydoc.eu'
export const productionOrigin = 'https://findmydoc.eu'
export const productionRelease = {
  origin: productionOrigin,
  deployment: 'dpl_offlineproduction',
  commit: 'a'.repeat(40),
  version: 'v1.0.0',
  authOrigin: 'https://offline.supabase.co',
} as const
export const workspaceClient = '555555555555-offline.apps.googleusercontent.com'
const roleGroups = {
  admin: 'offline-admin@findmydoc.eu',
  support: 'offline-support@findmydoc.eu',
  'content-manager': 'offline-content@findmydoc.eu',
}
const authOrigin = 'https://offline.supabase.co'
export const productionWorkspace = {
  authOrigin,
  clientId: workspaceClient,
  groups: roleGroups,
  serviceAccount: 'reader@offline-project.iam.gserviceaccount.com',
  audience:
    '//iam.googleapis.com/projects/555555555555/locations/global/workloadIdentityPools/offline/providers/offline',
}
const issuer = 'https://accounts.google.com'
const keyPair = generateKeyPair('RS256')

export async function workspaceProvider(
  subject: string,
  email: string,
  target: 'development' | 'preview' | 'production' = 'development',
) {
  const keys = await keyPair
  const publicKey = { ...(await exportJWK(keys.publicKey)), alg: 'RS256', use: 'sig', kid: 'offline-google' }
  const googleId = '104801111222233334444'
  const sessionId = randomUUID()
  const secondSession = randomUUID()
  const metadata: Record<string, unknown> = { user_type: 'platform', provider: 'email', providers: ['email', 'google'] }
  const user = {
    id: subject,
    email,
    email_confirmed_at: new Date().toISOString(),
    app_metadata: metadata,
    user_metadata: {},
    identities: [
      {
        user_id: subject,
        identity_id: randomUUID(),
        provider: 'google',
        id: googleId,
        identity_data: { sub: googleId, email, email_verified: true },
      },
    ],
  }
  const signingKey = crypto.getRandomValues(new Uint8Array(32))
  let tokenVersion = 0
  const accessToken = async (id = sessionId, method = 'oauth', userId = subject) =>
    new SignJWT({
      aud: 'authenticated',
      sub: userId,
      role: 'authenticated',
      session_id: id,
      jti: String(++tokenVersion),
      amr: [{ method, timestamp: Math.floor(Date.now() / 1000) }],
    })
      .setIssuer(authOrigin + '/auth/v1')
      .setIssuedAt()
      .setExpirationTime('1h')
      .setProtectedHeader({ alg: 'HS256' })
      .sign(signingKey)
  const deployment = target === 'production' ? productionRelease.deployment : 'dpl_offlinepreview'
  const preview = target === 'preview'
  const hosted = target !== 'development'
  const origin = preview ? previewOrigin : hosted ? productionOrigin : workspaceOrigin
  const workloadIdentity = () =>
    new SignJWT({ environment: target, ...(hosted ? { deployment_id: deployment } : {}) })
      .setExpirationTime('10m')
      .setProtectedHeader({ alg: 'HS256' })
      .sign(signingKey)
  let oidc = await workloadIdentity()
  async function rotateWorkloadIdentity() {
    oidc = await workloadIdentity()
    if (!hosted) vi.stubEnv('VERCEL_OIDC_TOKEN', oidc)
    return oidc
  }
  const google = async (nonce: string, overrides: Record<string, unknown> = {}) =>
    new SignJWT({
      sub: googleId,
      email,
      email_verified: true,
      hd: 'findmydoc.eu',
      nonce,
      iss: issuer,
      aud: workspaceClient,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 300,
      ...overrides,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'offline-google' })
      .sign(keys.privateKey)
  const direct = { id: googleId, type: 'USER', status: 'ACTIVE' }
  const groups = new Map<string, unknown>([
    [roleGroups.admin, { kind: 'admin#directory#members', etag: 'first', members: [direct] }],
    [roleGroups.support, { kind: 'admin#directory#members', etag: 'empty' }],
    [roleGroups['content-manager'], { kind: 'admin#directory#members', etag: 'empty-array', members: [] }],
  ])
  const account = { id: googleId, primaryEmail: email, suspended: false, archived: false }
  const calls = { users: 0, directory: 0, credentials: 0, login: 0, revocations: 0, updates: 0, unexpected: 0 }
  const allowedTokens = new Set<string>()
  const session = async (id = sessionId, method = 'oauth') => {
    const token = await accessToken(id, method)
    allowedTokens.add(token)
    return token
  }
  const auth = { idToken: '', user, method: 'oauth', lastToken: '', sessions: new Map<string, typeof sessionId>() }
  const aliases = new Map<string, { id: string; password: string; kind: 'platform' | 'patient' }>()
  const passwordSessions = new Map<string, typeof user>()
  function registerAlias(address: string, id: string, kind: 'platform' | 'patient') {
    const password = randomUUID()
    aliases.set(address, { id, password, kind })
    return { email: address, password, allowedUserTypes: [kind] }
  }
  const transport = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init)
    const url = new URL(req.url)
    if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [publicKey] })
    if (url.origin === authOrigin) {
      if (url.pathname === '/auth/v1/admin/users/' + subject && req.method === 'PUT') {
        calls.updates++
        const changes = await req.json()
        if (
          req.headers.get('authorization') !== 'Bearer offline-admin-only' ||
          JSON.stringify(changes) !== JSON.stringify({ app_metadata: { user_type: 'platform' } })
        )
          return new Response(null, { status: 403 })
        Object.assign(auth.user.app_metadata, changes.app_metadata)
        return Response.json(auth.user)
      }
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
        const request = await req.json()
        const alias = aliases.get(request.email)
        if (!alias || alias.password !== request.password)
          return Response.json({ code: 'invalid_credentials', message: 'Rejected' }, { status: 400 })
        const token = await accessToken(randomUUID(), 'password', alias.id)
        const current = {
          ...user,
          id: alias.id,
          email: request.email,
          identities: [],
          app_metadata: { user_type: alias.kind, provider: 'email', providers: ['email'] },
        }
        passwordSessions.set(token, current)
        return Response.json({
          access_token: token,
          refresh_token: randomUUID(),
          token_type: 'bearer',
          expires_in: 3600,
          user: current,
        })
      }
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'id_token') {
        const request = await req.json()
        calls.login++
        const requestedSession = auth.sessions.get(request.id_token)
        if (
          request.provider !== 'google' ||
          (!requestedSession && request.id_token !== auth.idToken) ||
          typeof request.nonce !== 'string'
        )
          return new Response(null, { status: 400 })
        const claims = JSON.parse(Buffer.from(request.id_token.split('.')[1], 'base64url').toString('utf8'))
        if (createHash('sha256').update(request.nonce).digest('hex') !== claims.nonce)
          return new Response(null, { status: 400 })
        auth.lastToken = await session(requestedSession ?? sessionId, auth.method)
        return Response.json({
          access_token: auth.lastToken,
          refresh_token: 'offline-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: auth.user,
        })
      }
      if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
        calls.users++
        const token = req.headers.get('authorization')?.replace(/^Bearer /, '')
        if (token && passwordSessions.has(token)) return Response.json(passwordSessions.get(token))
        return token && allowedTokens.has(token)
          ? Response.json(auth.user)
          : Response.json({ code: 'bad_jwt' }, { status: 401 })
      }
      if (url.pathname === '/auth/v1/logout' && req.method === 'POST') {
        req.signal.throwIfAborted()
        const token = req.headers.get('authorization')?.replace(/^Bearer /, '')
        if (token && url.searchParams.get('scope') === 'global' && passwordSessions.delete(token))
          return new Response(null, { status: 204 })
        if (token && url.searchParams.get('scope') === 'local' && passwordSessions.delete(token)) {
          calls.revocations++
          return new Response(null, { status: 204 })
        }
        if (!token || !allowedTokens.has(token) || url.searchParams.get('scope') !== 'local')
          return new Response(null, { status: 403 })
        calls.revocations++
        return new Response(null, { status: 204 })
      }
    }
    if (url.href === 'https://sts.googleapis.com/v1/token') {
      calls.credentials++
      const body = await req.json()
      if (body.subject_token !== oidc) return new Response(null, { status: 403 })
      return Response.json({ access_token: 'federated', token_type: 'Bearer', expires_in: 600 })
    }
    if (url.origin === 'https://iamcredentials.googleapis.com' && url.pathname.endsWith(':generateAccessToken')) {
      calls.credentials++
      if (req.headers.get('authorization') !== 'Bearer federated') return new Response(null, { status: 403 })
      return Response.json({ accessToken: 'reader', expireTime: new Date(Date.now() + 600000).toISOString() })
    }
    if (url.origin === 'https://admin.googleapis.com' && req.headers.get('authorization') === 'Bearer reader') {
      calls.directory++
      const path = decodeURIComponent(url.pathname)
      if (path.endsWith('/users/' + googleId)) return Response.json(account)
      for (const [group, page] of groups) {
        if (
          path.endsWith('/groups/' + group + '/members') &&
          url.searchParams.get('includeDerivedMembership') === 'false'
        )
          return Response.json(page)
        if (path.endsWith('/groups/' + group + '/hasMember/' + googleId)) return Response.json({ isMember: false })
      }
    }
    calls.unexpected++
    return new Response(null, { status: 500 })
  }
  function install() {
    for (const [name, value] of Object.entries({
      VERCEL: hosted ? '1' : undefined,
      VERCEL_ENV: target,
      VERCEL_TARGET_ENV: target,
      VERCEL_DEPLOYMENT_ID: hosted ? deployment : undefined,
      DEPLOYMENT_COMMIT_SHA: target === 'production' ? productionRelease.commit : undefined,
      RELEASE_VERSION: target === 'production' ? productionRelease.version : undefined,
      GOOGLE_WORKSPACE_PREVIEW_ENABLED: preview ? 'true' : undefined,
      NEXT_PUBLIC_DEPLOYMENT_ENV: target,
      NEXT_PUBLIC_VERCEL_ENV: target,
      DEPLOYMENT_ENVIRONMENT: target,
      NEXT_PUBLIC_SERVER_URL: origin,
      NEXT_PUBLIC_SUPABASE_URL: authOrigin,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'offline-only',
      SUPABASE_SERVICE_ROLE_KEY: 'offline-admin-only',
      VERCEL_OIDC_TOKEN: hosted ? undefined : oidc,
      GOOGLE_WORKSPACE_CLIENT_ID: workspaceClient,
      GOOGLE_WORKSPACE_ADMIN_GROUP: roleGroups.admin,
      GOOGLE_WORKSPACE_SUPPORT_GROUP: roleGroups.support,
      GOOGLE_WORKSPACE_CONTENT_MANAGER_GROUP: roleGroups['content-manager'],
      GOOGLE_WORKSPACE_SERVICE_ACCOUNT: 'reader@offline-project.iam.gserviceaccount.com',
      GOOGLE_WORKLOAD_IDENTITY_AUDIENCE:
        '//iam.googleapis.com/projects/555555555555/locations/global/workloadIdentityPools/offline/providers/offline',
    }))
      vi.stubEnv(name, value)
    vi.stubGlobal('fetch', transport)
  }
  return {
    origin,
    get oidc() {
      return oidc
    },
    rotateWorkloadIdentity,
    googleId,
    sessionId,
    secondSession,
    auth,
    registerAlias,
    google,
    install,
    calls,
    session,
    account,
    groups,
    roleGroups,
    direct,
  }
}
