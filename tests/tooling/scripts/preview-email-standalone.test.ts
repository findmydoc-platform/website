import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'

it('runs all five operations from a copied skill with only Node and the Vercel CLI', { timeout: 20000 }, () => {
  const home = mkdtempSync(join(tmpdir(), 'preview-email-'))
  try {
    const skill = join(home, 'standalone skill')
    cpSync('.codex/skills/preview-email', skill, { recursive: true })
    const fixture = join(import.meta.dirname, 'fixtures', 'preview-email')
    cpSync(join(fixture, 'vercel.mjs'), join(home, 'vercel'))
    cpSync(join(fixture, 'status.mjs'), join(home, 'status.mjs'))
    // Do not inherit the Website environment, user credentials or the real Vercel executable.
    const environment: Partial<NodeJS.ProcessEnv> = { HOME: home, PATH: home + ':' + dirname(process.execPath) }
    const run = (command: string, input = '') => {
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
      expect(result.status, result.stderr).toBe(0)
      expect(result.stderr).toBe('')
      if (command !== 'list') expect(result.stdout).not.toContain('@')
      return JSON.parse(result.stdout)
    }
    const mailbox = 'alice+qa@example.test'
    expect(run('list').recipients).toEqual([])
    expect(run('add', mailbox)).toMatchObject({ outcome: 'changed', changedCount: 1 })
    expect(run('list').recipients).toEqual([mailbox])
    expect(run('status').outcome).toBe('different')
    expect(run('check', mailbox).outcome).toBe('pending-addition')
    expect(run('remove', mailbox)).toMatchObject({ outcome: 'changed', finalRemoval: true })
    expect(readFileSync(join(home, 'writes'), 'utf8')).toBe('POST PATCH ')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
