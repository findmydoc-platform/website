import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { expect, it } from 'vitest'

it('serves tracked source from the nominated commit and rejects local files and write calls', () => {
  const repository = mkdtempSync(path.join(tmpdir(), 'codex-review-source-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repository, '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' }).trim()

  try {
    git('init', '--quiet')
    writeFileSync(path.join(repository, 'caller.ts'), 'pinnedCaller()\n')
    writeFileSync(path.join(repository, 'matches.ts'), 'searchFixture\n'.repeat(70))
    git('add', 'caller.ts', 'matches.ts')
    git('-c', 'user.name=Review Test', '-c', 'user.email=review@example.test', 'commit', '--quiet', '-m', 'fixture')
    const revision = git('rev-parse', 'HEAD')
    writeFileSync(path.join(repository, 'caller.ts'), 'headCaller()\n')
    git('add', 'caller.ts')
    git(
      '-c',
      'user.name=Review Test',
      '-c',
      'user.email=review@example.test',
      'commit',
      '--quiet',
      '-m',
      'advance fixture',
    )
    writeFileSync(path.join(repository, 'caller.ts'), 'worktreeCaller()\n')
    writeFileSync(path.join(repository, 'local.txt'), 'privateFixture\n')

    const requests = [
      { name: 'read_source', arguments: { path: 'caller.ts' } },
      { name: 'search_source', arguments: { text: 'pinnedCaller' } },
      { name: 'search_source', arguments: { text: 'worktreeCaller' } },
      { name: 'read_source', arguments: { path: 'local.txt' } },
      { name: 'read_source', arguments: { path: '.git/config' } },
      { name: 'write_source', arguments: { path: 'caller.ts', text: 'unexpected change' } },
      { name: 'search_source', arguments: { text: 'searchFixture' } },
      { name: 'search_source', arguments: { text: 'headCaller' } },
    ]
    const input = requests.map((params, id) => JSON.stringify({ id, method: 'tools/call', params })).join('\n')
    const responses = execFileSync(
      process.execPath,
      [fileURLToPath(new URL('../../../scripts/codex-review-source.mjs', import.meta.url)), repository, revision],
      { input, encoding: 'utf8' },
    )
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).result)

    expect(responses[0]).toMatchObject({
      isError: false,
      content: [{ text: expect.stringContaining(revision + ':caller.ts\n1: pinnedCaller()') }],
    })
    expect(responses[1]).toMatchObject({
      isError: false,
      content: [{ text: revision + '\ncaller.ts:1:pinnedCaller()' }],
    })
    expect(responses[2]).toMatchObject({ isError: false, content: [{ text: revision + '\nNo matches' }] })
    expect(responses.slice(3, 6).map((response) => response.isError)).toEqual([true, true, true])
    expect(responses[6].isError).toBe(false)
    expect(responses[6].content[0].text.split('\n')).toEqual([
      revision,
      ...Array.from({ length: 65 }, (_, index) => 'matches.ts:' + (index + 1) + ':searchFixture'),
      'Search output truncated (70 total matches).',
    ])
    expect(responses[7]).toMatchObject({ isError: false, content: [{ text: revision + '\nNo matches' }] })
  } finally {
    rmSync(repository, { recursive: true, force: true })
  }
})
