import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { closeDeliveryEdgeNetworkBoundary, deliveryEdgeNetworkGuard: networkGuard } = await vi.hoisted(
  () => import('../helpers/deliveryEdgeNetworkBoundary'),
)
import { createActivationFixture } from '../fixtures/transactionalEmailActivation'

const { configuration, registry } = createActivationFixture('preview', false, true)
vi.doMock('@/features/transactionalEmail/lettermintRegistry.json', () => ({ default: configuration.registry }))
vi.doMock('@/features/transactionalEmail/lettermintTargetLocks.json', () => ({ default: configuration.locks }))
vi.doMock('@/features/transactionalEmail/activationRegistry.json', () => ({ default: registry }))
const { POST } = await import('@/app/api/internal/transactional-email/preview-recipients/route')

const endpoint = 'https://preview.findmydoc.eu/api/internal/transactional-email/preview-recipients'
const secret = 'synthetic-preview-status-credential-for-tests' // pragma: allowlist secret
const deploymentId = 'dpl_previewA'
const recipient = 'recipient@example.test'
const other = 'other@example.test'
const saved = { recipients: [other], legacyDigests: [] }

function request(body: unknown = saved, headers: Record<string, string> = { authorization: `Bearer ${secret}` }) {
  return new Request(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_DEPLOYMENT_ID', deploymentId)
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('CI', 'false')
  vi.stubEnv('PREVIEW_EMAIL_STATUS_SECRET', secret)
  vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENTS', JSON.stringify([recipient]))
  for (const [key, value] of Object.entries(configuration.secrets.preview)) vi.stubEnv(key, value)
})

afterEach(() => {
  try {
    networkGuard.assertNoAttempts()
  } finally {
    vi.unstubAllEnvs()
    networkGuard.reinstall()
    networkGuard.resetAttempts()
  }
})
afterAll(closeDeliveryEdgeNetworkBoundary)

describe('Preview recipient status request', () => {
  it('rejects anonymous, session-only and scheduler requests before reading the body', async () => {
    vi.stubEnv('CRON_SECRET', 'synthetic-scheduler-credential-for-tests')
    vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENTS', 'invalid')
    const denied: Record<string, string>[] = [
      {},
      { cookie: 'payload-token=synthetic' },
      { authorization: `Bearer ${process.env.CRON_SECRET}` },
    ]
    for (const headers of denied) {
      const req = request(saved, headers)
      const response = await POST(req)
      expect(req.bodyUsed).toBe(false)
      expect(response.status).toBe(401)
      expect(response.headers.get('cache-control')).toBe('private, no-store')
      expect(await response.text()).toBe('')
    }
  })

  it('distinguishes equal-sized sets and reports only the requested membership until access is revoked', async () => {
    const response = await POST(request({ ...saved, address: recipient }))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(await response.json()).toEqual({
      deploymentId,
      matches: false,
      unresolvedLegacyCount: 0,
      activeUnresolvedLegacyCount: 0,
      active: true,
      configured: false,
      legacyBlocked: false,
    })
    vi.stubEnv('PREVIEW_EMAIL_STATUS_SECRET', 'synthetic-replacement-credential-for-tests')
    const revoked = await POST(request(saved))
    expect(revoked.status).toBe(401)
    expect(await revoked.text()).toBe('')
  })

  it('recognizes legacy approvals under previous keys and blocks a removal until cutover', async () => {
    const legacyDigests = ['digest-preview:b6b9397238db67fdbabcf8b26ff25b27694d3c9e4ae7ce14ddc692cc7bea29cf']
    vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENTS', '[]')
    vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENT_DIGESTS', JSON.stringify(legacyDigests))
    const blocked = await POST(request({ recipients: [], legacyDigests, address: recipient }))
    expect(await blocked.json()).toEqual({
      deploymentId,
      matches: true,
      unresolvedLegacyCount: 1,
      activeUnresolvedLegacyCount: 1,
      active: true,
      configured: true,
      legacyBlocked: true,
    })
    for (const savedLegacy of [legacyDigests, []]) {
      const covered = await POST(request({ recipients: [' Recipient@Example.Test '], legacyDigests: savedLegacy }))
      expect(await covered.json()).toEqual({
        deploymentId,
        matches: true,
        unresolvedLegacyCount: 0,
        activeUnresolvedLegacyCount: 1,
      })
    }
  })

  it('refuses unsupported and incomparable legacy inputs without returning a false mismatch', async () => {
    vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENTS', '[]')
    vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENT_DIGESTS', JSON.stringify(['digest-preview:' + 'a'.repeat(64)]))
    for (const version of ['unverified', 'digest-preview-current']) {
      const result = await POST(request({ recipients: [], legacyDigests: [version + ':' + 'b'.repeat(64)] }))
      expect(result.status).toBe(503)
      expect(await result.text()).toBe('')
    }
  })

  it('discards the result if deployment identity changes while reading the request', async () => {
    const pending = POST(request())
    vi.stubEnv('VERCEL_DEPLOYMENT_ID', 'dpl_previewB')
    const response = await pending
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('')
    const next = await POST(request())
    expect(await next.json()).toEqual({
      deploymentId: 'dpl_previewB',
      matches: false,
      unresolvedLegacyCount: 0,
      activeUnresolvedLegacyCount: 0,
    })
  })

  it.each([
    ['VERCEL_ENV', 'production'],
    ['VERCEL_ENV', undefined],
    ['DEPLOYMENT_ENVIRONMENT', 'production'],
    ['VERCEL_DEPLOYMENT_ID', undefined],
    ['VERCEL_DEPLOYMENT_ID', 'invalid'],
    ['LETTERMINT_RECIPIENT_DIGEST_KEY', 'unverified'],
    ['LETTERMINT_PREVIEW_RECIPIENTS', '{broken'],
    ['LETTERMINT_PREVIEW_RECIPIENTS', JSON.stringify([recipient, recipient.toUpperCase()])],
  ] as const)('returns no evidence when %s is unavailable or invalid', async (key, value) => {
    vi.stubEnv(key, value)
    const result = await POST(request())
    expect(result.status).toBe(503)
    expect(await result.text()).toBe('')
    expect(result.headers.get('cache-control')).toBe('private, no-store')
  })

  it('rejects credentials shared with the scheduler', async () => {
    vi.stubEnv('CRON_SECRET', secret)
    const result = await POST(request())
    expect(result.status).toBe(401)
    expect(await result.text()).toBe('')
  })

  it('refuses query parameters, invalid recipient lists and attempts to write', async () => {
    for (const req of [
      new Request(endpoint + '?address=invalid', request()),
      request({ ...saved, action: 'add' }),
      request({ ...saved, address: '*@example.test' }),
      request({ ...saved, recipients: [other, other] }),
    ]) {
      const result = await POST(req)
      expect(result.status).toBe(400)
      expect(await result.text()).toBe('')
    }
  })
})
