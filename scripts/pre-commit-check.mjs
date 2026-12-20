#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const formatExtensions = new Set([
  '.cjs',
  '.css',
  '.html',
  '.js',
  '.json',
  '.jsonc',
  '.jsx',
  '.md',
  '.mdx',
  '.mjs',
  '.scss',
  '.ts',
  '.tsx',
  '.yaml',
  '.yml',
])

const lintExtensions = new Set(['.cjs', '.js', '.jsx', '.mjs', '.ts', '.tsx'])

function run(command, args, { allowFailure = false } = {}) {
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['inherit', 'pipe', 'pipe'],
    }).trim()
  } catch (error) {
    if (allowFailure) return null

    if (error.stdout) process.stdout.write(error.stdout)
    if (error.stderr) process.stderr.write(error.stderr)
    throw error
  }
}

function git(args, options) {
  return run('git', args, options)
}

function getExtension(filePath) {
  const lastDot = filePath.lastIndexOf('.')
  return lastDot === -1 ? '' : filePath.slice(lastDot)
}

function readManifest(revision) {
  const contents = git(['show', revision], { allowFailure: true })
  if (!contents) return null
  try {
    const manifest = JSON.parse(contents)
    return typeof manifest === 'object' && !Array.isArray(manifest) ? manifest : null
  } catch {
    return null
  }
}

function canSkipLockfileUpdate() {
  if (git(['cat-file', '-t', ':pnpm-lock.yaml'], { allowFailure: true }) !== 'blob') return false

  const head = readManifest('HEAD:package.json')
  const index = readManifest(':package.json')
  if (!head || !index) return false

  const { scripts: previousScripts, ...previous } = head
  const { scripts: stagedScripts, ...staged } = index
  return !isDeepStrictEqual(previousScripts, stagedScripts) && isDeepStrictEqual(previous, staged)
}

const stagedFiles = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR'])
  .split('\n')
  .map((filePath) => filePath.trim())
  .filter(Boolean)

if (stagedFiles.length === 0) {
  process.exit(0)
}

const unstagedFiles = new Set(
  git(['diff', '--name-only'])
    .split('\n')
    .map((filePath) => filePath.trim())
    .filter(Boolean),
)

const hookManagedFiles = stagedFiles.filter((filePath) => {
  const extension = getExtension(filePath)
  return formatExtensions.has(extension) || lintExtensions.has(extension) || filePath === 'package.json'
})

const partiallyStagedFiles = hookManagedFiles.filter((filePath) => unstagedFiles.has(filePath))

if (partiallyStagedFiles.length > 0) {
  console.error(
    [
      'pre-commit aborted because the hook would rewrite partially staged files:',
      ...partiallyStagedFiles.map((filePath) => `- ${filePath}`),
      'Stage or stash the remaining hunks, then commit again.',
    ].join('\n'),
  )
  process.exit(1)
}

const lockfileStaged = stagedFiles.includes('pnpm-lock.yaml')
if (stagedFiles.includes('package.json') && !lockfileStaged && !canSkipLockfileUpdate()) {
  console.error('pre-commit aborted because package.json is staged without pnpm-lock.yaml.')
  process.exit(1)
}

if (stagedFiles.some((filePath) => /\.[cm]?[jt]sx?$/u.test(filePath))) {
  console.log('[pre-commit] checking copy keys in staged JS/TS files.')
  run('node', ['scripts/check-ui-copy.mjs', '--staged'])
}

if (lockfileStaged) {
  const dirtyDependencyFiles = ['package.json', 'pnpm-lock.yaml'].filter((filePath) => unstagedFiles.has(filePath))
  if (dirtyDependencyFiles.length > 0) {
    console.error(
      `pre-commit aborted because dedupe would use unstaged dependency changes: ${dirtyDependencyFiles.join(', ')}`,
    )
    process.exit(1)
  }

  const originalLockfile = readFileSync('pnpm-lock.yaml')
  console.log('[pre-commit] checking dependency deduplication.')
  try {
    run('pnpm', ['deps:dedupe:check'])
  } catch (error) {
    const output = `${error.stdout ?? ''}\n${error.stderr ?? ''}`
    const errorCodes = output.match(/\bERR_PNPM_[A-Z0-9_]+\b/g) ?? []
    if (errorCodes.length === 0 || errorCodes.some((code) => code !== 'ERR_PNPM_DEDUPE_CHECK_ISSUES')) {
      console.error('pre-commit aborted: dedupe check failed without a dedupe finding. No repair attempted.')
      process.exit(1)
    }

    console.log('[pre-commit] deduplicating the staged lockfile.')
    try {
      run('pnpm', ['dedupe', '--lockfile-only', '--ignore-scripts'])
    } catch {
      writeFileSync('pnpm-lock.yaml', originalLockfile)
      console.error('pre-commit aborted: dedupe failed. Original lockfile restored; index unchanged.')
      process.exit(1)
    }
    git(['add', '--', 'pnpm-lock.yaml'])
  }
}

const formatTargets = stagedFiles.filter((filePath) => formatExtensions.has(getExtension(filePath)))

if (formatTargets.length > 0) {
  console.log(`[pre-commit] formatting ${formatTargets.length} staged file(s) with Prettier.`)
  run('pnpm', ['exec', 'prettier', '--write', '--ignore-unknown', '--', ...formatTargets])
  git(['add', '--', ...formatTargets])
}

const lintTargets = stagedFiles.filter((filePath) => lintExtensions.has(getExtension(filePath)))

if (lintTargets.length > 0) {
  console.log(`[pre-commit] linting ${lintTargets.length} staged JS/TS file(s).`)
  run('pnpm', ['exec', 'eslint', '--cache', '--max-warnings=0', '--no-warn-ignored', '--', ...lintTargets])
}
