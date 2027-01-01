import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { staffLoginMethods, staffPasswordAllowed } from '@/auth/workspace/staffPolicy'
import { resolveClientRuntimeEnvironment, resolveServerRuntimeEnvironment } from '@/features/runtimePolicy'
import { resolveHoldingMode } from '@/features/temporaryLandingMode/resolver'
import { resolvePublicDiscoveryAccessForRequest } from '@/features/publicDiscovery/access'
import { createPostHogHoldingEvaluationContext } from '@/posthog/api'
import { applyE2ERuntimeDefaults, TEMPORARY_LANDING_E2E_RUNTIME_POLICY } from '../../../scripts/test-env.mjs'

const buildTemporaryLandingEnv = (): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'development',
    PAYLOAD_SECRET: '',
    DATABASE_URI: '',
    NEXT_PUBLIC_SERVER_URL: '',
    CLINIC_DASHBOARD_URL: '',
    VERCEL_PROJECT_PRODUCTION_URL: '',
  }
  env.E2E_RUNTIME_POLICY = TEMPORARY_LANDING_E2E_RUNTIME_POLICY
  env.NEXT_PUBLIC_POSTHOG_HOST = 'https://posthog.example.test'
  env.NEXT_PUBLIC_POSTHOG_KEY = 'posthog-test-key'
  env.POSTHOG_FEATURE_FLAGS_SECURE_API_KEY = 'posthog-test-feature-flags-key'
  env.S3_TEST_ENDPOINT = 'http://localhost:9091'
  return env
}

describe('E2E runtime defaults', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('keeps test authentication and local storage for the temporary landing regression lane', async () => {
    const env = buildTemporaryLandingEnv()

    const result = applyE2ERuntimeDefaults(env)

    expect(result.baseUrl).toBe('http://localhost:3100')
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value)
    for (const key of ['VERCEL', 'VERCEL_DEPLOYMENT_ID', 'RELEASE_VERSION']) vi.stubEnv(key, undefined)
    const request = new Headers({ host: new URL(result.baseUrl).host })
    const payload = { find: vi.fn() } as unknown as import('payload').Payload
    expect(await staffLoginMethods(payload, request)).toEqual({ password: true, google: null })
    expect(await staffPasswordAllowed(payload, request)).toBe(true)
    expect(await staffPasswordAllowed(payload, new Headers({ host: 'findmydoc.eu' }))).toBe(false)
    expect(payload.find).not.toHaveBeenCalled()
    expect(resolveServerRuntimeEnvironment(env)).toBe('test')
    expect(resolveClientRuntimeEnvironment(env)).toBe('test')
    expect(env).toMatchObject({
      DEPLOYMENT_ENVIRONMENT: 'test',
      NEXT_PUBLIC_DEPLOYMENT_ENV: 'test',
      VERCEL_ENV: 'test',
      NEXT_PUBLIC_VERCEL_ENV: 'test',
      NEXT_PUBLIC_SERVER_URL: 'http://localhost:3100',
      S3_ACCESS_KEY_ID: 's3mock-access-key',
      S3_BUCKET: 'findmydoc-test',
      S3_ENDPOINT: 'http://localhost:9091',
      S3_REGION: 'us-east-1',
      S3_SECRET_ACCESS_KEY: 's3mock-secret-key',
    })
    expect(env.PUBLIC_SITE_FALLBACK_MODE).toBeUndefined()
  })

  it('defaults regular E2E runs to full public-site mode', () => {
    const env: NodeJS.ProcessEnv = { ...process.env }
    delete env.E2E_RUNTIME_POLICY
    delete env.PUBLIC_SITE_FALLBACK_MODE

    applyE2ERuntimeDefaults(env)

    expect(env.PUBLIC_SITE_FALLBACK_MODE).toBe('full')
  })

  it.each([
    { CI: undefined, environment: 'test' },
    { CI: 'true', environment: 'ci' },
  ])('uses $environment signing keys for the local E2E server', ({ CI, environment }) => {
    const env: NodeJS.ProcessEnv = { ...process.env, CI }
    delete env.PLAYWRIGHT_BASE_URL
    delete env.E2E_RUNTIME_POLICY
    delete env.AUTH_RECOVERY_CORRELATION_KEYS_JSON
    delete env.AUTH_VERIFICATION_CORRELATION_KEYS_JSON

    applyE2ERuntimeDefaults(env)

    expect(JSON.parse(env.AUTH_RECOVERY_CORRELATION_KEYS_JSON ?? '{}').environment).toBe(environment)
    expect(JSON.parse(env.AUTH_VERIFICATION_CORRELATION_KEYS_JSON ?? '{}').environment).toBe(environment)
  })

  it('preserves an explicit public-site fallback for regular E2E runs', () => {
    const env: NodeJS.ProcessEnv = { ...process.env }
    env.PUBLIC_SITE_FALLBACK_MODE = 'holding'
    delete env.E2E_RUNTIME_POLICY

    applyE2ERuntimeDefaults(env)

    expect(env.PUBLIC_SITE_FALLBACK_MODE).toBe('holding')
  })

  it('overrides inherited Vercel preview values for the temporary landing regression lane', () => {
    const env = buildTemporaryLandingEnv()
    env.VERCEL_ENV = 'preview'
    env.NEXT_PUBLIC_VERCEL_ENV = 'preview'

    applyE2ERuntimeDefaults(env)

    expect(env).toMatchObject({
      VERCEL_ENV: 'test',
      NEXT_PUBLIC_VERCEL_ENV: 'test',
    })
  })

  it('requires PostHog local evaluation for the localhost-only temporary landing target', () => {
    const env = buildTemporaryLandingEnv()
    env.POSTHOG_FEATURE_FLAGS_SECURE_API_KEY = ''

    expect(() => applyE2ERuntimeDefaults(env)).toThrow(
      'Temporary landing E2E policy requires PostHog local evaluation: POSTHOG_FEATURE_FLAGS_SECURE_API_KEY',
    )
  })

  it.each([
    ['PLAYWRIGHT_BASE_URL', 'http://127.0.0.1:3100'],
    ['PLAYWRIGHT_BASE_URL', 'http://localhost:3100'],
    ['PLAYWRIGHT_BASE_URL', 'https://preview.findmydoc.eu'],
    ['PLAYWRIGHT_BASE_URL', 'https://findmydoc.eu'],
    ['VERCEL', '1'],
    ['VERCEL_DEPLOYMENT_ID', 'dpl_elsewhere'],
    ['RELEASE_VERSION', 'v1.0.0'],
  ])('refuses an external or hosted temporary landing target with %s=%s', (key, value) => {
    const env = buildTemporaryLandingEnv()
    env[key] = value

    expect(() => applyE2ERuntimeDefaults(env)).toThrow('Temporary landing E2E policy requires the local test server.')
  })
})

const evaluate = vi.hoisted(() => vi.fn())
vi.mock('@/posthog/api', async (load) => ({
  ...(await load<typeof import('@/posthog/api')>()),
  evaluatePostHogFlags: evaluate,
}))

function localServer() {
  const env = buildTemporaryLandingEnv()
  env.PUBLIC_SITE_FALLBACK_MODE = 'full'
  env.E2E_PORT = '3199'
  const { baseUrl, port } = applyE2ERuntimeDefaults(env)
  return { ...env, PORT: String(port), HOSTNAME: 'localhost', NEXT_PUBLIC_SERVER_URL: baseUrl }
}

beforeEach(() => {
  evaluate.mockReset().mockImplementation((_actor, _keys, { context }) => ({
    getEvaluation: () => ({ status: 'evaluated', value: context.feature_flag_environment === 'production' }),
  }))
})

it('projects only the local Holding decision and public discovery onto the production flag condition', async () => {
  const env = localServer()
  const url = new URL('/about', env.NEXT_PUBLIC_SERVER_URL)
  const ordinaryContext = () => createPostHogHoldingEvaluationContext({ url, env })
  expect(ordinaryContext().feature_flag_environment).toBe('test')
  expect(await resolveHoldingMode(url, env)).toEqual({ mode: 'holding', source: 'posthog' })
  expect(evaluate).toHaveBeenCalledWith(expect.anything(), ['temporary-landing-mode'], {
    context: expect.objectContaining({ feature_flag_site_host: 'localhost', feature_flag_environment: 'production' }),
  })
  const discovery = new Request(new URL('/posts-sitemap.xml', url))
  expect(await resolvePublicDiscoveryAccessForRequest(discovery, env)).toEqual({
    allowed: true,
    temporaryLandingMode: true,
  })
  expect(ordinaryContext().feature_flag_environment).toBe('test')
  evaluate.mockResolvedValueOnce({ getEvaluation: () => ({ status: 'evaluated', value: false }) })
  expect(await resolveHoldingMode(url, env)).toEqual({ mode: 'full', source: 'posthog' })
})

it.each([
  ['E2E_RUNTIME_POLICY', undefined],
  ['DEPLOYMENT_ENVIRONMENT', 'development'],
  ['NEXT_PUBLIC_DEPLOYMENT_ENV', 'preview'],
  ['VERCEL_ENV', 'development'],
  ['NEXT_PUBLIC_VERCEL_ENV', 'production'],
  ['VERCEL_TARGET_ENV', 'preview'],
  ['NODE_ENV', 'production'],
  ['HOSTNAME', 'elsewhere'],
  ['PORT', '3198'],
  ['VERCEL', '1'],
  ['VERCEL_DEPLOYMENT_ID', 'dpl_elsewhere'],
  ['RELEASE_VERSION', 'v1.0.0'],
  ['PLAYWRIGHT_BASE_URL', 'http://localhost:3199'],
  ['NEXT_PUBLIC_SERVER_URL', 'https://preview.findmydoc.eu'],
] as const)('keeps ordinary flag evaluation when the local server changes %s', async (key, value) => {
  const env = { ...localServer(), [key]: value }
  const url = new URL('http://localhost:3199/about')
  expect(await resolveHoldingMode(url, env)).toEqual({ mode: 'full', source: 'posthog' })
})

it.each([
  'https://findmydoc.eu',
  'https://preview.findmydoc.eu',
  'https://branch.vercel.app',
  'http://localhost:3200',
  'http://localhost.example.test:3199',
])('never projects a request from a different origin %s', async (origin) => {
  expect(await resolveHoldingMode(new URL(origin), localServer())).toEqual({ mode: 'full', source: 'posthog' })
})
