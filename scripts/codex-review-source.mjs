import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'

// Only the coordinator sets the repository and revision. Tool calls can name a tracked path or search term.
const [repository, commit] = process.argv.slice(2)
if (!repository || !/^[0-9a-f]{40}$/.test(commit ?? '')) {
  throw new Error('Expected a trusted repository path and a full commit SHA')
}

function git(args) {
  return execFileSync('git', ['-C', repository, '--literal-pathspecs', ...args], {
    encoding: 'utf8',
    env: {
      PATH: '/usr/bin:/bin',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_NO_LAZY_FETCH: '1',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_OPTIONAL_LOCKS: '0',
    },
    maxBuffer: 8 * 1024 * 1024,
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

if (git(['rev-parse', '--verify', commit + '^{commit}']).trim() !== commit) {
  throw new Error('Commit does not match')
}
const paths = new Set(
  git(['ls-tree', '-r', '-z', commit])
    .split('\0')
    .flatMap((entry) => {
      const tab = entry.indexOf('\t')
      return /^100(?:644|755) blob /.test(entry.slice(0, tab)) ? [entry.slice(tab + 1)] : []
    }),
)
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const tools = [
  {
    name: 'read_source',
    description: 'Read lines of one tracked text file at the fixed PR commit. Use a repository-relative path.',
    annotations,
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        start: { type: 'integer', minimum: 1 },
        end: { type: 'integer', minimum: 1 },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_source',
    description:
      'Find a literal string in tracked source at the fixed PR commit. Use an optional repository-relative folder.',
    annotations,
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', minLength: 1, maxLength: 200 }, folder: { type: 'string' } },
      required: ['text'],
      additionalProperties: false,
    },
  },
]

function readSource({ path, start = 1, end = start + 149 }) {
  if (!paths.has(path)) throw new Error('File is outside the tracked source at the review commit')
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end - start >= 250) {
    throw new Error('Choose a range of up to 250 lines')
  }
  const text = git(['cat-file', 'blob', commit + ':' + path])
  if (text.includes('\0')) throw new Error('File is not text')
  return (
    commit +
    ':' +
    path +
    '\n' +
    text
      .split('\n')
      .slice(start - 1, end)
      .map((line, index) => start + index + ': ' + line)
      .join('\n')
      .slice(0, 30000)
  )
}

function searchSource({ text, folder = '' }) {
  if (typeof text !== 'string' || text.length < 1 || text.length > 200 || /[\n\r\0]/.test(text)) {
    throw new Error('Enter one literal string of up to 200 characters')
  }
  if (typeof folder !== 'string' || (folder && ![...paths].some((path) => path.startsWith(folder + '/')))) {
    throw new Error('Folder is outside the tracked source at the review commit')
  }
  try {
    const args = ['grep', '-I', '-n', '--no-textconv', '--fixed-strings', '-e', text, commit, '--']
    if (folder) args.push(folder)
    const matches = git(args).replace(/\n$/, '').split('\n')
    const excerpt = matches
      .slice(0, 65)
      .map((match) => match.replace(commit + ':', ''))
      .join('\n')
    const truncated = matches.length > 65 || excerpt.length > 30000
    const notice = truncated ? '\nSearch output truncated (' + matches.length + ' total matches).' : ''
    return commit + '\n' + excerpt.slice(0, 30000) + notice
  } catch (error) {
    if (error.status === 1) return commit + '\nNo matches'
    throw new Error('Source search failed. Try a more specific query.')
  }
}

function call({ name, arguments: args = {} }) {
  try {
    if (name === 'read_source') return content(readSource(args))
    if (name === 'search_source') return content(searchSource(args))
    return content('Unknown source tool', true)
  } catch (error) {
    return content(error.cmd || !error.message ? 'Source read failed' : error.message, true)
  }
}

function content(text, isError = false) {
  return { content: [{ type: 'text', text }], isError }
}

function response(request) {
  switch (request.method) {
    case 'initialize':
      return {
        protocolVersion: request.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'website-review-source', version: '1.0.0' },
      }
    case 'ping':
      return {}
    case 'tools/list':
      return { tools }
    case 'tools/call':
      return call(request.params ?? {})
    default:
      return undefined
  }
}

for await (const line of createInterface({ input: process.stdin })) {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    continue
  }
  if (!request || !Object.hasOwn(request, 'id')) continue
  const result = response(request)
  const reply = result === undefined ? { error: { code: -32601, message: 'Method not found' } } : { result }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...reply }) + '\n')
}
