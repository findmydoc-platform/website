import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

const source = 'src/access/publication.ts'
const dependency = 'src/access/staff.ts'
const suite = 'tests/unit/publication.test.ts'
const fixtureConfig = 'vitest.mutation.config.ts'
const original = 'export const published = () => true\n'
const decisionsFile = 'tests/unit/publication.decisions.json'
const fileExclusion = ' [File exclusions](config/mutation.json) for `src/access/staff.ts`.'
const installedLock = 'node_modules/.pnpm/lock.yaml'
const reportLine = '- [x] Mutation testing: publication (baseline passed, 1 killed, 0 equivalent, 0 deferred)'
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
      sharedInputs: ['pnpm-lock.yaml', fixtureConfig],
      targets: {
        publication: { mutate: source, tests: [suite], dependencies: [dependency], decisions: decisionsFile },
      },
      exclusions: {
        [dependency]: 'Covered by the staff behavior tests.',
        'src/access/bridge.ts': 'This file only forwards framework transport options.',
      },
    }),
  )
  write(source, original)
  write(fixtureConfig, 'export default {}\n')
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
    `import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const reportDir = args[args.indexOf('--output') + 1]
const file = args[args.indexOf('--mutate') + 1].split(':')[0]
const suites = args.flatMap((arg, index) => arg === '--testFiles' ? [args[index + 1]] : [])
const source = readFileSync(file, 'utf8')
const incremental = reportDir + '/incremental.json'
const status = existsSync(incremental)
  ? JSON.parse(readFileSync(incremental, 'utf8')).files[file].mutants[0].status
  : readFileSync('status.txt', 'utf8')
mkdirSync(${JSON.stringify(join(root, 'coverage'))}, { recursive: true })
appendFileSync(${JSON.stringify(join(root, 'coverage/attempts'))}, JSON.stringify({ source, status }) + '\\n')
if (status === 'FailedBaseline') process.exit(1)
const result = {
  schemaVersion: '1.0',
  files: { [file]: { source, mutants: [{ id: '0', status, location: { start: { line: 1, column: 32 } }, mutatorName: 'BooleanLiteral', replacement: 'false' }] } },
  testFiles: Object.fromEntries(suites.map((suite) => [suite, { tests: status === 'Incomplete' ? [] : [{ id: '0', name: 'fixture' }] }])),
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
    expect(result.stdout.trim()).toBe(reportLine + fileExclusion)
    write('README.md', 'Unrelated\n')
    expect(nodeCheck().stdout.trim()).toBe(reportLine + fileExclusion)
    expect(runCount()).toBe(1)
  })
})

describe('mutation selection and results', () => {
  test.each([source, suite, dependency, fixtureConfig])(
    'reruns without incremental results when %s changes',
    (file) => {
      expect(nodeCheck('--all').status).toBe(0)
      write(file, `${file === source ? original : ''}export const changed = true\n`)
      write('status.txt', 'Survived')
      const stale = nodeCheck('--report')
      expect(stale.status).toBe(1)
      expect(stale.stderr).toContain('Missing or stale mutation report')
      expect(runCount()).toBe(1)
      const checked = nodeCheck()
      expect(checked.status).toBe(1)
      expect(checked.stderr).toContain('Survived')
      expect(runCount()).toBe(2)
    },
  )

  test.each([
    'src/features/transactionalEmail/patientVerification.ts',
    'src/features/transactionalEmail/worker.ts',
    'src/features/transactionalEmail/delivery.ts',
  ])('a single change to %s selects password-reset using the real registry', (inputFile) => {
    const registryPath = 'config/mutation.json'
    const registry = JSON.parse(readFileSync(join(repository, registryPath), 'utf8'))
    const target = registry.targets['password-reset']
    for (const input of [
      target.mutate.split(':')[0],
      ...target.dependencies,
      ...target.tests,
      ...registry.sharedInputs,
      inputFile,
    ]) {
      if (!existsSync(join(root, input))) write(input, 'export {}\n')
    }
    write(registryPath, JSON.stringify(registry))
    git('add', '.')
    git('commit', '--quiet', '--message=recovery-fixture')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')

    write('README.md', 'Unrelated\n')
    expect(nodeCheck().stdout.trim()).toBe(skipLine)

    write(inputFile, 'export const callback = () => "/fixture"\n')
    const result = nodeCheck()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('password-reset (baseline passed')
    expect(runCount()).toBe(1)
  })

  test('a named dependency in a critical area still requires classification when changed', () => {
    const registryPath = 'config/mutation.json'
    const registry = JSON.parse(readFileSync(join(root, registryPath), 'utf8'))
    delete registry.exclusions[dependency]
    write(registryPath, JSON.stringify(registry))
    write(dependency, 'export const staff = () => false\n')
    const result = nodeCheck()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Unclassified critical files')
    expect(result.stderr).toContain(dependency)
  })

  test('a direct re-export, type declaration and unrelated changes do not start a runner', () => {
    write('src/access/bridge-types.ts', 'import type { Other } from "./staff"\nexport type Scope = Other\n')
    write('src/access/barrel.ts', 'export { staff } from "./staff"\n')
    write('README.md', 'Edited documentation\n')

    expect(nodeCheck().stdout.trim()).toBe(skipLine)
  })

  test('local exports and imports with only inline type specifiers require no runtime classification', () => {
    write(
      'src/access/types.ts',
      'import { type Other, type Staff } from "./staff"\nexport { type Other, type Staff }\n',
    )
    expect(nodeCheck().stdout.trim()).toBe(skipLine)
  })

  test.each([
    'import "./staff"',
    'import {} from "./staff"',
    'import { type Other, staff } from "./staff"',
    'import staff, { type Other } from "./staff"',
    'export { type Other, staff }',
  ])('keeps runtime bindings subject to classification for %s', (statement) => {
    write('src/access/runtime.ts', statement)
    const result = nodeCheck()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('src/access/runtime.ts')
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

  test('a current equivalence entry links to its decision and changing a named dependency invalidates it', () => {
    write('status.txt', 'Survived')
    write(dependency, 'export const staff = () => false\n')
    const blocked = nodeCheck()
    expect(blocked.status).toBe(1)
    const sourceSha256 = /Logic SHA-256: ([a-f0-9]{64})/u.exec(blocked.stderr)?.[1]
    const decision = {
      kind: 'equivalent',
      sourceSha256,
      mutant: { line: 1, column: 32, mutatorName: 'BooleanLiteral', replacement: 'false' },
      reason: 'Fixture equivalence rationale.',
    }
    write(decisionsFile, JSON.stringify({ 'fixture-rule': decision }))
    const first = nodeCheck('--report')
    expect(first.status, first.stderr).toBe(0)
    expect(first.stdout.trim()).toBe(
      `- [x] Mutation testing: publication (baseline passed, 0 killed, 1 equivalent, 0 deferred) [fixture-rule](${decisionsFile})${fileExclusion}`,
    )
    write('pr.md', `# Validation\n${skipLine}\n`)
    expect(nodeCheck('--report', '--pr-body', 'pr.md').stdout).toBe(first.stdout)
    expect(readFileSync(join(root, 'pr.md'), 'utf8')).toBe(`# Validation\n${first.stdout}`)
    expect(runCount()).toBe(1)

    write(dependency, 'export const staff = () => null\n')
    const stale = nodeCheck()
    expect(stale.status).toBe(1)
    expect(stale.stderr).toContain('Survived src/access/publication.ts:1:32')
  })

  test('a deferred gap requires a reason and an owner', () => {
    write('status.txt', 'Survived')
    const blocked = nodeCheck('--all')
    const sourceSha256 = /Logic SHA-256: ([a-f0-9]{64})/u.exec(blocked.stderr)?.[1]
    const decision = {
      kind: 'deferred',
      sourceSha256,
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

  test('the hook tests the checked-out tip using committed files even when the checkout differs', () => {
    const outgoingSource = 'export const published = () => false\n'
    write(source, outgoingSource)
    git('add', source)
    git('commit', '--quiet', '--message=outgoing')
    const tip = git('rev-parse', 'HEAD')
    write(source, 'export const published = () => null\n')
    write('status.txt', 'FailedBaseline')

    const result = hook(`refs/heads/feature ${tip} refs/heads/feature ${'0'.repeat(tip.length)}\n`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe(reportLine)
    expect(readFileSync(join(root, 'coverage/attempts'), 'utf8')).toContain(JSON.stringify(outgoingSource))
  })

  test('the hook requires deliberate checkout for missing off-HEAD evidence and reuses exact evidence afterwards', () => {
    write(source, 'export const published = () => false\n')
    write('pnpm-lock.yaml', 'different revision\n')
    git('add', source, 'pnpm-lock.yaml')
    git('commit', '--quiet', '--message=outgoing')
    const tip = git('rev-parse', 'HEAD')
    const outgoing = `refs/heads/feature ${tip} refs/heads/feature ${'0'.repeat(tip.length)}\n`
    git('switch', '--quiet', 'main')

    const result = hook(outgoing)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`Check out ${tip}`)
    expect(existsSync(join(root, 'coverage/attempts'))).toBe(false)

    git('switch', '--quiet', 'feature')
    write(installedLock, 'different revision\n')
    expect(hook(outgoing).status).toBe(0)
    git('switch', '--quiet', 'main')
    write(installedLock, '{}\n')
    expect(hook(outgoing).stdout.trim()).toBe(reportLine)
    expect(runCount()).toBe(1)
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
