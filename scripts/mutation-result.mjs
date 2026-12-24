import { createHash } from 'node:crypto'

export const digest = (data) => createHash('sha256').update(data).digest('hex')

export function completedResult(report, file, source, tests) {
  const result = report?.files?.[file]
  if (
    report?.schemaVersion !== '1.0' ||
    result?.source !== source ||
    !Array.isArray(result.mutants) ||
    !result.mutants.length
  )
    return

  const suites = tests.map((test) => report.testFiles?.[test]?.tests)
  if (suites.some((suite) => !Array.isArray(suite) || suite.length === 0)) return
  if (
    !result.mutants.every(
      (mutant) =>
        ['Killed', 'Survived', 'NoCoverage'].includes(mutant.status) &&
        Number.isInteger(mutant.location?.start?.line) &&
        Number.isInteger(mutant.location?.start?.column) &&
        typeof mutant.mutatorName === 'string' &&
        typeof mutant.replacement === 'string',
    )
  )
    return

  return { mutants: result.mutants, baseline: suites.flat().length }
}

export function summarize(name, target, result, source, decisions) {
  const sourceSha256 = digest(source)
  const counts = { killed: 0, equivalent: 0, deferred: 0 }
  const references = new Set()
  const failures = []
  for (const { status, location, mutatorName, replacement } of result.mutants) {
    if (status === 'Killed') {
      counts.killed++
      continue
    }

    const { line, column } = location.start
    const matching = Object.entries(decisions).filter(([, entry]) => {
      const mutant = entry.mutant
      return (
        status === 'Survived' &&
        entry.sourceSha256 === sourceSha256 &&
        mutant?.line === line &&
        mutant.column === column &&
        mutant.mutatorName === mutatorName &&
        mutant.replacement === replacement
      )
    })
    if (matching.length !== 1) {
      failures.push(`${status} ${target.file}:${line}:${column} ${mutatorName} ${JSON.stringify(replacement)}`)
      continue
    }
    const [id, decision] = matching[0]
    counts[decision.kind]++
    references.add(`[${id}](${target.decisions})`)
  }
  if (failures.length) {
    throw new Error(`${name}: Unresolved mutation results\n${failures.join('\n')}\nSource SHA-256: ${sourceSha256}`)
  }
  const decisionLinks = references.size ? ` ${[...references].sort().join(', ')}` : ''
  return `${name} (${result.baseline} baseline tests passed, ${counts.killed} killed, ${counts.equivalent} equivalent, ${counts.deferred} deferred)${decisionLinks}`
}
