import noReactUseEffect from './scripts/eslint/no-react-use-effect.mjs'
import storybook from 'eslint-plugin-storybook'

import css from '@eslint/css'
import nextPlugin from '@next/eslint-plugin-next'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'
import eslintConfigPrettier from 'eslint-config-prettier/flat'

const eslintConfig = [
  {
    files: ['**/*.{cjs,cts,js,jsx,mjs,mts,ts,tsx}'],
    linterOptions: { noInlineConfig: true },
    plugins: { findmydoc: { rules: { 'no-react-use-effect': noReactUseEffect } } },
    rules: {
      'findmydoc/no-react-use-effect': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Program[comments.length>0]:not([comments.length=1][comments.0.type="Shebang"])',
          message: 'Keep source code free of comments.',
        },
      ],
    },
  },
  {
    ...nextPlugin.configs['core-web-vitals'],
    files: ['**/*.{ts,tsx,js,jsx,mjs}'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,jsx,mjs}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-check': false,
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          minimumDescriptionLength: 10,
        },
      ],
      '@typescript-eslint/no-empty-object-type': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: false,
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^(_|ignore)',
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx,js,jsx,mjs}'],
    ignores: [
      'src/**/*.stories.{ts,tsx,js,jsx,mjs}',
      'src/stories/**/*.{ts,tsx,js,jsx,mjs}',
      'src/posthog/**/*.{ts,tsx,js,jsx,mjs}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'posthog-js',
              message: 'Import PostHog browser helpers only through @/posthog/client-api.',
            },
            {
              name: 'posthog-node',
              message: 'Import PostHog server helpers only through @/posthog/api.',
            },
            {
              name: '@/posthog',
              message: 'Use @/posthog/api for server code or @/posthog/client-api for client code.',
            },
            {
              name: '@/posthog/server',
              message: 'Use @/posthog/api outside src/posthog/**.',
            },
            {
              name: '@/posthog/client',
              message: 'Use @/posthog/client-api outside src/posthog/**.',
            },
            {
              name: '@/posthog/client-only',
              message: 'Use @/posthog/client-api outside src/posthog/**.',
            },
            {
              name: '@/posthog/analytics',
              message: 'Use @/posthog/client-api outside src/posthog/**.',
            },
            {
              name: '@/posthog/telemetry',
              message: 'Use @/posthog/api outside src/posthog/**.',
            },
          ],
          patterns: [
            {
              group: ['@/stories/*', '@/stories/**'],
              message: 'Storybook fixtures and assets must stay in Storybook/testing contexts, not runtime src code.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.stories.{ts,tsx,js,jsx,mjs}'],
    ignores: ['src/stories/fixtures/assets.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@storybook/nextjs',
              message:
                'Use @storybook/react-vite for Meta/StoryObj typings in stories; do not use Next.js-specific entrypoints.',
            },
            {
              name: '@storybook/nextjs-vite',
              message:
                'Use @storybook/react-vite for Meta/StoryObj typings in stories; do not use Next.js-specific entrypoints.',
            },
            {
              name: '@storybook/react',
              message:
                'Use @storybook/react-vite for story typings to match the configured framework and avoid bundling the legacy renderer.',
            },
          ],
          patterns: [
            {
              group: ['../assets/*', '../../assets/*', '@/stories/assets/*'],
              message:
                'Import Storybook images through src/stories/fixtures/assets.ts instead of direct asset imports.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.css'],
    language: 'css/css',
    plugins: {
      css,
    },
    rules: {
      ...css.configs.recommended.rules,
      'css/no-invalid-at-rules': 'off',
      'css/no-invalid-properties': 'off',
    },
  },

  {
    files: ['src/app/(frontend)/globals.css'],
    rules: {
      'css/use-baseline': 'off',
    },
  },
  {
    files: ['src/components/organisms/AboutTrustSystemStory/AboutTrustSystemStory.module.css'],
    rules: {
      'css/no-important': 'off',
      'css/use-baseline': 'off',
    },
  },
  {
    files: ['scripts/**', 'next-sitemap.config.cjs', '.github/scripts/payload-type-review-comments.cjs'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: [
      'src/components/molecules/Logo/Logo.tsx',
      'src/components/organisms/AdminBranding/{AdminAccountAvatar,AdminLoginLogo,AdminNavIcon}.tsx',
      'src/components/organisms/Landing/LandingProcessRing.tsx',
    ],
    rules: {
      '@next/next/no-img-element': 'off',
    },
  },
  {
    files: [
      'src/app/**/route.ts',
      'src/auth/strategies/**/*.ts',
      'src/auth/utilities/**/*.ts',
      'src/collections/**/*.ts',
      'src/endpoints/**/*.ts',
      'src/hooks/**/*.ts',
      'src/instrumentation.ts',
      'src/posthog/**/*.ts',
    ],
    ignores: ['src/auth/utilities/loginHandler.ts', 'src/posthog/client.ts'],
    rules: {
      'no-console': 'error',
    },
  },
  {
    ignores: [
      '.next/',
      '.vercel/',
      'src/migrations/',
      'node_modules/',
      'coverage/',
      'dist/',
      'build/',
      'tmp/',
      'storybook-static/',
      'playwright-report/',
      'test-results/',
      'output/playwright/',
      '.codex-attachments/',
      '.local/',
      '.playwright-cli/',
      '.playwright-mcp/',
      '.pnpm-store/',
      '.vitest/',
      'src/payload-types.ts',
      String.raw`src/app/(payload)/admin/\[\[...segments\]\]/{not-found,page}.tsx`,
      'src/app/(payload)/admin/importMap.js',
      'src/app/(payload)/api/graphql-playground/route.ts',
      'src/app/(payload)/layout.tsx',
      'next-env.d.ts',
      'src/stories/**/*.mdx',
    ],
  },
  ...storybook.configs['flat/recommended'],
  eslintConfigPrettier,
]

export default eslintConfig
