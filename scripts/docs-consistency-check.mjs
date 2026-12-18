#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = process.cwd()

const LINK_RE = /\[[^\]]*?\]\(([^)\s]+(?:\s+"[^"]*")?)\)/g
const INLINE_CODE_RE = /`([^`\n]+)`/g

const PATH_PREFIX_RE = /^(?:src|docs|tests|scripts|\.github)\//

const ALLOWED_PNPM_SUBCOMMANDS = new Set(['add', 'create', 'dedupe', 'dlx', 'exec', 'help', 'i', 'install', 'payload'])

function collectMarkdownFiles(dir) {
  const result = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      result.push(...collectMarkdownFiles(fullPath))
      continue
    }

    if (entry.isFile() && entry.name.endsWith('.md')) {
      result.push(fullPath)
    }
  }

  return result
}

function normalizeLinkTarget(rawTarget) {
  const withoutTitle = rawTarget.split(/\s+"/)[0] ?? rawTarget
  const withoutAnchor = withoutTitle.split('#')[0] ?? withoutTitle
  return withoutAnchor.split('?')[0] ?? withoutAnchor
}

function isIgnoredPathRef(ref) {
  return ref.includes('<') || ref.includes('>') || ref.includes('*')
}

export function checkMarkdownLinks(filePath, content, failures) {
  for (const match of content.matchAll(LINK_RE)) {
    const rawTarget = match[1] ?? ''
    if (!rawTarget || rawTarget.startsWith('http://') || rawTarget.startsWith('https://')) continue
    if (rawTarget.startsWith('mailto:') || rawTarget.startsWith('#')) continue

    const target = normalizeLinkTarget(rawTarget.trim())
    if (!target || isIgnoredPathRef(target)) continue

    if (target.startsWith('/')) {
      failures.push(
        `${path.relative(ROOT, filePath)} -> invalid repo-local markdown link (use a relative path for preview navigation): ${rawTarget}`,
      )
      continue
    }

    const resolved = path.resolve(path.dirname(filePath), target)
    if (!fs.existsSync(resolved)) {
      failures.push(`${path.relative(ROOT, filePath)} -> broken link: ${rawTarget}`)
    }
  }
}

function checkInlinePathRefs(filePath, content, failures) {
  for (const match of content.matchAll(INLINE_CODE_RE)) {
    const value = (match[1] ?? '').trim()
    if (!value || isIgnoredPathRef(value)) continue
    if (!PATH_PREFIX_RE.test(value)) continue

    const clean = value.replace(/[),.;:]+$/, '')
    const resolved = path.join(ROOT, clean)
    if (!fs.existsSync(resolved)) {
      failures.push(`${path.relative(ROOT, filePath)} -> missing path reference: ${value}`)
    }
  }
}

function checkPnpmCommandRefs(filePath, content, scripts, failures) {
  for (const match of content.matchAll(INLINE_CODE_RE)) {
    const value = (match[1] ?? '').trim()
    if (!value.startsWith('pnpm ')) continue

    const tokens = value.split(/\s+/)
    const subcommand = tokens[1]
    if (!subcommand) continue

    if (subcommand === 'run') {
      const scriptName = tokens[2]
      if (!scriptName || !scripts.has(scriptName)) {
        failures.push(`${path.relative(ROOT, filePath)} -> unknown pnpm script: ${value}`)
      }
      continue
    }

    if (scripts.has(subcommand) || ALLOWED_PNPM_SUBCOMMANDS.has(subcommand)) {
      continue
    }

    failures.push(`${path.relative(ROOT, filePath)} -> unknown pnpm command: ${value}`)
  }
}

export function runDocsConsistencyCheck({ rootDir = ROOT } = {}) {
  const docsDir = path.join(rootDir, 'docs')
  const rootReadme = path.join(rootDir, 'README.md')
  const packageJsonPath = path.join(rootDir, 'package.json')
  if (!fs.existsSync(packageJsonPath)) {
    throw new Error('package.json not found at repository root')
  }

  const previousCwd = process.cwd()
  process.chdir(rootDir)

  try {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
    const scriptNames = new Set(Object.keys(pkg.scripts ?? {}))
    const markdownFiles = collectMarkdownFiles(docsDir)
    if (fs.existsSync(rootReadme)) {
      markdownFiles.push(rootReadme)
    }

    const failures = []

    for (const filePath of markdownFiles) {
      const content = fs.readFileSync(filePath, 'utf8')
      checkMarkdownLinks(filePath, content, failures)
      checkInlinePathRefs(filePath, content, failures)
      checkPnpmCommandRefs(filePath, content, scriptNames, failures)
    }

    return {
      failures,
      markdownFiles,
      ok: failures.length === 0,
    }
  } finally {
    process.chdir(previousCwd)
  }
}

function main() {
  const { failures, markdownFiles } = runDocsConsistencyCheck()

  if (failures.length > 0) {
    console.error('Docs consistency check failed:')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exit(1)
  }

  console.log(`Docs consistency check passed (${markdownFiles.length} files).`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
