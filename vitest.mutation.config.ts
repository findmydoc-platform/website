import { matchesGlob } from 'node:path'
import { defineConfig, type TestProjectInlineConfiguration } from 'vitest/config'
import base from './vitest.config'

const selection: Record<string, string> = JSON.parse(process.env.FMD_MUTATION_TESTS ?? '{}')
const projects: TestProjectInlineConfiguration[] = []
const matched = new Set<string>()
for (const project of base.test?.projects ?? []) {
  if (typeof project !== 'object' || !('test' in project) || !project.test) continue
  const { name, include, exclude } = project.test
  if (!['unit', 'unit-dom', 'integration'].includes(String(name))) continue
  const selected = Object.entries(selection).filter(
    ([file]) =>
      include?.some((pattern) => pattern === file || matchesGlob(file, pattern)) &&
      !exclude?.some((pattern) => pattern === file || matchesGlob(file, pattern)),
  )
  for (const [file] of selected) matched.add(file)
  if (selected.length) {
    projects.push({ ...project, test: { ...project.test, include: selected.map(([, pattern]) => pattern) } })
  }
}
const missing = Object.keys(selection).filter((file) => !matched.has(file))
if (!projects.length || missing.length)
  throw new Error(`No matching Vitest project for selected mutation tests: ${missing.join(', ')}`)
export default defineConfig({ test: { projects } })
