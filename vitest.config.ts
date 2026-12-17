import { defineConfig, defineProject } from 'vitest/config'
import path from 'path'
import integrationThresholdConfig from './config/coverage/vitest.thresholds.integration.js'
import unitThresholdConfig from './config/coverage/vitest.thresholds.unit.js'
import storybookThresholdConfig from './config/coverage/vitest.thresholds.storybook.js'
import { fileURLToPath } from 'node:url'
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
const dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url))

// More info at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
const baseExclude = [
  'src/**/*.d.ts',
  'src/migrations/**',
  'src/payload-types.ts',
  'src/payload.config.ts',
  'src/cssVariables.js',
  'src/instrumentation*.ts',
  'src/stories/**',
]

const unitExclude = [
  ...baseExclude,
  'src/**/*.stories.{js,jsx,mjs,ts,tsx}',
  'src/app/**/page.tsx',
  'src/app/**/page.client.tsx',
  'src/app/**/layout.tsx',
  'src/app/**/not-found.tsx',
  'src/app/(frontend)/**/route.ts',
  'src/app/**/_components/**/*.tsx',
  'src/blocks/**',
  'src/components/**',
  'src/fields/**',
  'src/globals/**',
  'src/imageConfig.js',
  'src/security/**',
]

const storybookExclude = [...baseExclude, 'src/collections/**', 'src/utilities/**', 'src/blocks/**', 'src/access/**']

const unitInclude = [
  'apps/preview-email-scheduler/api/**/*.{js,ts}',
  'src/access/**/*.{js,jsx,ts,tsx}',
  'src/app/**/use*.{js,jsx,ts,tsx}',
  'src/app/api/**/*.{js,jsx,ts,tsx}',
  'src/app/auth/**/*.{js,jsx,ts,tsx}',
  'src/auth/**/*.{js,jsx,ts,tsx}',
  'src/collections/**/*.{js,jsx,ts,tsx}',
  'src/dashboard/**/*.{js,jsx,ts,tsx}',
  'src/endpoints/seed/**/*.{js,jsx,ts,tsx}',
  'src/features/**/*.{js,jsx,ts,tsx}',
  'src/hooks/**/*.{js,jsx,ts,tsx}',
  'src/plugins/**/*.{js,jsx,ts,tsx}',
  'src/posthog/**/*.{js,jsx,ts,tsx}',
  'src/proxy.ts',
  'src/utilities/**/*.{js,jsx,ts,tsx}',
]

const integrationInclude = [
  'src/access/clinicGallery.ts',
  'src/access/clinicMediaRead.ts',
  'src/access/scopeFilters.ts',
  'src/collections/**/*.{js,jsx,ts,tsx}',
  'src/hooks/calculations/updateAverageRatings.ts',
  'src/hooks/clinicOwnership.ts',
  'src/hooks/createdBy.ts',
  'src/hooks/immutability.ts',
  'src/hooks/publishedAt.ts',
]

type CoverageScope = 'unit' | 'integration' | 'storybook' | 'tooling' | 'data-integrity'
type Thresholds = {
  statements: number
  branches: number
  functions: number
  lines: number
}
const coverageThresholds: Partial<Record<CoverageScope, Thresholds>> = {
  unit: unitThresholdConfig.test.coverage.thresholds,
  integration: integrationThresholdConfig.test.coverage.thresholds,
  storybook: storybookThresholdConfig.test.coverage.thresholds,
}
const reportsDirectoryByScope: Record<CoverageScope, string> = {
  unit: 'coverage/unit',
  integration: 'coverage/integration',
  storybook: 'coverage/storybook',
  tooling: 'coverage/tooling',
  'data-integrity': 'coverage/data-integrity',
}
const excludeByScope: Record<CoverageScope, string[]> = {
  unit: unitExclude,
  integration: baseExclude,
  storybook: storybookExclude,
  tooling: baseExclude,
  'data-integrity': baseExclude,
}
const includeByScope: Record<CoverageScope, string[]> = {
  unit: unitInclude,
  integration: integrationInclude,
  storybook: ['src/components/**/*.{js,jsx,ts,tsx}'],
  tooling: [
    '.codex/skills/**/scripts/**/*.{js,mjs,cjs,ts}',
    '.github/scripts/**/*.{js,mjs,cjs,ts}',
    'scripts/**/*.{js,mjs,cjs,ts}',
    'tests/e2e/helpers/**/*.{js,jsx,ts,tsx}',
  ],
  'data-integrity': ['src/endpoints/seed/data/**/*.{json,jsonc}', 'src/endpoints/seed/**/*.{js,jsx,ts,tsx}'],
}
const alias = {
  '@': path.resolve(__dirname, './src'),
  '@payload-config': path.resolve(__dirname, './src/payload.config.ts'),
  // Explicit aliases for atomic design components to ensure correct resolution in tests
  '@/components/atoms': path.resolve(__dirname, './src/components/atoms'),
  '@/components/molecules': path.resolve(__dirname, './src/components/molecules'),
  '@/components/organisms': path.resolve(__dirname, './src/components/organisms'),
  '@/components/templates': path.resolve(__dirname, './src/components/templates'),
  '@/components/pages': path.resolve(__dirname, './src/components/pages'),
} as const
const serverTestAlias = {
  ...alias,
  'server-only': path.resolve(dirname, 'tests/setup/nextServerOnly.ts'),
}

/**
 * Returns the last --project flag value when it aligns with a known coverage scope.
 */
const deriveScopeFromArgs = (): CoverageScope | undefined => {
  if (process.env.npm_lifecycle_event === 'storybook') return 'storybook'

  const flagValues = process.argv.reduce<string[]>((acc, arg, index, argv) => {
    if (arg === '--project') {
      const value = argv[index + 1]
      if (value) acc.push(value)
      return acc
    }
    const inlineMatch = arg.match(/^--project=(.+)$/)
    if (inlineMatch) {
      const [, value] = inlineMatch
      if (value) acc.push(value)
    }
    return acc
  }, [])
  const last = flagValues.at(-1)
  if (!last || last.startsWith('!')) return undefined
  if (
    last === 'unit' ||
    last === 'integration' ||
    last === 'storybook' ||
    last === 'tooling' ||
    last === 'data-integrity'
  ) {
    return last as CoverageScope
  }
  return undefined
}
const argScope = deriveScopeFromArgs()
const resolvedScope: CoverageScope = argScope ?? 'unit'
const selectedThresholds = coverageThresholds[resolvedScope]
const coverageThresholdConfig = selectedThresholds ? { ...selectedThresholds } : undefined
export default defineConfig({
  resolve: {
    alias,
  },
  test: {
    coverage: {
      provider: 'v8',
      include: includeByScope[resolvedScope],
      exclude: excludeByScope[resolvedScope],
      reportOnFailure: true,
      reporter: ['text', 'html', 'json-summary', 'json'],
      reportsDirectory: reportsDirectoryByScope[resolvedScope],
      thresholds:
        resolvedScope === 'integration' && process.env.INTEGRATION_COVERAGE_MODE === 'partial'
          ? undefined
          : coverageThresholdConfig,
    },
    projects: [
      defineProject({
        resolve: {
          alias: serverTestAlias,
        },
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
          environment: 'node',
          testTimeout: 30000,
          globalSetup: './tests/setup/permissionMatrixUnitGlobalSetup.ts',
          hookTimeout: 60000,
          exclude: ['.next/', 'node_modules/', '**/node_modules/**'],
          globals: true,
          setupFiles: [
            'tests/setup/silenceLogs.ts',
            'tests/setup/nextCacheMock.ts',
            'tests/setup/supabaseProvisionMock.ts',
          ],
        },
      }),
      defineProject({
        resolve: {
          alias: serverTestAlias,
        },
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          testTimeout: 30000,
          globalSetup: './tests/setup/integrationGlobalSetup.ts',
          setupFiles: [
            'tests/setup/silenceLogs.ts',
            'tests/setup/nextCacheMock.ts',
            'tests/setup/supabaseProvisionMock.ts',
          ],
          sequence: {
            concurrent: false,
          },
          pool: 'forks',
          fileParallelism: false,
          hookTimeout: 60000,
          globals: true,
        },
      }),
      defineProject({
        resolve: {
          alias,
        },
        test: {
          name: 'tooling',
          include: ['tests/tooling/**/*.test.ts', 'tests/tooling/**/*.test.tsx'],
          environment: 'node',
          testTimeout: 30000,
          hookTimeout: 60000,
          exclude: ['.next/', 'node_modules/', '**/node_modules/**'],
          globals: true,
          setupFiles: ['tests/setup/silenceLogs.ts', 'tests/setup/nextCacheMock.ts'],
        },
      }),
      defineProject({
        resolve: {
          alias,
        },
        test: {
          name: 'data-integrity',
          include: ['tests/data-integrity/**/*.test.ts', 'tests/data-integrity/**/*.test.tsx'],
          environment: 'node',
          testTimeout: 30000,
          hookTimeout: 60000,
          exclude: ['.next/', 'node_modules/', '**/node_modules/**'],
          globals: true,
          setupFiles: ['tests/setup/silenceLogs.ts'],
        },
      }),
      {
        extends: true,
        resolve: {
          alias: [
            // Match before Storybook's generic React alias during Vitest dependency optimization.
            {
              find: /^react\/compiler-runtime$/,
              replacement: fileURLToPath(import.meta.resolve('react/compiler-runtime')),
            },
          ],
        },
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          storybookTest({
            configDir: path.join(dirname, '.storybook'),
          }),
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [
              {
                browser: 'chromium',
              },
            ],
          },
          deps: {
            // Why this exists:
            // - GitHub Actions starts with empty Vite caches.
            // - If Vite discovers a new dependency mid-run, it will optimize + reload the page.
            // - That reload can crash Vitest Browser runs and surface as confusing errors
            //   (e.g. module mocking failures).
            // These includes force the key deps to be pre-bundled before the tests start.
            optimizer: {
              client: {
                enabled: true,
                include: [
                  '@payloadcms/ui',
                  '@payloadcms/ui/elements/Button',
                  '@storybook/addon-a11y',
                  'next/dist/shared/lib/image-config',
                ],
              },
            },
          },
          // Use a plain JS setup file for the browser run.
          // When Vite reloads unexpectedly, TS parsing/transform can be flaky in the browser.
          setupFiles: ['.storybook/vitest.setup.js'],
        },
      },
    ],
  },
})
