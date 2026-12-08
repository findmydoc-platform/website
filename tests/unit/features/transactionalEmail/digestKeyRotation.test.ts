import type { PayloadRequest } from 'payload'
import { afterEach, expect, it, vi } from 'vitest'
import { retireDigestKey } from '@/features/transactionalEmail/digestKeyRotation'
import { recipientAddressDigest } from '@/features/transactionalEmail/recipientBinding'
import { createActivationFixture } from '../../../fixtures/transactionalEmailActivation'

const hostedConfiguration = vi.hoisted(() => ({ registry: {}, locks: {} }))

vi.mock('@/features/transactionalEmail/lettermintRegistry.json', () => ({ default: hostedConfiguration.registry }))
vi.mock('@/features/transactionalEmail/lettermintTargetLocks.json', () => ({ default: hostedConfiguration.locks }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  createLocalReq: async ({ context, req }: { context?: object; req: object }, payload: object) => ({
    ...req,
    context,
    payload,
  }),
}))

afterEach(() => vi.unstubAllEnvs())

it('blocks retirement when the previous key is still referenced by a supplemental Preview recipient', async () => {
  const priorVersion = 'preview-prior'
  const fixture = createActivationFixture('preview', false, true, priorVersion)
  Object.assign(hostedConfiguration.registry, fixture.configuration.registry)
  Object.assign(hostedConfiguration.locks, fixture.configuration.locks)
  for (const [key, value] of Object.entries(fixture.configuration.secrets.preview)) vi.stubEnv(key, value)
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('CI', undefined)
  const primary = recipientAddressDigest('primary@example.test', fixture.binding.recipientDigestKeys[0]!)
  const additional = recipientAddressDigest('additional@example.test', fixture.binding.recipientDigestKeys[1]!)
  vi.stubEnv('LETTERMINT_PREVIEW_RECIPIENT_DIGESTS', JSON.stringify([primary]))
  vi.stubEnv('PREVIEW_LETTERMINT_ADDITIONAL_RECIPIENT_DIGESTS', JSON.stringify([additional]))

  const req = {
    payload: {
      db: {
        sessions: { retirement: {} },
        beginTransaction: vi.fn().mockResolvedValue('retirement'),
        commitTransaction: vi.fn().mockResolvedValue(undefined),
      },
      count: vi.fn().mockResolvedValue({ totalDocs: 0 }),
    },
  } as unknown as PayloadRequest
  const retireConfiguration = vi.fn()

  await expect(retireDigestKey(req, 'preview', priorVersion, retireConfiguration)).rejects.toMatchObject({
    code: 'digest-key-retirement-blocked',
    evidence: { environment: 'preview', version: priorVersion, outboxRecords: 0, previewAllowlistEntries: 1 },
  })
  expect(retireConfiguration).not.toHaveBeenCalled()
})
