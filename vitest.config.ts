import { defineConfig, defineProject } from 'vitest/config'
import path from 'path'
import integrationThresholdConfig from './config/coverage/vitest.thresholds.integration.js'
import unitThresholdConfig from './config/coverage/vitest.thresholds.unit.js'
import storybookThresholdConfig from './config/coverage/vitest.thresholds.storybook.js'
import { fileURLToPath } from 'node:url'
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin'
import { playwright } from '@vitest/browser-playwright'
const dirname = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url))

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
    last === 'unit*' ||
    last === 'integration' ||
    last === 'storybook' ||
    last === 'tooling' ||
    last === 'data-integrity'
  ) {
    return last === 'unit*' ? 'unit' : (last as CoverageScope)
  }
  return undefined
}
const argScope = deriveScopeFromArgs()
const resolvedScope: CoverageScope = argScope ?? 'unit'
const selectedThresholds = coverageThresholds[resolvedScope]
const coverageThresholdConfig = selectedThresholds ? { ...selectedThresholds } : undefined
const unitDomTests = [
  'tests/unit/app/frontend/admin-bar.client-adapter.test.tsx',
  'tests/unit/app/frontend/admin/login/WorkspaceSignIn.test.tsx',
  'tests/unit/app/frontend/auth/confirm/ConfirmTokenHashForm.test.tsx',
  'tests/unit/app/frontend/auth/invite/complete/InviteCompleteForm.test.tsx',
  'tests/unit/app/frontend/auth/password/reset/RecoveryConfirmationForm.test.tsx',
  'tests/unit/app/frontend/auth/password/reset/ResetPasswordCompleteForm.test.tsx',
  'tests/unit/app/frontend/auth/password/reset/ResetPasswordRequestForm.test.tsx',
  'tests/unit/app/frontend/clinic-detail.client-flow.test.tsx',
  'tests/unit/app/frontend/clinic-detail.page.test.tsx',
  'tests/unit/app/frontend/documentLanguage.client.test.tsx',
  'tests/unit/app/frontend/home.page.test.ts',
  'tests/unit/app/frontend/logout.pages.test.tsx',
  'tests/unit/app/frontend/patient/verificationForms.test.tsx',
  'tests/unit/app/frontend/posts.page.test.tsx',
  'tests/unit/app/frontend/posts/archiveCards.test.tsx',
  'tests/unit/app/frontend/posts/archivePagination.test.tsx',
  'tests/unit/app/frontend/template.platform-chrome.test.tsx',
  'tests/unit/app/useListingComparisonUrlState.test.tsx',
  'tests/unit/auth/utilities/authFlash.test.ts',
  'tests/unit/blocks/relatedPostsLanguage.test.tsx',
  'tests/unit/components/AnimatedCountUp.test.tsx',
  'tests/unit/components/FAQSection.test.tsx',
  'tests/unit/components/Heading.test.tsx',
  'tests/unit/components/TrustQualitySection.test.tsx',
  'tests/unit/components/adminAccountAvatar.test.tsx',
  'tests/unit/components/adminBranding.test.tsx',
  'tests/unit/components/cacheRevalidationVisibility.test.tsx',
  'tests/unit/components/checkboxGroup.test.tsx',
  'tests/unit/components/clinicApprovalRequirements.test.tsx',
  'tests/unit/components/clinicGroupMovement.test.tsx',
  'tests/unit/components/clinicGroupMovementAdapter.test.tsx',
  'tests/unit/components/clinicMediaGalleryActionAdapter.test.tsx',
  'tests/unit/components/clinicRegistrationFunnel.test.tsx',
  'tests/unit/components/clinicRegistrationLandingSection.test.tsx',
  'tests/unit/components/clinicReviewSubmissionForm.test.tsx',
  'tests/unit/components/clinicStaffGroupField.test.tsx',
  'tests/unit/components/clinicStaffLifecycle.test.tsx',
  'tests/unit/components/cookieConsentContent.test.tsx',
  'tests/unit/components/cookieConsentManager.test.tsx',
  'tests/unit/components/disclaimerNotice.test.tsx',
  'tests/unit/components/fallbackImage.test.tsx',
  'tests/unit/components/formLanguage.test.tsx',
  'tests/unit/components/landingCategories.test.tsx',
  'tests/unit/components/landingHeroSearchBar.test.tsx',
  'tests/unit/components/localizedSearchLists.test.tsx',
  'tests/unit/components/lifecycleStatusPanel.test.tsx',
  'tests/unit/components/listingCard.test.tsx',
  'tests/unit/components/listingComparisonFilters.test.tsx',
  'tests/unit/components/listingComparisonTemplate.test.tsx',
  'tests/unit/components/listingFilters.test.tsx',
  'tests/unit/components/loginForm.test.tsx',
  'tests/unit/components/navigationLinks.test.tsx',
  'tests/unit/components/onboardingDecision.test.tsx',
  'tests/unit/components/paginationMolecule.test.tsx',
  'tests/unit/components/personalGroupInvitation.test.tsx',
  'tests/unit/components/personalGroupInvitationAdapter.test.tsx',
  'tests/unit/components/postHeroLanguage.test.tsx',
  'tests/unit/components/publicContactSection.test.tsx',
  'tests/unit/components/publicFormValidation.test.ts',
  'tests/unit/components/registrationForm.test.tsx',
  'tests/unit/components/requirementsChecklist.test.tsx',
  'tests/unit/components/reviewCreationRequirementError.test.tsx',
  'tests/unit/components/seedingCard.test.tsx',
  'tests/unit/components/seedingCardView.test.tsx',
  'tests/unit/components/templates/footer.test.tsx',
  'tests/unit/components/templates/header.test.tsx',
  'tests/unit/components/templates/previewDataNotice.test.tsx',
  'tests/unit/components/temporaryLandingBlogSection.test.tsx',
  'tests/unit/features/contactRequestAdapters.test.tsx',
  'tests/unit/features/cookieConsent.test.ts',
  'tests/unit/features/favorites/FavoriteClinicButton.test.tsx',
  'tests/unit/features/favorites/FavoriteClinicsList.test.tsx',
  'tests/unit/features/inquiryPreparations/InquiryPreparationHandoff.test.tsx',
  'tests/unit/features/patientInquiries/PatientInquiriesController.test.tsx',
  'tests/unit/hooks/useClinicInquiry.test.tsx',
  'tests/unit/i18n/runtimeCopyHydration.test.tsx',
  'tests/unit/posthog/client-consent.test.tsx',
  'tests/unit/posthog/client.test.ts',
  'tests/unit/posthog/inquiry-starts.test.tsx',
  'tests/unit/utilities/jsonLdScript.test.tsx',
  'tests/unit/utilities/motion.test.ts',
]
const unitExcludes = ['.next/', 'node_modules/', '**/node_modules/**']
const unitProject = defineProject({
  resolve: {
    alias: serverTestAlias,
  },
  test: {
    name: 'unit',
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
    exclude: [...unitExcludes, ...unitDomTests],
    testTimeout: 30000,
    globalSetup: './tests/setup/permissionMatrixUnitGlobalSetup.ts',
    hookTimeout: 60000,
    globals: true,
    setupFiles: ['tests/setup/silenceLogs.ts', 'tests/setup/nextCacheMock.ts', 'tests/setup/supabaseProvisionMock.ts'],
  },
})
const unitDomProject = defineProject({
  ...unitProject,
  test: {
    ...unitProject.test,
    name: 'unit-dom',
    environment: 'jsdom',
    globalSetup: [],
    include: unitDomTests,
    exclude: unitExcludes,
  },
})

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
      unitProject,
      unitDomProject,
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
            {
              find: /^react\/compiler-runtime$/,
              replacement: fileURLToPath(import.meta.resolve('react/compiler-runtime')),
            },
          ],
        },
        plugins: [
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
          setupFiles: ['.storybook/vitest.setup.js'],
        },
      },
    ],
  },
})
