import { pathToFileURL } from 'node:url'
import { getMigrations, getPayload, readMigrationFiles } from 'payload'
import { findConfig } from 'payload/node'

import { assertNoLegacyLettermintEvents } from '../src/migrations/20261210_083429_remove_legacy_lettermint_event_fields'

const lettermintContract = '20261210_083429_remove_legacy_lettermint_event_fields'

if (process.env.PAYLOAD_DATABASE_OPERATION !== 'migration') {
  throw new Error('Use the guarded Payload migration helper for deployment builds.')
}

process.env.PAYLOAD_MIGRATING = 'true'
const { default: config } = await import(pathToFileURL(findConfig()).href)
const payload = await getPayload({ config, disableOnInit: true })

try {
  const migrations = await readMigrationFiles({ payload })
  const contractIndex = migrations.findIndex(({ name }) => name === lettermintContract)
  if (contractIndex === -1) throw new Error(`Missing migration ${lettermintContract}`)

  await payload.db.migrate({ migrations: migrations.slice(0, contractIndex) })

  const { existingMigrations } = await getMigrations({ payload })
  if (existingMigrations.some(({ name }) => name === lettermintContract)) {
    await payload.db.migrate({ migrations: migrations.slice(contractIndex + 1) })
  } else if (contractIndex < migrations.length - 1) {
    throw new Error(`Apply ${lettermintContract} after the application cutover before deploying later migrations.`)
  } else {
    if (process.env.DEPLOYMENT_ENVIRONMENT === 'preview') {
      await assertNoLegacyLettermintEvents(payload.db.drizzle)
    }
    payload.logger.info(`Deferred ${lettermintContract} until after the application cutover.`)
  }
} finally {
  await payload.destroy()
}
