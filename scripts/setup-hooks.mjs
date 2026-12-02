#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')
const hooksDir = path.join(repoRoot, '.githooks')

const runGit = (args) =>
  execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()

function readHooksPath() {
  try {
    return runGit(['config', '--local', '--get', 'core.hooksPath'])
  } catch (error) {
    if (error.status !== 1) throw error
  }
}

async function configureHooksPath() {
  // Linked worktrees share the repository config and can run prepare concurrently.
  const retryDelaysMs = [50, 100, 200, 400]
  if (readHooksPath() === '.githooks') return

  for (const delay of [...retryDelaysMs, undefined]) {
    try {
      runGit(['config', '--local', 'core.hooksPath', '.githooks'])
      return
    } catch (error) {
      if (!/could not lock config file .+: File exists/.test(error.stderr)) throw error
      if (readHooksPath() === '.githooks') return
      if (delay === undefined) throw error
      await setTimeout(delay)
    }
  }
}

if (process.env.CI === 'true') {
  console.log('[hooks] skipping hook installation in CI.')
  process.exit(0)
}

try {
  if (runGit(['rev-parse', '--is-inside-work-tree']) !== 'true') {
    console.log('[hooks] skipping hook installation outside a Git worktree.')
    process.exit(0)
  }
} catch {
  console.log('[hooks] skipping hook installation outside a Git worktree.')
  process.exit(0)
}

if (!fs.existsSync(hooksDir)) {
  console.log('[hooks] skipping hook installation because .githooks is missing.')
  process.exit(0)
}

await configureHooksPath()

for (const entry of fs.readdirSync(hooksDir, { withFileTypes: true })) {
  if (!entry.isFile()) continue

  const hookPath = path.join(hooksDir, entry.name)
  fs.chmodSync(hookPath, 0o755)
}

console.log('[hooks] configured core.hooksPath=.githooks')
