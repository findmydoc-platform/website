import http from 'node:http'
import https from 'node:https'
import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLocalReq, getPayload, type Payload } from 'payload'
import pg from 'pg'
import config from '@payload-config'
import { bindTransactionalEmail } from '@/features/transactionalEmail/payloadIntegration'
import { createTransactionalEmailWorker } from '@/features/transactionalEmail/worker'
import { transientFields } from '@/features/transactionalEmail/retentionPolicy'
import type { TransactionalEmailOutbox } from '@/payload-types'
import { openStorageCapability } from '@/features/transactionalEmail/capability'
import { runOwnedTransaction } from '@/features/transactionalEmail/transactions'
import { createSyntheticRegistrationId, syntheticEmailCatalog } from '../fixtures/transactionalEmail'
import { cleanupTransactionalEmailFixtures } from '../fixtures/cleanupTransactionalEmailFixtures'

vi.mock('@/auth/utilities/jwtValidation', () => ({ extractSupabaseUserData: async () => null }))

describe('transactional email event invariants', () => {
  let payload: Payload
  let observer: pg.Client
  const references: string[] = []
  beforeAll(async () => {
    payload = await getPayload({ config })
    observer = new pg.Client({ connectionString: process.env.DATABASE_URI })
    await observer.connect()
  }, 60000)
  beforeEach(() => {
    vi.stubEnv('CI', 'false')
    const deny = () => {
      throw new Error('External network forbidden by event contract')
    }
    vi.spyOn(globalThis, 'fetch').mockImplementation(deny)
    vi.spyOn(http, 'request').mockImplementation(deny)
    vi.spyOn(https, 'request').mockImplementation(deny)
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    while (references.length) await cleanupTransactionalEmailFixtures(payload, references.splice(0, 80))
  })
  afterAll(async () => {
    await observer?.end()
  })
  const accept = async () => {
    const req = await createLocalReq({}, payload)
    const registrationId = createSyntheticRegistrationId()
    const operationReference = String(registrationId)
    references.push(operationReference)
    const receipt = await bindTransactionalEmail(req, syntheticEmailCatalog).accept({
      type: 'clinic.registration-received',
      registrationId,
    })
    return { req, id: Number(receipt.operationId) }
  }
  it('rolls back the sequence counter when an event insert fails', async () => {
    const { req, id } = await accept()
    const hooks = payload.collections.transactionalEmailEvents.config.hooks
    const before = hooks.afterChange
    hooks.afterChange = [
      ...(before ?? []),
      () => {
        throw new Error('synthetic append failure')
      },
    ]
    try {
      await expect(
        createTransactionalEmailWorker(req, { catalog: syntheticEmailCatalog }).claim(String(id)),
      ).rejects.toMatchObject({ code: 'storage-unavailable' })
    } finally {
      hooks.afterChange = before
    }
    expect(
      (await observer.query('SELECT latest_event_sequence::int FROM transactional_email_outbox WHERE id=$1', [id]))
        .rows[0].latest_event_sequence,
    ).toBe(1)
    expect(
      (await observer.query('SELECT count(*)::int AS count FROM transactional_email_events WHERE outbox_id=$1', [id]))
        .rows[0].count,
    ).toBe(1)
  })
  it('rejects normal and direct internal event updates, including overrideAccess', async () => {
    const { req, id } = await accept()
    const event = (await observer.query('SELECT id FROM transactional_email_events WHERE outbox_id = $1', [id])).rows[0]
    await expect(
      payload.update({
        collection: 'transactionalEmailEvents',
        id: event.id,
        data: { type: 'delivery.bounced' },
        overrideAccess: true,
        req,
      }),
    ).rejects.toMatchObject({ code: 'access-denied' })
    await expect(
      runOwnedTransaction(req, async (_, transactionID) => {
        const capability = openStorageCapability(transactionID)
        try {
          const internalReq = await createLocalReq(
            { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
            payload,
          )
          await payload.update({
            collection: 'transactionalEmailEvents',
            id: event.id,
            data: { type: 'delivery.bounced' },
            overrideAccess: true,
            req: internalReq,
          })
        } finally {
          capability.close()
        }
      }),
    ).rejects.toMatchObject({ code: 'access-denied' })
    expect(
      (await observer.query('SELECT type FROM transactional_email_events WHERE id=$1', [event.id])).rows[0].type,
    ).toBe('command.accepted')
  })
  it('proves the migrated compound and partial uniqueness in PostgreSQL', async () => {
    const { id } = await accept()
    const identity = randomUUID()
    await observer.query(
      "INSERT INTO transactional_email_events(outbox_id,sequence,type,source,provider_event_id) VALUES($1,2,'delivery.delivered','provider',$2)",
      [id, identity],
    )
    await expect(
      observer.query(
        "INSERT INTO transactional_email_events(outbox_id,sequence,type,source) VALUES($1,2,'delivery.bounced','provider')",
        [id],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'outbox_sequence_idx' })
    await expect(
      observer.query(
        "INSERT INTO transactional_email_events(outbox_id,sequence,type,source,provider_event_id) VALUES($1,3,'delivery.bounced','provider',$2)",
        [id, identity],
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'transactional_email_events_provider_event_id_idx' })
    await observer.query(
      "INSERT INTO transactional_email_events(outbox_id,sequence,type,source,provider_event_id) VALUES($1,3,'delivery.bounced','provider',NULL),($1,4,'delivery.bounced','provider',NULL),($1,5,'delivery.bounced','provider',''),($1,6,'delivery.bounced','provider','')",
      [id],
    )
    const index = (
      await observer.query(
        "SELECT indexdef FROM pg_indexes WHERE indexname='transactional_email_events_provider_event_id_idx'",
      )
    ).rows[0].indexdef
    expect(index).toContain('WHERE')
    expect(index).toContain('IS NOT NULL')
  })
  it('rejects every state transition outside the explicit foundation graph through Payload', async () => {
    const { req, id } = await accept()
    const states: TransactionalEmailOutbox['state'][] = [
      'queued',
      'prepared',
      'accepted',
      'delivered',
      'suppressed',
      'bounced',
      'complained',
      'failed',
      'expired',
    ]
    const allowed = new Set([
      'queued:prepared',
      'queued:suppressed',
      'queued:failed',
      'queued:expired',
      'prepared:accepted',
      'prepared:suppressed',
      'prepared:failed',
      'prepared:expired',
      'accepted:delivered',
      'accepted:bounced',
      'accepted:complained',
    ])
    const original = (await observer.query('SELECT * FROM transactional_email_outbox WHERE id=$1', [id])).rows[0]
    const now = Date.now()
    for (const from of states) {
      await observer.query(
        'UPDATE transactional_email_outbox SET state=$2, lease_token=$3, lease_expires_at=$4, prepared_subject=$5, prepared_html=$5, prepared_text=$5, prepared_at=$6, terminal_at=$6, scrubbed_at=$6 WHERE id=$1',
        [id, from, 'synthetic-lease', new Date(now + 60000), 'synthetic', new Date(now)],
      )
      for (const to of states) {
        if (from === to || allowed.has(`${from}:${to}`)) continue
        await expect(
          runOwnedTransaction(req, async (_, transactionID) => {
            const capability = openStorageCapability(transactionID, {
              kind: 'worker',
              token: 'synthetic-lease',
              now: () => now,
            })
            try {
              const internalReq = await createLocalReq(
                { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
                payload,
              )
              const active = to === 'queued' || to === 'prepared'
              await payload.update({
                collection: 'transactionalEmailOutbox',
                id,
                req: internalReq,
                depth: 0,
                data: {
                  state: to,
                  ...(active
                    ? { commandPayload: original.command_payload, recipientAddress: original.recipient_address }
                    : transientFields),
                },
              })
            } finally {
              capability.close()
            }
          }),
          `${from} -> ${to}`,
        ).rejects.toMatchObject({ code: 'access-denied' })
        expect(
          (await observer.query('SELECT state FROM transactional_email_outbox WHERE id=$1', [id])).rows[0].state,
        ).toBe(from)
      }
    }
  })
  it('denies access to private mail storage even with forged context and overrideAccess', async () => {
    await expect(
      payload.find({
        collection: 'transactionalEmailEvents',
        overrideAccess: true,
        context: { transactionalEmail: {} },
      }),
    ).rejects.toMatchObject({ code: 'access-denied' })
    await expect(
      payload.find({
        collection: 'transactionalEmailOutbox',
        overrideAccess: true,
        context: { transactionalEmail: {} },
      }),
    ).rejects.toMatchObject({ code: 'access-denied' })
    const publicModule = await import('@/features/transactionalEmail')
    expect(Object.keys(publicModule)).toEqual(['TransactionalEmailError'])
  })
})
