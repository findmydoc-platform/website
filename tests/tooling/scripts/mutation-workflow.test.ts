import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const source = 'src/access/publication.ts'
const dependency = 'src/access/staff.ts'
const suite = 'tests/unit/publication.test.ts'
const decisionsFile = 'tests/unit/publication.decisions.json'
const installedLock = 'node_modules/.pnpm/lock.yaml'
const reportLine = '- [x] Mutation testing: publication (1 baseline tests passed, 1 killed, 0 equivalent, 0 deferred)'
const skipLine = '- [ ] Mutation testing: Not applicable. No affected mutation targets.'
const repository = resolve(import.meta.dirname, '../../..')
let root: string

function command(executable: string, args: string[], input?: string) {
  return spawnSync(executable, args, { cwd: root, encoding: 'utf8', input })
}

function git(...args: string[]) {
  const result = command('git', args)
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout.trim()
}

function write(file: string, text: string) {
  const path = join(root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

function nodeCheck(...args: string[]) {
  return spawnSync(process.execPath, ['scripts/mutation-check.mjs', ...args], { cwd: root, encoding: 'utf8' })
}

function runCount() {
  return readFileSync(join(root, 'coverage/attempts'), 'utf8').trim().split('\n').length
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'website-mutation-test-'))
  git('init', '--quiet', '--initial-branch=main')
  git('config', 'user.email', 'mutation@example.test')
  git('config', 'user.name', 'Mutation Test')
  git('config', 'core.hooksPath', '/dev/null')
  write('.gitignore', '/coverage/\n/node_modules/\n')
  write('pnpm-lock.yaml', '{}\n')
  write(installedLock, '{}\n')
  symlinkSync(resolve(repository, 'node_modules/typescript-legacy'), join(root, 'node_modules/typescript-legacy'))
  write(
    'config/mutation.json',
    JSON.stringify({
      critical: ['src/access/**'],
      sharedInputs: ['pnpm-lock.yaml'],
      targets: {
        publication: { mutate: source, tests: [suite], dependencies: [dependency], decisions: decisionsFile },
      },
      exclusions: { 'src/access/bridge.ts': 'This file only forwards framework transport options.' },
    }),
  )
  write(source, 'export const published = () => true\n')
  write(dependency, 'export const staff = () => true\n')
  write(suite, 'test-owned fixture\n')
  write(decisionsFile, '{}')
  write('status.txt', 'Killed')
  write('README.md', 'Base\n')
  mkdirSync(join(root, 'scripts'))
  for (const script of ['mutation-check.mjs', 'mutation-result.mjs']) {
    cpSync(join(repository, 'scripts', script), join(root, 'scripts', script))
  }
  write(
    'scripts/mutation-test.mjs',
    `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const reportDir = args[args.indexOf('--output') + 1]
const file = args[args.indexOf('--mutate') + 1]
const suite = args[args.indexOf('--testFiles') + 1]
const source = readFileSync(file, 'utf8')
const status = readFileSync('status.txt', 'utf8')
mkdirSync(${JSON.stringify(join(root, 'coverage'))}, { recursive: true })
appendFileSync(${JSON.stringify(join(root, 'coverage/attempts'))}, JSON.stringify({ source, status }) + '\\n')
if (status === 'FailedBaseline') process.exit(1)
const result = {
  schemaVersion: '1.0',
  files: { [file]: { source, mutants: [{ id: '0', status, location: { start: { line: 1, column: 32 } }, mutatorName: 'BooleanLiteral', replacement: 'false' }] } },
  testFiles: { [suite]: { tests: status === 'Incomplete' ? [] : [{ id: '0', name: 'fixture' }] } },
}
writeFileSync(reportDir + '/mutation.json', JSON.stringify(result))
writeFileSync(reportDir + '/incremental.json', JSON.stringify(result))
`,
  )
  git('add', '.')
  git('commit', '--quiet', '--message=base')
  git('update-ref', 'refs/remotes/origin/main', 'HEAD')
  git('switch', '--quiet', '--create', 'feature')
})

afterEach(() => rmSync(root, { force: true, recursive: true }))

describe('local mutation workflow', () => {
  test('selects a named dependency change and reuses the result across unrelated edits', () => {
    write(dependency, 'export const staff = () => false\n')

    const result = nodeCheck()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(reportLine)
    write('README.md', 'Unrelated\n')
    expect(nodeCheck().stdout.trim()).toBe(reportLine)
    expect(runCount()).toBe(1)
  })
})

describe('mutation selection and results', () => {
  test.each([source, suite])('reruns when %s changes and report cannot reuse stale evidence', (file) => {
    write(file, 'export const fixture = () => true\n')
    expect(nodeCheck().status).toBe(0)

    write(file, 'export const fixture = () => false\n')
    const stale = nodeCheck('--report')
    expect(stale.status).toBe(1)
    expect(stale.stderr).toContain('Missing or stale mutation report')
    expect(runCount()).toBe(1)
    expect(nodeCheck().status).toBe(0)
    expect(runCount()).toBe(2)
  })

  test('a direct re-export, type declaration and unrelated changes do not start a runner', () => {
    write('src/access/bridge-types.ts', 'import type { Other } from "./staff"\nexport type Scope = Other\n')
    write('src/access/barrel.ts', 'export { staff } from "./staff"\n')
    write('README.md', 'Edited documentation\n')

    expect(nodeCheck().stdout.trim()).toBe(skipLine)
  })

  test('a re-export with executable logic requires classification', () => {
    write('src/access/barrel.ts', 'export { staff } from "./staff"\nexport const run = () => true\n')
    const blocked = nodeCheck()
    expect(blocked.status).toBe(1)
    expect(blocked.stderr).toContain('src/access/barrel.ts')

    rmSync(join(root, 'src/access/barrel.ts'))
    write('src/access/bridge.ts', 'export const run = () => true\n')
    const excluded = nodeCheck('--report')
    expect(excluded.status).toBe(0)
    expect(excluded.stdout).toContain('[File exclusions](config/mutation.json) for `src/access/bridge.ts`')
  })

  test.each(['FailedBaseline', 'Incomplete', 'Timeout', 'RuntimeError', 'NoCoverage', 'Survived'])(
    '%s blocks the check',
    (status) => {
      write('status.txt', status)
      write(dependency, 'export const staff = () => false\n')
      expect(nodeCheck().status).toBe(1)
      expect(nodeCheck('--report').status).toBe(1)
    },
  )

  test('a current equivalence entry links to its decision and changing source invalidates it', () => {
    const original = 'export const published = () => true\n'
    const decision = {
      kind: 'equivalent',
      sourceSha256: createHash('sha256').update(original).digest('hex'),
      mutant: { line: 1, column: 32, mutatorName: 'BooleanLiteral', replacement: 'false' },
      reason: 'Fixture equivalence rationale.',
    }
    write('status.txt', 'Survived')
    write(dependency, 'export const staff = () => false\n')
    expect(nodeCheck().status).toBe(1)

    write(decisionsFile, JSON.stringify({ 'fixture-rule': decision }))
    const first = nodeCheck('--report')
    expect(first.status, first.stderr).toBe(0)
    expect(first.stdout.trim()).toBe(
      `- [x] Mutation testing: publication (1 baseline tests passed, 0 killed, 1 equivalent, 0 deferred) [fixture-rule](${decisionsFile})`,
    )
    write('pr.md', `# Validation\n${skipLine}\n`)
    expect(nodeCheck('--report', '--pr-body', 'pr.md').stdout).toBe(first.stdout)
    expect(readFileSync(join(root, 'pr.md'), 'utf8')).toBe(`# Validation\n${first.stdout}`)
    expect(runCount()).toBe(1)

    write(source, 'export const published = () => false\n')
    const stale = nodeCheck()
    expect(stale.status).toBe(1)
    expect(stale.stderr).toContain('Survived src/access/publication.ts:1:32')
  })

  test('a deferred gap requires a reason and an owner', () => {
    write('status.txt', 'Survived')
    const decision = {
      kind: 'deferred',
      sourceSha256: createHash('sha256')
        .update(readFileSync(join(root, source)))
        .digest('hex'),
      mutant: { line: 1, column: 32, mutatorName: 'BooleanLiteral', replacement: 'false' },
      reason: 'Fixture deferral rationale.',
    }
    write(decisionsFile, JSON.stringify({ 'fixture-gap': decision }))
    expect(nodeCheck().status).toBe(1)

    write(decisionsFile, JSON.stringify({ 'fixture-gap': { ...decision, owner: 'Fixture owner' } }))
    const deferred = nodeCheck()
    expect(deferred.status, deferred.stderr).toBe(0)
    expect(deferred.stdout).toContain('1 deferred) [fixture-gap]')
  })
})

describe('outgoing mutation check', () => {
  function hook(input: string) {
    const bin = join(root, 'bin')
    mkdirSync(bin, { recursive: true })
    write('bin/pnpm', '#!/usr/bin/env bash\nexit 0\n')
    command('chmod', ['+x', join(bin, 'pnpm')])
    write('scripts/payload-migration-warning.sh', 'warn_new_payload_migrations() { return 0; }\n')
    return spawnSync('bash', [join(repository, '.githooks/pre-push'), 'origin', 'fixture'], {
      cwd: root,
      encoding: 'utf8',
      input,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    })
  }

  test('the hook tests an outgoing tip using committed files even when the checkout differs', () => {
    const outgoingSource = 'export const published = () => false\n'
    write(source, outgoingSource)
    git('add', source)
    git('commit', '--quiet', '--message=outgoing')
    const tip = git('rev-parse', 'HEAD')
    git('switch', '--quiet', 'main')
    write(source, 'export const published = () => null\n')

    const result = hook(`refs/heads/feature ${tip} refs/heads/feature ${'0'.repeat(tip.length)}\n`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(reportLine)
    expect(readFileSync(join(root, 'coverage/attempts'), 'utf8')).toContain(JSON.stringify(outgoingSource))
  })

  test('the hook blocks a completed outgoing run with an unresolved survivor', () => {
    write(dependency, 'export const staff = () => false\n')
    write('status.txt', 'Survived')
    git('add', dependency, 'status.txt')
    git('commit', '--quiet', '--message=outgoing')
    const tip = git('rev-parse', 'HEAD')

    const result = hook(`refs/heads/feature ${tip} refs/heads/feature ${'0'.repeat(tip.length)}\n`)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Unresolved mutation results')
  })

  test('the hook skips an unrelated branch created before the mutation registry', () => {
    git('add', 'README.md')
    git('switch', '--quiet', '--create', 'older')
    git('rm', '--quiet', 'config/mutation.json')
    git('commit', '--quiet', '--message=older-base')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    write('README.md', 'Older branch documentation\n')
    git('add', 'README.md')
    git('commit', '--quiet', '--message=docs')
    const tip = git('rev-parse', 'HEAD')
    git('switch', '--quiet', 'feature')

    const result = hook(`refs/heads/older ${tip} refs/heads/older ${'0'.repeat(tip.length)}\n`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(skipLine)
  })

  test('the hook skips an unrelated outgoing tip despite an unclassified working-tree file', () => {
    write('README.md', 'Only documentation changed\n')
    git('add', 'README.md')
    git('commit', '--quiet', '--message=docs')
    write('src/access/unclassified.ts', 'export const hidden = () => true\n')
    const tip = git('rev-parse', 'HEAD')

    const result = hook(`refs/heads/feature ${tip} refs/heads/feature ${'0'.repeat(tip.length)}\n`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(skipLine)
  })
})
