import type { PayloadRequest } from 'payload'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const configMocks = vi.hoisted(() => ({
  postgresAdapter: vi.fn((options: unknown) => ({
    init: vi.fn(),
    name: 'postgres',
    options,
  })),
}))

vi.mock('@payloadcms/db-postgres', () => ({
  postgresAdapter: configMocks.postgresAdapter,
}))

vi.mock('payload', async (importOriginal) => {
  const actual = await importOriginal<typeof import('payload')>()
  return {
    ...actual,
    buildConfig: vi.fn((config: unknown) => config),
  }
})

describe('Payload database configuration', () => {
  beforeEach(() => {
    vi.resetModules()
    configMocks.postgresAdapter.mockClear()
    vi.stubEnv('DATABASE_URI', 'postgresql://runtime.example.test:6543/postgres')
    vi.stubEnv('S3_ACCESS_KEY_ID', 'online-access-key')
    vi.stubEnv('S3_BUCKET', 'findmydoc-preview-test')
    vi.stubEnv('S3_ENDPOINT', 'https://s3.example.test')
    vi.stubEnv('S3_REGION', 'eu-central-1')
    vi.stubEnv('S3_SECRET_ACCESS_KEY', 'online-secret-key')
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('VERCEL_ENV', 'preview')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('exposes the bounded runtime pool and database availability hook to Payload', async () => {
    const { default: config } = await import('@/payload.config')

    expect(configMocks.postgresAdapter).toHaveBeenCalledWith(
      expect.objectContaining({
        pool: {
          connectionString: 'postgresql://runtime.example.test:6543/postgres',
          connectionTimeoutMillis: 3_000,
          idleTimeoutMillis: 10_000,
          max: 4,
        },
      }),
    )
    const req = Object.assign(new Request('https://example.test/api/posts'), {
      payload: { logger: { error: vi.fn() } },
      responseHeaders: new Headers(),
    }) as unknown as PayloadRequest
    const [afterError] = (await config).hooks?.afterError ?? []
    const result = await afterError?.({
      context: {},
      error: Object.assign(new Error('remaining connection slots'), { code: '53300' }),
      req,
    })

    expect(result).toMatchObject({ status: 503 })
    expect(req.responseHeaders?.get('cache-control')).toBe('private, no-store')
    expect(req.responseHeaders?.get('vary')).toBe('Authorization')
  })
})
