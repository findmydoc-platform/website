import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

import { afterEach, describe, expect, it } from 'vitest'

const tempDirectories = new Set<string>()

const validStory = (title: string) => `
const meta = {
  title: '${title}',
  tags: ['autodocs', 'domain:shared', 'layer:atom', 'status:stable'],
}

export default meta
`

const createFixture = (files: Record<string, string>) => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'story-governance-'))
  tempDirectories.add(rootDir)

  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = path.join(rootDir, relativePath)
    fs.mkdirSync(path.dirname(absolutePath), { recursive: true })
    fs.writeFileSync(absolutePath, content, 'utf8')
  }

  return rootDir
}

const runGovernanceCheck = (rootDir: string) =>
  spawnSync(process.execPath, [path.resolve(process.cwd(), 'scripts/storybook/validate-story-governance.mjs')], {
    cwd: rootDir,
    encoding: 'utf8',
  })

afterEach(() => {
  for (const directory of tempDirectories) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
  tempDirectories.clear()
})

describe('story governance CLI', () => {
  it('counts colocated stories, central prototypes, and only central MDX', () => {
    const rootDir = createFixture({
      'src/components/atoms/Button/Button.stories.tsx': validStory('Shared/Atoms/Button'),
      'src/stories/templates/prototypes/Example.stories.tsx': validStory('Internal/Example/Atoms/Example'),
      'src/stories/pages/storybook/guide.mdx': '<Meta title="Internal/Storybook/Pages/Guide" />',
      'src/components/atoms/Button/notes.mdx': 'Component-local notes without Storybook metadata.',
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('passed for 2 story files and 1 MDX docs')
  })

  it('rejects central component stories in TSX and MJS files', () => {
    const tsxPath = 'src/stories/atoms/Example.stories.tsx'
    const mjsPath = 'src/stories/atoms/Example.stories.mjs'
    const rootDir = createFixture({
      [tsxPath]: validStory('Internal/Example/Atoms/Example'),
      [mjsPath]: validStory('Internal/Example/Atoms/Example'),
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(1)
    for (const storyPath of [tsxPath, mjsPath]) {
      expect(result.stderr).toContain(`${storyPath}: Move component stories beside their documented source component`)
    }
  })

  it('reports each missing tag prefix for colocated TSX and MJS stories', () => {
    const tsxPath = 'src/components/atoms/Button/Button.stories.tsx'
    const mjsPath = 'src/components/atoms/Button/Button.stories.mjs'
    const storyWithoutRequiredTags = `
const meta = {
  title: 'Shared/Atoms/Button',
  tags: ['autodocs'],
}

export default meta
`
    const rootDir = createFixture({
      [tsxPath]: storyWithoutRequiredTags,
      [mjsPath]: storyWithoutRequiredTags,
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(1)
    for (const storyPath of [tsxPath, mjsPath]) {
      for (const prefix of ['domain:', 'layer:', 'status:']) {
        expect(result.stderr).toContain(`${storyPath}: Missing required tag prefix "${prefix}".`)
      }
    }
  })
})
