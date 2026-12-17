import { readdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withPayload } from '@payloadcms/next/withPayload'
import createNextIntlPlugin from 'next-intl/plugin'

import { IMAGE_LOCAL_PATTERNS, IMAGE_QUALITIES } from './src/imageConfig.js'
import { getAllowedDevOrigins } from './src/utilities/nextDevOrigins.js'
import redirects from './redirects.js'

const NEXT_PUBLIC_SERVER_URL = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : undefined || process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

const SEED_ASSET_TRACING_INCLUDE = './src/endpoints/seed/assets/**/*'
const SEARCH_ROBOTS_HEADER_VALUE = 'noindex, nofollow, noarchive'
const publicDirectory = fileURLToPath(new URL('./public/', import.meta.url))
// Resolve actual assets at build time. Generated robots/sitemaps retain their route policy.
const publicStaticAssetPaths = readdirSync(publicDirectory, { recursive: true, withFileTypes: true })
  .filter(
    (entry) => entry.isFile() && /\.(?:avif|css|gif|ico|jpe?g|js|mp4|png|svg|webm|webp|woff2?)$/i.test(entry.name),
  )
  .map(
    (entry) =>
      `/${relative(publicDirectory, join(entry.parentPath, entry.name)).split(sep).map(encodeURIComponent).join('/')}`,
  )
  .sort()

const normalizeEnvValue = (value) => {
  if (!value) return null

  const normalized = value.trim().toLowerCase()
  return normalized.length > 0 ? normalized : null
}

export const isPreviewDeployment = ({ deploymentEnvironment, vercelEnvironment }) =>
  (normalizeEnvValue(vercelEnvironment) ?? normalizeEnvValue(deploymentEnvironment)) === 'preview'

const isPreviewRuntime = isPreviewDeployment({
  deploymentEnvironment: process.env.DEPLOYMENT_ENVIRONMENT,
  vercelEnvironment: process.env.VERCEL_ENV,
})
const blockSearchIndexing = isPreviewRuntime
const isDevelopmentRuntime = process.env.NODE_ENV === 'development'

const allowedDevOrigins = getAllowedDevOrigins({
  configuredOrigins: process.env.NEXT_ALLOWED_DEV_ORIGINS,
  isDevelopmentRuntime,
  networkInterfacesByName: networkInterfaces(),
})

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: { PUBLIC_STATIC_ASSET_PATHS: JSON.stringify(publicStaticAssetPaths) },
  // Authentication callbacks arrive with one-time link material; never print their request query.
  logging: { incomingRequests: { ignore: [/^\/auth\/callback(?:\?|$)/] } },
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  async headers() {
    return blockSearchIndexing
      ? [
          {
            headers: [
              {
                key: 'X-Robots-Tag',
                value: SEARCH_ROBOTS_HEADER_VALUE,
              },
            ],
            source: '/:path*',
          },
        ]
      : []
  },
  images: {
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2048, 2160, 2560, 3840],
    localPatterns: IMAGE_LOCAL_PATTERNS,
    qualities: IMAGE_QUALITIES,
    unoptimized: isPreviewRuntime,
    remotePatterns: [
      ...[NEXT_PUBLIC_SERVER_URL /* 'https://example.com' */].map((item) => {
        const url = new URL(item)

        return {
          hostname: url.hostname,
          protocol: url.protocol.replace(':', ''),
        }
      }),
      // Allow placeholder images used in stories/fixtures
      {
        protocol: 'https',
        hostname: 'placehold.co',
      },
    ],
  },
  // Deployments supply runtime environment values; local env files must not be packaged.
  outputFileTracingExcludes: {
    '*': ['**/.env', '**/.env.*'],
  },
  outputFileTracingIncludes: {
    '/api/**/*': [SEED_ASSET_TRACING_INCLUDE],
  },
  reactStrictMode: true,
  redirects,
  serverExternalPackages: ['@contentauth/c2pa-node'],
  turbopack: {
    resolveExtensions: ['.mdx', '.tsx', '.ts', '.jsx', '.js', '.mjs', '.json'],
  },
}

const withNextIntl = createNextIntlPlugin()

export default withPayload(withNextIntl(nextConfig))
