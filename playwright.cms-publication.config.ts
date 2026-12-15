import { defineConfig } from '@playwright/test'
import { resolvePlaywrightBaseURL } from './scripts/test-env.mjs'

export default defineConfig({
  testMatch: [
    'tests/e2e/public/cms-publication-cache.spec.ts',
    'tests/e2e/public/clinic-assignment-cache.spec.ts',
    'tests/e2e/public/editorial-media-cache.spec.ts',
    'tests/e2e/public/editorial-image-disclosure.spec.ts',
  ],
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  outputDir: 'output/playwright/cms-publication/artifacts',
  use: {
    baseURL: resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env }),
    trace: 'retain-on-failure',
  },
})
