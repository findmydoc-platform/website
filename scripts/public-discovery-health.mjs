#!/usr/bin/env node

import { pathToFileURL } from 'node:url'

import { JSDOM } from 'jsdom'

export const DEFAULT_PUBLIC_DISCOVERY_BASE_URL = 'http://localhost:3000'

export const PUBLIC_DISCOVERY_HEALTH_PATHS = [
  '/robots.txt',
  '/sitemap.xml',
  '/pages-sitemap.xml',
  '/posts-sitemap.xml',
  '/llms.txt',
  '/.well-known/llms.txt',
]

const SITEMAP_PATHS = new Set(['/pages-sitemap.xml', '/posts-sitemap.xml'])
const SITEMAP_NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9'
const HOLDING_PAGE_PATHS = ['/', '/en', '/tr', '/posts']

export function parseArgs(argv = process.argv.slice(2)) {
  const options = {
    baseUrl: process.env.BASE_URL || DEFAULT_PUBLIC_DISCOVERY_BASE_URL,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--') continue

    if (arg === '--base-url') {
      const value = argv[index + 1]
      if (!value) throw new Error('--base-url requires a value')
      options.baseUrl = value
      index += 1
      continue
    }

    const inlineBaseUrl = arg.match(/^--base-url=(.+)$/u)
    if (inlineBaseUrl) {
      options.baseUrl = inlineBaseUrl[1]
      continue
    }

    if (arg === '--help') {
      return {
        ...options,
        help: true,
      }
    }

    throw new Error(`Unknown argument: ${arg}`)
  }

  return options
}

export function buildAbsoluteUrl(baseUrl, path) {
  return new URL(path, baseUrl).toString()
}

export function extractSitemapLocations(xml) {
  const document = new JSDOM(xml, { contentType: 'text/xml' }).window.document
  const root = document.documentElement

  if (root.localName !== 'urlset' || root.namespaceURI !== SITEMAP_NAMESPACE) {
    throw new Error('Expected a URL sitemap in the sitemap namespace.')
  }

  return Array.from(root.getElementsByTagNameNS(SITEMAP_NAMESPACE, 'loc'))
    .map((element) => element.textContent?.trim())
    .filter((location) => typeof location === 'string' && location.length > 0)
}

async function fetchWithGetFallback(url, fetchImpl) {
  const headResponse = await fetchImpl(url, {
    method: 'HEAD',
    redirect: 'follow',
  })

  if (headResponse.status !== 405) return headResponse

  return fetchImpl(url, {
    method: 'GET',
    redirect: 'follow',
  })
}

async function readText(url, fetchImpl) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'follow',
  })
  const text = await response.text()

  return {
    response,
    text,
  }
}

export async function runPublicDiscoveryHealthCheck({
  baseUrl = DEFAULT_PUBLIC_DISCOVERY_BASE_URL,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('A fetch implementation is required.')
  }

  const checked = []
  const failures = []
  let hasHoldingPagesSitemap = false

  for (const path of PUBLIC_DISCOVERY_HEALTH_PATHS) {
    const url = buildAbsoluteUrl(baseUrl, path)
    const { response, text } = await readText(url, fetchImpl)
    checked.push({ path, status: response.status, url })

    if (!response.ok) {
      failures.push({
        kind: 'discovery-surface',
        path,
        status: response.status,
        url,
      })
      continue
    }

    if (!SITEMAP_PATHS.has(path)) continue

    let locations
    try {
      locations = extractSitemapLocations(text)
    } catch {
      failures.push({
        kind: 'sitemap-xml',
        path,
        status: 'invalid-xml',
        url,
      })
      continue
    }

    if (path === '/pages-sitemap.xml') {
      hasHoldingPagesSitemap =
        locations.length === HOLDING_PAGE_PATHS.length &&
        HOLDING_PAGE_PATHS.every((pagePath) => locations.includes(buildAbsoluteUrl(baseUrl, pagePath)))
    }

    for (const location of locations) {
      const sitemapUrl = new URL(location, baseUrl)
      const base = new URL(baseUrl)
      if (sitemapUrl.origin !== base.origin) {
        failures.push({
          kind: 'sitemap-url',
          path: sitemapUrl.pathname,
          status: 'cross-origin',
          url: `${sitemapUrl.origin}${sitemapUrl.pathname}`,
        })
        continue
      }

      const sitemapUrlString = sitemapUrl.toString()
      const sitemapResponse = await fetchWithGetFallback(sitemapUrlString, fetchImpl)
      checked.push({ path: sitemapUrl.pathname, status: sitemapResponse.status, url: sitemapUrlString })

      if (!sitemapResponse.ok) {
        failures.push({
          kind: 'sitemap-url',
          path: sitemapUrl.pathname,
          status: sitemapResponse.status,
          url: `${sitemapUrl.origin}${sitemapUrl.pathname}`,
        })
      }
    }
  }

  // The documented Holding sitemap lists exactly these pages and intentionally omits the index.
  const unexpectedFailures = hasHoldingPagesSitemap
    ? failures.filter(
        ({ kind, path, status }) => kind !== 'discovery-surface' || path !== '/sitemap.xml' || status !== 404,
      )
    : failures

  return {
    checked,
    failures: unexpectedFailures,
    ok: unexpectedFailures.length === 0,
  }
}

function printHelp() {
  console.log(`Usage: pnpm discovery:health -- --base-url <url>

Checks public discovery entrypoints and sitemap URLs.

Options:
  --base-url <url>  Base URL to check. Defaults to ${DEFAULT_PUBLIC_DISCOVERY_BASE_URL}.
  --help            Show this help.
`)
}

export async function runPublicDiscoveryHealthCli(argv = process.argv.slice(2)) {
  const options = parseArgs(argv)
  if (options.help) {
    printHelp()
    return 0
  }

  const result = await runPublicDiscoveryHealthCheck({ baseUrl: options.baseUrl })

  for (const item of result.checked) {
    console.log(`${item.status} ${item.url}`)
  }

  if (!result.ok) {
    console.error('\nPublic discovery health check failed:')
    for (const failure of result.failures) {
      console.error(`${failure.status} ${failure.kind} ${failure.url}`)
    }
    return 1
  }

  console.log('\nPublic discovery health check passed.')
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runPublicDiscoveryHealthCli().then(
    (exitCode) => {
      process.exitCode = exitCode
    },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    },
  )
}
