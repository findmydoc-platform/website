import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it } from 'vitest'

const homes: string[] = []
afterEach(() => {
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true })
})

function standaloneSkill() {
  const home = mkdtempSync(join(tmpdir(), 'preview-email-'))
  homes.push(home)
  const skill = join(home, 'standalone skill')
  cpSync('.codex/skills/preview-email', skill, { recursive: true })
  const fixture = join(import.meta.dirname, 'fixtures', 'preview-email')
  cpSync(join(fixture, 'vercel.mjs'), join(home, 'vercel'))
  cpSync(join(fixture, 'status.mjs'), join(home, 'status.mjs'))
  // Do not inherit the Website environment, user credentials or the real Vercel executable.
  const environment: Partial<NodeJS.ProcessEnv> = { HOME: home, PATH: home + ':' + dirname(process.execPath) }
  const run = (command: string, input = '', exitCode = 0) => {
    const result = spawnSync(
      process.execPath,
      ['--import', join(home, 'status.mjs'), join(skill, 'scripts/preview-email.mjs'), command, '--json'],
      {
        cwd: home,
        input,
        encoding: 'utf8',
        timeout: 10000,
        env: environment as NodeJS.ProcessEnv,
      },
    )
    expect(result.status, result.stderr).toBe(exitCode)
    expect(result.stderr).toBe('')
    if (command !== 'list') expect(result.stdout).not.toContain('@')
    return JSON.parse(result.stdout)
  }
  return { home, run }
}

it.each(['shared-settings', 'project-settings'])(
  'reports denied reads of %s without exposing the provider response',
  (resource) => {
    const { home, run } = standaloneSkill()
    writeFileSync(join(home, 'deny'), resource)
    expect(run('list', '', 1)).toEqual({ outcome: 'access-denied', resource, operation: 'read' })
    expect(existsSync(join(home, 'writes'))).toBe(false)
  },
)

it.each([
  ['write', 'write'],
  ['verification', 'read'],
])('keeps the result uncertain when Vercel denies the %s', (stage, operation) => {
  const { home, run } = standaloneSkill()
  writeFileSync(join(home, 'deny'), stage)
  expect(run('add', 'bob@example.test', 1)).toEqual({
    outcome: 'uncertain',
    reason: 'access-denied',
    resource: 'project-settings',
    operation,
  })
  const writes = join(home, 'writes')
  expect(existsSync(writes) ? readFileSync(writes, 'utf8') : '').toBe(stage === 'write' ? '' : 'POST ')
})

it('runs all five operations from a copied skill with only Node and the Vercel CLI', { timeout: 20000 }, () => {
  const { home, run } = standaloneSkill()
  const mailbox = 'alice+qa@example.test'
  expect(run('list').recipients).toEqual([])
  expect(run('add', mailbox)).toMatchObject({ outcome: 'changed', changedCount: 1 })
  expect(run('list').recipients).toEqual([mailbox])
  expect(run('status').outcome).toBe('different')
  expect(run('check', mailbox).outcome).toBe('pending-addition')
  expect(run('remove', mailbox)).toMatchObject({ outcome: 'changed', finalRemoval: true })
  expect(readFileSync(join(home, 'writes'), 'utf8')).toBe('POST PATCH ')
})
