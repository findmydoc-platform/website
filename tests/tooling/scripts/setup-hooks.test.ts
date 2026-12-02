import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, it } from 'vitest'

const setupScript = path.resolve(import.meta.dirname, '../../../scripts/setup-hooks.mjs')

it('finishes setup in a linked worktree when the shared hooks path is already configured and locked', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'setup-hooks-'))
  const repository = path.join(directory, 'repo')
  const worktree = path.join(directory, 'worktree')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim()

  try {
    mkdirSync(repository)
    git('init', '--quiet')
    git(
      '-c',
      'user.name=Hook test',
      '-c',
      'user.email=hooks@example.test',
      '-c',
      'core.hooksPath=/dev/null',
      'commit',
      '--quiet',
      '--no-gpg-sign',
      '--allow-empty',
      '--message',
      'base',
    )
    git('worktree', 'add', '--quiet', '--detach', worktree)
    git('config', '--local', 'core.hooksPath', '.githooks')

    mkdirSync(path.join(worktree, 'scripts'))
    copyFileSync(setupScript, path.join(worktree, 'scripts', 'setup-hooks.mjs'))
    mkdirSync(path.join(worktree, '.githooks'))
    const hook = path.join(worktree, '.githooks/pre-commit')
    writeFileSync(hook, '#!/bin/sh\n')
    chmodSync(hook, 0o644)
    writeFileSync(path.join(repository, '.git/config.lock'), '', { flag: 'wx' })

    const result = spawnSync(process.execPath, ['scripts/setup-hooks.mjs'], {
      cwd: worktree,
      env: { ...process.env, CI: 'false' },
      encoding: 'utf8',
    })

    expect(result.status, result.stderr).toBe(0)
    expect(git('config', '--local', '--get', 'core.hooksPath')).toBe('.githooks')
    expect(statSync(hook).mode & 0o111).toBe(0o111)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
