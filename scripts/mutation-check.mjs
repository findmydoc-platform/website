import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, matchesGlob, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { completedResult, digest, summarize } from './mutation-result.mjs'

const registry = 'config/mutation.json'
const main = 'refs/remotes/origin/main'
const evidenceRoot = 'coverage/mutation/registered'
const lockfile = 'pnpm-lock.yaml'
const git = (...args) => execFileSync('git', args, { stdio: ['ignore', 'pipe', 'pipe'] })
const paths = (buffer) => buffer.toString().split('\0').filter(Boolean)

function read(file) {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
}

function required(readInput, file) {
  const content = readInput(file)
  if (content === undefined) throw new Error(`Missing mutation input: ${file}`)
  return content
}

function commit(ref) {
  try {
    return git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`).toString().trim()
  } catch {
    throw new Error(`Cannot resolve mutation base or revision ${ref}. Fetch the branch base or pass --base explicitly.`)
  }
}

function changeSet(baseRef, push) {
  const tip = commit(push ?? 'HEAD')
  const base = git('merge-base', commit(baseRef), tip).toString().trim()
  const diff = (...refs) => paths(git('diff', '--name-only', '--no-renames', '-z', ...refs, '--'))
  if (!push) {
    const untracked = paths(git('ls-files', '--others', '--exclude-standard', '-z'))
    return { changed: new Set([...diff(base), ...diff('--cached', base), ...untracked]), readInput: read }
  }
  const files = new Set(paths(git('ls-tree', '--full-tree', '-r', '--name-only', '-z', tip)))
  return {
    tip,
    changed: new Set(diff(base, tip)),
    readInput: (file) => (files.has(file) ? git('show', `${tip}:${file}`).toString() : undefined),
  }
}

function safePath(file) {
  return (
    typeof file === 'string' &&
    /^(?:[\w.()-]+\/)*[\w.()-]+$/u.test(file) &&
    !file.split('/').some((part) => part === '..' || part === '.')
  )
}

function registrations(data) {
  return Object.entries(data)
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([name, target]) => {
      const [file] = target.mutate?.split(':') ?? []
      if (
        !/^[a-z][a-z0-9-]*$/u.test(name) ||
        !safePath(file) ||
        !Array.isArray(target.tests) ||
        target.tests.length === 0 ||
        !target.tests.every(safePath) ||
        !Array.isArray(target.dependencies) ||
        !target.dependencies.every(safePath) ||
        (target.decisions && (!safePath(target.decisions) || !target.decisions.startsWith('tests/')))
      )
        throw new Error(`Invalid mutation target: ${name}`)
      return [name, { ...target, file }]
    })
}

async function declarative(file, content) {
  const { default: ts } = await import('typescript-legacy')
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest)
  function typeImport(clause) {
    if (!clause || clause.name) return false
    const bindings = clause.namedBindings
    return (
      bindings &&
      ts.isNamedImports(bindings) &&
      bindings.elements.length > 0 &&
      bindings.elements.every((item) => item.isTypeOnly)
    )
  }

  return (
    !source.parseDiagnostics.length &&
    source.statements.every(
      (node) =>
        ts.isTypeAliasDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        (ts.isImportDeclaration(node) && (node.importClause?.isTypeOnly || typeImport(node.importClause))) ||
        (ts.isExportDeclaration(node) &&
          (node.isTypeOnly ||
            node.moduleSpecifier ||
            (node.exportClause &&
              ts.isNamedExports(node.exportClause) &&
              node.exportClause.elements.every((item) => item.isTypeOnly)))) ||
        (ts.canHaveModifiers(node) &&
          ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.DeclareKeyword)),
    )
  )
}

async function affected(changes, policy, all) {
  const targets = registrations(policy.targets)
  const registered = new Set(targets.map(([, target]) => target.file))
  const unclassified = []
  const excluded = []
  for (const file of [...changes.changed].sort()) {
    if (
      registered.has(file) ||
      !/\.[cm]?[jt]sx?$/u.test(file) ||
      !policy.critical.some((pattern) => matchesGlob(file, pattern))
    )
      continue
    const content = changes.readInput(file)
    if (content === undefined || (await declarative(file, content))) continue
    if (Object.hasOwn(policy.exclusions, file) && policy.exclusions[file]?.trim()) excluded.push(file)
    else unclassified.push(file)
  }
  if (unclassified.length) {
    throw new Error(
      `Unclassified critical files. Register a mutation target or record an exclusion in ${registry}.\n${unclassified.join('\n')}`,
    )
  }
  const selected = targets.filter(
    ([, target]) =>
      all ||
      [registry, ...policy.sharedInputs, target.file, ...target.tests, ...target.dependencies, target.decisions].some(
        (file) => changes.changed.has(file),
      ),
  )
  return { selected, excluded }
}

function decisionEntries(path, readInput) {
  if (!path) return {}
  const data = JSON.parse(required(readInput, path))
  for (const [id, entry] of Object.entries(data)) {
    if (
      !/^[a-z][a-z0-9-]*$/u.test(id) ||
      !/^[\da-f]{64}$/u.test(entry.sourceSha256) ||
      !entry.reason?.trim() ||
      (entry.kind !== 'equivalent' && (entry.kind !== 'deferred' || !entry.owner?.trim())) ||
      !Number.isInteger(entry.mutant?.line) ||
      !Number.isInteger(entry.mutant?.column) ||
      typeof entry.mutant?.mutatorName !== 'string' ||
      typeof entry.mutant?.replacement !== 'string'
    )
      throw new Error(`Invalid mutation decision ${id} in ${path}`)
  }
  return data
}

function fingerprints(target, inputKeys, readInput) {
  const source = required(readInput, target.file)
  const key = digest(
    JSON.stringify([
      process.version,
      process.platform,
      process.arch,
      target.mutate,
      target.tests,
      inputKeys.map((file) => [file, digest(required(readInput, file))]),
      source,
    ]),
  )
  return { source, key }
}

function runAtRevision(tip, run) {
  if (!tip) return run(process.cwd())
  const directory = mkdtempSync(join(tmpdir(), 'website-mutation-'))
  try {
    const snapshot = join(directory, 'snapshot')
    const archive = join(directory, 'snapshot.tar')
    mkdirSync(snapshot)
    git('archive', '--format=tar', `--output=${archive}`, tip)
    execFileSync('tar', ['-xf', archive, '-C', snapshot])
    symlinkSync(resolve('node_modules'), join(snapshot, 'node_modules'), 'dir')
    return run(snapshot)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function resultFor(name, target, changes, sharedInputs, reportOnly) {
  const inputKeys = [...new Set([lockfile, ...sharedInputs, ...target.tests, ...target.dependencies])].sort()
  const { source, key } = fingerprints(target, inputKeys, changes.readInput)
  const logicInputs = [
    ...new Set([target.file, ...target.dependencies.filter((file) => file.startsWith('src/'))]),
  ].sort()
  const sourceSha256 = digest(JSON.stringify(logicInputs.map((file) => [file, required(changes.readInput, file)])))
  const summary = (result) =>
    summarize(name, target, result, sourceSha256, decisionEntries(target.decisions, changes.readInput))
  const directory = resolve(evidenceRoot, name)
  const evidence = join(directory, 'evidence.json')
  let previous
  try {
    previous = JSON.parse(read(evidence) ?? 'null')
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  const result = previous?.key === key && completedResult(previous.report, target.file, source, target.tests)
  if (result) return summary(result)
  if (changes.tip && changes.tip !== commit('HEAD')) {
    throw new Error(
      `Missing or stale mutation report for ${name}. Check out ${changes.tip} and run pnpm test:mutation:check --push ${changes.tip}.`,
    )
  }
  if (reportOnly)
    throw new Error(
      `Missing or stale mutation report for ${name}. Run pnpm test:mutation:check with the same selection.`,
    )
  if (read('node_modules/.pnpm/lock.yaml') !== required(changes.readInput, lockfile)) {
    throw new Error('Install dependencies from the selected revision with pnpm install --frozen-lockfile.')
  }

  mkdirSync(directory, { recursive: true })
  const output = mkdtempSync(join(directory, 'run-'))
  try {
    console.error(`Checking mutations for ${name}.`)
    runAtRevision(changes.tip, (cwd) =>
      execFileSync(
        process.execPath,
        [
          'scripts/mutation-test.mjs',
          '--output',
          output,
          '--mutate',
          target.mutate,
          ...target.tests.flatMap((file) => ['--testFiles', file]),
        ],
        { cwd, stdio: ['ignore', 'inherit', 'inherit'] },
      ),
    )
    if (
      key !== fingerprints(target, inputKeys, changes.readInput).key ||
      read('node_modules/.pnpm/lock.yaml') !== required(changes.readInput, lockfile)
    )
      throw new Error('Mutation inputs changed during testing. Retry the check.')
    const report = JSON.parse(required(read, join(output, 'mutation.json')))
    const finished = completedResult(report, target.file, source, target.tests)
    if (!finished) {
      const statuses = report.files?.[target.file]?.mutants?.map(({ status }) => status) ?? []
      throw new Error(
        `Incomplete mutation result for ${name}. Reported statuses: ${[...new Set(statuses)].sort().join(', ') || 'none'}.`,
      )
    }
    const next = join(output, 'evidence.json')
    writeFileSync(next, JSON.stringify({ key, report }))
    renameSync(next, evidence)
    return summary(finished)
  } finally {
    rmSync(output, { recursive: true, force: true })
  }
}

try {
  const { values } = parseArgs({
    options: {
      all: { type: 'boolean' },
      base: { type: 'string' },
      push: { type: 'string' },
      report: { type: 'boolean' },
      'pr-body': { type: 'string' },
    },
  })
  if (values['pr-body'] && !values.report) throw new Error('Use test:mutation:report to update a PR body.')
  const changes = changeSet(values.base ?? main, values.push)
  const revisionPolicy = changes.readInput(registry)
  const policy = JSON.parse(revisionPolicy ?? required(read, registry))
  const { selected, excluded } = await affected(changes, policy, values.all)
  if (revisionPolicy === undefined && (selected.length || changes.changed.has(registry))) {
    throw new Error(
      'The outgoing revision requires mutation validation. Include the mutation workflow in that revision.',
    )
  }
  const rows = selected.map(([name, target]) => resultFor(name, target, changes, policy.sharedInputs, values.report))
  const exclusions = excluded.length
    ? ` [File exclusions](${registry}) for ${excluded.map((file) => `\`${file}\``).join(', ')}.`
    : ''
  const line =
    (rows.length
      ? `- [x] Mutation testing: ${rows.join(', ')}`
      : '- [ ] Mutation testing: Not applicable. No affected mutation targets.') + exclusions
  if (values['pr-body']) {
    const body = required(read, values['pr-body'])
    const marker = /^- \[[ x]\] Mutation testing:.*$/gm
    if (body.match(marker)?.length !== 1) throw new Error('Expected one mutation testing row in the PR body.')
    writeFileSync(
      values['pr-body'],
      body.replace(marker, () => line),
    )
  }
  console.log(line)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
