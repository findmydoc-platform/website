import type { StorybookConfig } from '@storybook/nextjs-vite'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tsconfigPaths from 'vite-tsconfig-paths'

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(js|jsx|mjs|ts|tsx)', '../src/stories/**/*.mdx'],
  addons: [
    '@chromatic-com/storybook',
    '@storybook/addon-vitest',
    '@storybook/addon-a11y',
    '@storybook/addon-docs',
    '@storybook/addon-onboarding',
  ],
  framework: '@storybook/nextjs-vite',
  viteFinal: async (config) => {
    const configDir = fileURLToPath(new URL('.', import.meta.url))
    config.resolve ??= {}
    const addAlias = (find: string, replacement: string) => {
      if (Array.isArray(config.resolve?.alias)) {
        config.resolve.alias.push({ find, replacement })
        return
      }

      config.resolve = {
        ...config.resolve,
        alias: {
          ...((config.resolve?.alias as Record<string, string> | undefined) ?? {}),
          [find]: replacement,
        },
      }
    }

    const srcAlias = path.resolve(configDir, '../src')
    addAlias('@', srcAlias)
    addAlias('next/navigation', path.resolve(configDir, '../__mocks__/next/navigation.js'))
    addAlias('next/navigation.js', path.resolve(configDir, '../__mocks__/next/navigation.js'))
    addAlias('payload-admin-bar', path.resolve(configDir, '../__mocks__/payload-admin-bar.js'))
    addAlias(
      '@payloadcms/live-preview-react',
      path.resolve(configDir, '../__mocks__/@payloadcms/live-preview-react.js'),
    )

    config.plugins?.push(tsconfigPaths())

    config.plugins?.push({
      name: 'remove-use-client',
      transform(code, id) {
        if (/\.(tsx?|jsx?|mjs)$/.test(id)) {
          const transformedCode = code.replace(/'use client';?\s*|"use client";?\s*/g, '')
          return {
            code: transformedCode,
            map: null,
          }
        }
        return undefined
      },
    })

    try {
      const require = createRequire(import.meta.url)
      const reactCompilerRuntime = require.resolve('react/compiler-runtime')
      if (Array.isArray(config.resolve.alias)) {
        config.resolve.alias.push({
          find: 'react/compiler-runtime',
          replacement: reactCompilerRuntime,
        })
      } else {
        config.resolve.alias = {
          ...(config.resolve.alias as Record<string, string>),
          'react/compiler-runtime': reactCompilerRuntime,
        }
      }
    } catch (e) {
      console.warn('Failed to resolve react/compiler-runtime alias:', e)
    }

    config.optimizeDeps ??= {}
    const include = (config.optimizeDeps.include as string[] | undefined) ?? []
    config.optimizeDeps.include = Array.from(
      new Set([
        ...include,
        '@payloadcms/ui',
        '@payloadcms/ui/elements/Button',
        '@storybook/addon-a11y',
        'embla-carousel-react',
        'react/compiler-runtime',
      ]),
    )

    config.optimizeDeps.include = Array.from(
      new Set([...(config.optimizeDeps.include as string[]), 'next/dist/shared/lib/image-config']),
    )

    const exclude = (config.optimizeDeps.exclude as string[] | undefined) ?? []
    config.optimizeDeps.exclude = Array.from(new Set([...exclude, 'next/font/google', 'next/font/local']))

    config.build ??= {}
    config.build.rollupOptions ??= {}
    config.build.rollupOptions.output ??= {}
    const existingOutput = config.build.rollupOptions.output
    const outputArray = Array.isArray(existingOutput) ? existingOutput : [existingOutput]

    outputArray.forEach((output) => {
      output.manualChunks = (id: string) => {
        if (id.includes('node_modules')) {
          if (id.includes('@storybook/blocks') || id.includes('@storybook/components')) {
            return 'storybook-docs'
          }
          if (id.includes('react-syntax-highlighter')) {
            return 'syntax-highlighter'
          }
          if (id.includes('axe-core')) {
            return 'axe-core'
          }
          if (id.includes('date-fns')) {
            return 'date-fns'
          }
          if (id.includes('@vitest')) {
            return 'vitest-browser'
          }
        }
        return undefined
      }
    })

    return config
  },
}
export default config
