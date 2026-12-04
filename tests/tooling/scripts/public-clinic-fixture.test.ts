import { spawnSync } from 'node:child_process'

import { describe, expect, it } from 'vitest'

const testDatabase = 'postgresql://localhost/findmydoc-test-fixtures'
const fixturePrefix = 'e2e-clinic-overview-1785592034567-complete'

describe('public clinic fixture command target', () => {
  it.each([
    ['wildcard prefix', 'test', testDatabase, 'e2e-clinic-%', 'Expected an isolated clinic E2E fixture prefix.'],
    ['non-test environment', 'production', testDatabase, fixturePrefix, 'require a test environment'],
    ['conflicting runtime', 'test', testDatabase, fixturePrefix, 'require a test environment', 'preview'],
    ['non-test database', 'test', 'postgresql://localhost/findmydoc', fixturePrefix, 'unsafe database name'],
    ['remote database', 'test', 'postgresql://db.invalid/findmydoc-test', fixturePrefix, 'remote target'],
    ['database override', 'test', `${testDatabase}?database=findmydoc`, fixturePrefix, 'without overrides'],
  ])('refuses a %s before starting Payload', (_case, environment, database, prefix, reason, vercelEnv = '') => {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/public-e2e-clinic-fixture.ts', 'cleanup', '--prefix', prefix],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          DATABASE_URI: database,
          DEPLOYMENT_ENVIRONMENT: environment,
          VERCEL_ENV: vercelEnv,
          TEST_DB_ALLOW_REMOTE: '0',
        },
        timeout: 5000,
      },
    )

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(reason)
  })
})
