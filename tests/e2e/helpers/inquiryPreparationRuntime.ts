import { execFileSync, spawn } from 'node:child_process'
import { createServer, type Server } from 'node:https'
import { mkdirSync, createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from '@playwright/test'
import { SignJWT } from 'jose'
import { syntheticSessionClaims } from '../../fixtures/supabaseSession'
import { loadLocalAndTestEnv } from '../../../scripts/test-env.mjs'
import {
  deriveDatabaseConfig,
  isLocalTestS3Endpoint,
  setupTestDatabase,
  teardownTestDatabase,
} from '../../../scripts/test-database-harness.mjs'

type SyntheticUser = {
  id: string
  email: string
  app_metadata: { user_type: string }
  user_metadata: Record<string, string>
  aud: string
  created_at: string
  email_confirmed_at?: string
}

export function registerInquiryPreparationRuntime({
  origin,
  artifacts,
  clinicCount = 1,
  templateKind = 'baseline',
  setupTimeoutMs = 180_000,
  readinessPath = '/register/patient',
}: {
  origin: string
  artifacts: string
  clinicCount?: number
  templateKind?: 'empty' | 'baseline'
  setupTimeoutMs?: number
  readinessPath?: string
}) {
  const users = new Map<string, SyntheticUser>()
  const sessions = new Map<string, SyntheticUser>()
  const confirmationLinks = new Map<string, string>()
  const providerRequests: string[] = []
  let auth: Server
  let certificateDirectory: string | undefined
  let certificate: string | undefined
  let stopNext: (() => Promise<void>) | undefined
  const clinics: Array<{ id: number; slug: string; name: string; doctorId: number | string }> = []
  let identityPause: { entered: () => void; released: Promise<void> } | undefined
  const tokenHash = 'b'.repeat(56)
  const sanitizedLog = () =>
    new Transform({
      transform(chunk, _encoding, callback) {
        callback(null, String(chunk).replace(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+/g, 'http://localhost:3000'))
      },
    })
  const signingKey = crypto.getRandomValues(new Uint8Array(32))
  function tokenFor(user: SyntheticUser, method = 'password') {
    return new SignJWT({
      ...syntheticSessionClaims(user.id, method, randomUUID()).data?.claims,
      email: user.email,
      app_metadata: user.app_metadata,
      user_metadata: user.user_metadata,
    })
      .setIssuer(process.env.NEXT_PUBLIC_SUPABASE_URL + '/auth/v1')
      .setIssuedAt()
      .setExpirationTime('1h')
      .setProtectedHeader({ alg: 'HS256' })
      .sign(signingKey)
  }

  async function fixtureCommand(command: string, id?: number | string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const child = spawn(
        'pnpm',
        ['exec', 'tsx', 'scripts/inquiry-preparation-browser-fixture.ts', command, ...(id ? [String(id)] : [])],
        {
          env: certificate ? { ...process.env, NODE_EXTRA_CA_CERTS: certificate } : process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      )
      child.stderr.pipe(sanitizedLog()).pipe(createWriteStream(`${artifacts}/fixture-runtime.log`, { flags: 'a' }))
      let output = ''
      child.stdout.on('data', (chunk) => {
        output += String(chunk)
      })
      child.once('error', reject)
      child.once('exit', (code) => {
        if (code !== 0) reject(new Error('Isolated browser fixture failed.'))
        else {
          try {
            resolve(JSON.parse(output.trim().split('\n').at(-1)!))
          } catch {
            reject(new Error('Invalid browser fixture result.'))
          }
        }
      })
    })
  }

  test.beforeAll(async () => {
    test.setTimeout(setupTimeoutMs)
    mkdirSync(artifacts, { recursive: true })
    writeFileSync(`${artifacts}/fixture-runtime.log`, '')
    loadLocalAndTestEnv()
    for (const key of Object.keys(process.env)) if (key.startsWith('LETTERMINT_')) delete process.env[key]
    Object.assign(process.env, {
      NODE_ENV: 'test',
      VERCEL_ENV: '',
      CI: 'false',
      DATABASE_URI: process.env.DATABASE_URI!,
      DEPLOYMENT_ENVIRONMENT: 'test',
      NEXT_PUBLIC_DEPLOYMENT_ENV: 'test',
      PUBLIC_SITE_FALLBACK_MODE: 'full',
      NEXT_PUBLIC_SERVER_URL: origin,
      NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:54321',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-preparation-anon',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic-preparation-admin',
      AUTH_VERIFICATION_CORRELATION_KEYS_JSON: JSON.stringify({
        environment: 'test',
        keys: [{ version: 'browser-v1', secret: 'synthetic-preparation-browser-verification-key' }],
      }),
    })
    if (process.env.FINDMYDOC_PLAYWRIGHT_PREPARED_DB === '1') {
      const database = deriveDatabaseConfig(process.env.DATABASE_URI)
      if (!database.isLocalTarget || !isLocalTestS3Endpoint())
        throw new Error('A prepared browser database must use local test services.')
      await fixtureCommand(templateKind === 'baseline' ? 'baseline' : 'verify-db')
    } else {
      await setupTestDatabase({ templateKind })
    }
    for (let index = 0; index < clinicCount; index++)
      clinics.push((await fixtureCommand('create', index + 1)) as (typeof clinics)[number])
    certificateDirectory = mkdtempSync(join(tmpdir(), 'inquiry-auth-'))
    certificate = join(certificateDirectory, 'localhost.pem')
    const keyFile = join(certificateDirectory, 'key.pem')
    execFileSync('openssl', [
      'req',
      '-x509',
      '-newkey',
      'ec',
      '-pkeyopt',
      'ec_paramgen_curve:prime256v1',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost',
      '-keyout',
      keyFile,
      '-out',
      certificate,
    ])
    const key = readFileSync(keyFile)
    rmSync(keyFile)
    auth = createServer({ key, cert: readFileSync(certificate) }, (request, response) => {
      void (async () => {
        const url = new URL(request.url!, origin)
        providerRequests.push(`${request.method} ${url.pathname}`)
        const chunks: Buffer[] = []
        for await (const chunk of request) chunks.push(Buffer.from(chunk))
        const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>) : {}
        let result: unknown
        if (request.method === 'POST' && url.pathname === '/auth/v1/token') {
          const user = [...users.values()].find((item) => item.email === body.email)
          if (!user?.email_confirmed_at || body.password !== 'SyntheticPatient123') {
            response.writeHead(400, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ msg: 'Invalid login credentials' }))
            return
          }
          const userToken = await tokenFor(user)
          sessions.set(userToken, user)
          result = {
            access_token: userToken,
            refresh_token: 'synthetic-browser-refresh',
            token_type: 'bearer',
            expires_in: 3600,
            user,
          }
        } else if (request.method === 'POST' && url.pathname === '/auth/v1/admin/users') {
          if ([...users.values()].some((item) => item.email === body.email)) {
            response.writeHead(422, { 'Content-Type': 'application/json' })
            response.end(JSON.stringify({ msg: 'User already registered' }))
            return
          }
          const user: SyntheticUser = {
            id: randomUUID(),
            email: String(body.email),
            app_metadata: { user_type: 'patient' },
            user_metadata: body.user_metadata as Record<string, string>,
            aud: 'authenticated',
            created_at: new Date().toISOString(),
          }
          users.set(user.id, user)
          result = user
        } else if (request.method === 'GET' && url.pathname.startsWith('/auth/v1/admin/users/'))
          result = users.get(url.pathname.split('/').at(-1)!)
        else if (request.method === 'GET' && url.pathname === '/auth/v1/admin/users')
          result = { users: [...users.values()], aud: 'authenticated', total: users.size }
        else if (request.method === 'POST' && url.pathname === '/auth/v1/admin/generate_link') {
          const user = [...users.values()].find((item) => item.email === body.email)!
          const link = new URL(String(body.redirect_to ?? url.searchParams.get('redirect_to')))
          link.searchParams.set('token_hash', tokenHash)
          link.searchParams.set('type', 'magiclink')
          confirmationLinks.set(user.email, `${origin}${link.pathname}${link.search}`)
          result = {
            ...user,
            hashed_token: tokenHash,
            verification_type: 'magiclink',
            action_link: link.toString(),
            redirect_to: link.toString(),
            email_otp: '123456',
          }
        } else if (request.method === 'POST' && url.pathname === '/auth/v1/verify') {
          const user = [...users.values()].find((item) => !item.email_confirmed_at)!
          user.email_confirmed_at = new Date().toISOString()
          const userToken = await tokenFor(user, 'magiclink')
          sessions.set(userToken, user)
          result = {
            access_token: userToken,
            refresh_token: 'synthetic-browser-refresh',
            token_type: 'bearer',
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user,
          }
        } else if (request.method === 'GET' && url.pathname === '/auth/v1/user') {
          const pause = identityPause
          identityPause = undefined
          if (pause) {
            pause.entered()
            await pause.released
          }
          result = sessions.get(request.headers.authorization?.replace(/^Bearer /, '') ?? '')
        } else if (request.method === 'POST' && url.pathname === '/auth/v1/logout') {
          sessions.delete(request.headers.authorization?.replace(/^Bearer /, '') ?? '')
          response.writeHead(204).end()
          return
        }
        response.writeHead(result ? 200 : 401, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify(result ?? { message: 'Invalid synthetic identity' }))
      })().catch(() => {
        response.writeHead(500)
        response.end('{}')
      })
    })
    await new Promise<void>((resolve, reject) => {
      auth.once('error', reject)
      auth.listen(0, 'localhost', resolve)
    })
    const address = auth.address()
    if (!address || typeof address === 'string') throw new Error('Synthetic provider did not bind.')
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://localhost:${address.port}`
    mkdirSync(artifacts, { recursive: true })
    const log = createWriteStream(`${artifacts}/runtime.log`)
    const nextCli = createRequire(import.meta.url).resolve('next/dist/bin/next')
    const ownsProcessGroup = process.platform !== 'win32'
    const next = spawn(process.execPath, [nextCli, 'dev', '--hostname', 'localhost', '--port', new URL(origin).port], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NODE_EXTRA_CA_CERTS: certificate,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --no-deprecation`.trim(),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: ownsProcessGroup,
    })
    const logOutput = sanitizedLog()
    next.stdout.pipe(logOutput, { end: false })
    next.stderr.pipe(logOutput, { end: false })
    logOutput.pipe(log)
    let spawnError: Error | undefined
    next.once('error', (error) => {
      spawnError = error
    })
    const closed = new Promise<true>((resolve) => {
      next.once('close', () => {
        logOutput.end()
        resolve(true)
      })
    })
    const waitForClose = (timeoutMs: number) => Promise.race([closed, delay(timeoutMs, false, { ref: false })])
    stopNext = async () => {
      next.kill('SIGTERM')
      if (await waitForClose(10_000)) return

      if (ownsProcessGroup && next.pid) {
        try {
          process.kill(-next.pid, 'SIGKILL')
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
        }
      } else {
        next.kill('SIGKILL')
      }

      if (!(await waitForClose(5_000))) throw new Error('Isolated Next server did not stop.')
    }

    for (let attempt = 0; attempt < 180; attempt++) {
      if (spawnError) throw new Error('Could not start the isolated Next server.', { cause: spawnError })
      if (next.exitCode !== null || next.signalCode !== null) throw new Error('Isolated Next server exited.')
      try {
        if ((await fetch(`${origin}${readinessPath}`)).status < 500) return
      } catch {}
      await delay(500)
    }
    throw new Error('Isolated Next server did not become ready.')
  })

  test.afterAll(async () => {
    try {
      await stopNext?.()
      if (auth) await new Promise<void>((resolve) => auth.close(() => resolve()))
      await teardownTestDatabase()
    } finally {
      if (certificateDirectory) rmSync(certificateDirectory, { recursive: true, force: true })
    }
  })

  return {
    clinics,
    fixtureCommand,
    confirmationLinks,
    providerRequests,
    pauseNextIdentityRead() {
      let entered!: () => void
      let release!: () => void
      const reached = new Promise<void>((resolve) => {
        entered = resolve
      })
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      identityPause = { entered, released }
      return { reached, release }
    },
    resetIdentities() {
      users.clear()
      sessions.clear()
    },
    async platformHeaders() {
      const id = randomUUID()
      const { email } = (await fixtureCommand('platform', id)) as { email: string }
      const user: SyntheticUser = {
        id,
        email,
        app_metadata: { user_type: 'platform' },
        user_metadata: { first_name: 'CMS', last_name: 'Editor' },
        aud: 'authenticated',
        created_at: new Date().toISOString(),
        email_confirmed_at: new Date().toISOString(),
      }
      const token = await tokenFor(user)
      users.set(id, user)
      sessions.set(token, user)
      return { Authorization: `Bearer ${token}` }
    },
    existingUser(email: string, verified = true, id = randomUUID()) {
      users.clear()
      sessions.clear()
      const user: SyntheticUser = {
        id,
        email,
        app_metadata: { user_type: 'patient' },
        user_metadata: { first_name: 'Current', last_name: 'Patient' },
        aud: 'authenticated',
        created_at: new Date().toISOString(),
        ...(verified ? { email_confirmed_at: new Date().toISOString() } : {}),
      }
      users.set(user.id, user)
    },
  }
}
