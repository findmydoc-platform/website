import { loadLocalAndTestEnv } from '../../scripts/test-env.mjs'
import { restoreIntegrationBaseline } from '../../scripts/test-database-harness.mjs'

loadLocalAndTestEnv()
await restoreIntegrationBaseline()
