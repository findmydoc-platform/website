import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const repositoryRoot = path.resolve(import.meta.dirname, '../../..')
const temporaryDirectories: string[] = []

function runBootstrap(pnpmScript: string, sandbox: 'stub' | 'real' | 'missing' = 'stub') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-bootstrap-test-'))
  temporaryDirectories.push(directory)
  const log = path.join(directory, 'invocation')
  fs.writeFileSync(path.join(directory, 'pnpm'), pnpmScript, { mode: 0o755 })
  fs.writeFileSync(path.join(directory, 'git'), '#!/bin/sh\nexit 99\n', { mode: 0o755 })
  if (sandbox === 'stub') {
    fs.writeFileSync(path.join(directory, 'sandbox-exec'), '#!/bin/sh\nshift 2\nexec "$@"\n', { mode: 0o755 })
  }
  if (sandbox === 'missing') fs.symlinkSync('/usr/bin/dirname', path.join(directory, 'dirname'))
  const result = spawnSync('/bin/bash', [path.join(repositoryRoot, 'scripts/codex-bootstrap.sh')], {
    cwd: directory,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: sandbox === 'missing' ? directory : `${directory}:${process.env.PATH ?? ''}`,
      TEST_LOG: log,
    },
  })
  return { result, log }
}

afterEach(() => {
  for (const directory of temporaryDirectories) fs.rmSync(directory, { recursive: true, force: true })
  temporaryDirectories.length = 0
})

describe('Codex bootstrap', () => {
  it('installs the locked dependencies from the repository root without Git operations', () => {
    const { result, log } = runBootstrap('#!/bin/sh\nprintf "%s\\n" "$PWD" "$@" > "$TEST_LOG"\n')
    expect(result.status).toBe(0)
    expect(fs.readFileSync(log, 'utf8').trim().split('\n')).toEqual([
      repositoryRoot,
      'install',
      '--offline',
      '--frozen-lockfile',
    ])
  })

  it('propagates installation failures', () => {
    const { result } = runBootstrap('#!/bin/sh\nexit 42\n')
    expect(result.status).toBe(42)
  })

  it('fails without a sandbox before installing dependencies', () => {
    const { result, log } = runBootstrap('#!/bin/sh\ntouch "$TEST_LOG"\n', 'missing')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Offline setup requires macOS sandbox-exec')
    expect(fs.existsSync(log)).toBe(false)
  })

  it.skipIf(process.platform !== 'darwin')('blocks network access from installation subprocesses', () => {
    const probe = `#!/bin/sh
node -e "const net = require('node:net'); const socket = net.connect(9, '127.0.0.1'); socket.on('error', error => process.exit(error.code === 'EPERM' || error.code === 'EACCES' ? 0 : 1)); socket.on('connect', () => process.exit(1));"
`
    const { result } = runBootstrap(probe, 'real')
    expect(result.status, result.stderr).toBe(0)
  })
})
