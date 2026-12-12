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
  it('allows colocated stories, central prototypes, and global MDX', () => {
    const rootDir = createFixture({
      'src/components/atoms/Button/Button.stories.tsx': validStory('Shared/Atoms/Button'),
      'src/stories/templates/prototypes/Example.stories.tsx': validStory('Internal/Example/Atoms/Example'),
      'src/stories/pages/storybook/guide.mdx': '<Meta title="Internal/Storybook/Pages/Guide" />',
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('passed for 2 story files and 1 MDX docs')
  })

  it('ignores MDX files outside the central Storybook guidance directory', () => {
    const rootDir = createFixture({
      'src/components/atoms/Button/Button.stories.tsx': validStory('Shared/Atoms/Button'),
      'src/components/atoms/Button/notes.mdx': 'Component-local notes without Storybook metadata.',
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('passed for 1 story files and 0 MDX docs')
  })

  it.each(['tsx', 'mjs'])('rejects a central component story with extension %s', (extension) => {
    const storyPath = `src/stories/atoms/Example.stories.${extension}`
    const rootDir = createFixture({
      [storyPath]: validStory('Internal/Example/Atoms/Example'),
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`${storyPath}: Move component stories beside their documented source component`)
  })

  it('reports invalid story metadata from a colocated story', () => {
    const rootDir = createFixture({
      'src/components/atoms/Button/Button.stories.tsx': `
const meta = {
  title: 'Shared/Atoms/Button',
  tags: ['autodocs'],
}

export default meta
`,
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Missing required tag prefix "domain:"')
    expect(result.stderr).toContain('Missing required tag prefix "layer:"')
    expect(result.stderr).toContain('Missing required tag prefix "status:"')
  })

  it('reports invalid story metadata from a colocated mjs story', () => {
    const rootDir = createFixture({
      'src/components/atoms/Button/Button.stories.mjs': `
const meta = {
  title: 'Shared/Atoms/Button',
  tags: ['autodocs'],
}

export default meta
`,
    })

    const result = runGovernanceCheck(rootDir)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Missing required tag prefix "domain:"')
    expect(result.stderr).toContain('Missing required tag prefix "layer:"')
    expect(result.stderr).toContain('Missing required tag prefix "status:"')
  })
})
