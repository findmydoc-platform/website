import { describe, expect, it } from 'vitest'
import { runPreviewEmail } from '../../../.codex/skills/preview-email/scripts/preview-email.mjs'

const first = 'test.name+tag@example.test'
const second = 'mail@other.test'
const key = 'LETTERMINT_PREVIEW_RECIPIENTS'
const projectId = 'prj_website'
const teamId = 'team_owner'

const deploymentId = 'dpl_preview'
const auth = 'synthetic-operator-authorization-'.repeat(2)
const alias = 'preview.findmydoc.eu'

const digest = 'previous:' + '1'.repeat(64)
const legacy = {
  id: 'legacy',
  key: 'LETTERMINT_PREVIEW_RECIPIENT_DIGESTS',
  target: ['preview'],
  type: 'encrypted',
  value: JSON.stringify([digest]),
}
function provider() {
  const variable = { id: 'list', key, type: 'encrypted', target: ['preview'], value: JSON.stringify([first]) }
  const state = {
    team: { id: teamId, slug: 'findmydoc' },
    project: { id: projectId, name: 'findmydoc-portal', accountId: teamId },
    envs: [variable, { ...variable, id: 'status', key: 'PREVIEW_EMAIL_STATUS_SECRET', value: auth }],
    active: [first],
    alias: { deploymentId, projectId, alias },
    deployment: {
      id: deploymentId,
      projectId,
      target: null,
      readyState: 'READY',
      team: { id: teamId, slug: 'findmydoc' },
    },
    statusCode: 200,
    activeUnresolvedLegacyCount: 0,
    beforeRead: (_count: number) => {},
    queries: 0,
    onQuery: () => {},
    shared: [] as { key: string }[],
    writes: [] as unknown[],
  }
  let reads = 0
  async function read(path: string) {
    if (path === '/v2/teams/findmydoc') state.beforeRead(++reads)
    if (path === '/v2/teams/findmydoc') return state.team
    if (path === '/v9/projects/findmydoc-portal') return state.project
    if (path === `/v1/env?projectId=${projectId}&search=PREVIEW_`)
      return { data: state.shared, pagination: { next: null } }
    if (path === `/v10/projects/${projectId}/env?decrypt=false`)
      return { envs: state.envs.map(({ value: _value, ...meta }) => meta) }
    if (path === `/v4/aliases/${alias}?projectId=${projectId}`) return { ...state.alias }
    if (path === `/v13/deployments/${deploymentId}`) return state.deployment
    const selected = state.envs.find((entry) => path === `/v1/projects/${projectId}/env/${entry.id}`)
    if (selected) return { ...selected, decrypted: true }
    throw new Error('Unexpected Vercel request')
  }
  async function query(url: string, options: RequestInit) {
    if (
      url !== 'https://preview.findmydoc.eu/api/internal/transactional-email/preview-recipients' ||
      options.method !== 'POST' ||
      options.redirect !== 'error' ||
      new Headers(options.headers).get('authorization') !== 'Bearer ' + auth
    )
      throw new Error('Untrusted request')
    state.queries++
    state.onQuery()
    const { recipients, address, legacyDigests } = JSON.parse(String(options.body))
    const hasLegacy = legacyDigests.includes(digest)
    const legacyBlocked = hasLegacy && address === second
    return Response.json(
      {
        deploymentId,
        activeUnresolvedLegacyCount: state.activeUnresolvedLegacyCount,
        ...(address
          ? {
              active: state.active.includes(address),
              configured: recipients.includes(address) || legacyBlocked,
              legacyBlocked,
            }
          : {}),
        matches: recipients.length === state.active.length && state.active.every((item) => recipients.includes(item)),
        unresolvedLegacyCount: hasLegacy && !recipients.includes(second) ? 1 : 0,
      },
      { status: state.statusCode },
    )
  }
  const call = (args: string[], input = '', ci = false) =>
    runPreviewEmail(
      args,
      () => input,
      {
        read,
        query,
        write: async (path: string, method: string, body: { value: string }) => {
          state.writes.push({ path, method, body })
          variable.value = body.value
          if (method === 'POST') state.envs.push(variable)
        },
      },
      ci,
    )
  return { state, call }
}

describe('Preview email operator', () => {
  it('lists only readable normalized addresses and legacy coverage in either output mode', async () => {
    const { state, call } = provider()
    state.envs[0]!.value = JSON.stringify(['  TEST.Name+TAG@example.test  '])
    const result = await call(['list', '--json'])
    expect(result.exitCode).toBe(0)
    expect(JSON.parse(result.output)).toEqual({ outcome: 'listed', recipients: [first], unresolvedLegacyCount: 0 })
    expect((await call(['list'])).output).toContain(first)
    expect(state.writes).toHaveLength(0)
  })
  it('updates Preview once per normalized batch, preserving unrelated approvals and treating repeats as no-ops', async () => {
    const { state, call } = provider()
    const input = '  Mail@Other.test \nmail@other.test\nThird@external.test\n'
    const result = await call(['add', '--json'], input)
    expect(JSON.parse(result.output)).toEqual({ outcome: 'changed', changedCount: 2, finalRemoval: false })
    expect(result.output).not.toContain('@')
    expect(state.writes).toEqual([
      {
        path: `/v9/projects/${projectId}/env/list?teamId=${teamId}`,
        method: 'PATCH',
        body: { value: JSON.stringify([first, second, 'third@external.test']) },
      },
    ])
    expect(JSON.parse((await call(['add', '--json'], input)).output).outcome).toBe('unchanged')
    expect(state.writes).toHaveLength(1)
  })
  it('creates a missing setting for Preview alone without upserting over a competing edit', async () => {
    const { state, call } = provider()
    state.envs = []
    const result = await call(['add'], second)
    expect(result.exitCode).toBe(0)
    expect(result.output).not.toContain('@')
    expect(state.writes).toEqual([
      {
        path: `/v10/projects/${projectId}/env?teamId=${teamId}`,
        method: 'POST',
        body: { value: JSON.stringify([second]), key, target: ['preview'], type: 'encrypted' },
      },
    ])
  })
  it('removes only matching approvals and warns before activation would leave no approvals', async () => {
    const { state, call } = provider()
    state.envs[0]!.value = JSON.stringify([first, second])
    expect(JSON.parse((await call(['remove', '--json'], second)).output)).toMatchObject({
      outcome: 'changed',
      finalRemoval: false,
    })
    expect(JSON.parse((await call(['list', '--json'])).output).recipients).toEqual([first])
    expect(JSON.parse((await call(['remove', '--json'], second)).output)).toEqual({ outcome: 'unchanged' })
    const result = await call(['remove', '--json'], 'TEST.Name+Tag@example.test\n' + second)
    expect(JSON.parse(result.output)).toEqual({ outcome: 'changed', finalRemoval: true, changedCount: 1 })
    expect(JSON.parse((await call(['list', '--json'])).output).recipients).toEqual([])
    expect(state.writes).toHaveLength(2)
  })
  it('distinguishes different approvals of equal size using only authenticated Preview comparisons', async () => {
    const { state, call } = provider()
    state.active = [second]
    const different = await call(['status', '--json'])
    expect(JSON.parse(different.output)).toEqual({
      outcome: 'different',
      deploymentId,
      unresolvedLegacyCount: 0,
      activeUnresolvedLegacyCount: 0,
    })
    expect(different.exitCode).toBe(0)
    state.active = [first]
    expect(JSON.parse((await call(['status', '--json'])).output).outcome).toBe('match')
    expect((await call(['status'])).output).not.toContain('@')
    expect(state.writes).toHaveLength(0)
  })
  it.each([
    [first, true, true, 'approved'],
    [first, false, true, 'pending-addition'],
    [second, true, false, 'pending-removal'],
    [second, false, false, 'absent'],
  ] as const)('checks one recipient without revealing addresses %#', async (address, active, configured, outcome) => {
    const { state, call } = provider()
    state.active = active ? [address] : []
    const result = await call(['check', '--json'], address.toUpperCase())
    expect(JSON.parse(result.output)).toEqual({ outcome, active, configured, deploymentId })
    expect(result.exitCode).toBe(0)
    expect((await call(['check'], address)).output).not.toContain('@')
    expect(state.writes).toHaveLength(0)
  })
  it('blocks a batch that would leave a requested approval effective through the legacy list', async () => {
    const { state, call } = provider()
    state.envs.push(legacy)
    expect(JSON.parse((await call(['list', '--json'])).output)).toEqual({
      outcome: 'listed',
      recipients: [first],
      unresolvedLegacyCount: 1,
    })
    const blocked = await call(['remove', '--json'], first + '\n' + second)
    expect(blocked.exitCode).toBe(1)
    expect(JSON.parse(blocked.output)).toEqual({ outcome: 'blocked' })
    expect(state.writes).toHaveLength(0)
    expect(JSON.parse((await call(['remove', '--json'], first)).output)).toEqual({
      outcome: 'changed',
      changedCount: 1,
      finalRemoval: false,
    })
    expect(JSON.parse((await call(['check', '--json'], second)).output)).toMatchObject({
      configured: true,
      outcome: 'pending-addition',
    })
    expect((await call(['add'], second)).exitCode).toBe(0)
    expect(JSON.parse((await call(['list', '--json'])).output)).toEqual({
      outcome: 'listed',
      recipients: [second],
      unresolvedLegacyCount: 0,
    })
  })
  it('refuses conflicting metadata revisions even if the normalized recipients still match', async () => {
    const { state, call } = provider()
    state.beforeRead = (count) => {
      if (count === 2) Object.assign(state.envs[0]!, { updatedAt: 2 })
    }
    const result = await call(['add', '--json'], second)
    expect(JSON.parse(result.output)).toEqual({ outcome: 'conflict' })
    expect(result.exitCode).toBe(1)
    expect(state.writes).toHaveLength(0)
  })
  it.each([
    { target: ['production'] },
    { target: ['preview', 'production'] },
    { gitBranch: 'main' },
    { customEnvironmentIds: ['custom'] },
    { configurationId: 'integration' },
    { edgeConfigId: 'external' },
    { value: 'not-json' },
    { value: JSON.stringify([first, first.toUpperCase()]) },
    { value: JSON.stringify(['*@example.test']) },
    { type: 'sensitive' },
  ])('rejects unsafe or invalid saved settings %# before writing', async (change) => {
    const { state, call } = provider()
    Object.assign(state.envs[0]!, change)
    const result = await call(['add', '--json'], second)
    expect(JSON.parse(result.output)).toEqual({ outcome: 'failed' })
    expect(state.writes).toHaveLength(0)
  })
  it.each(['alias-change', 'revoked', 'renamed', 'unsuitable-secret', 'deployment-target', 'hidden-legacy'])(
    'refuses unverifiable active comparisons for %s',
    async (scenario) => {
      const { state, call } = provider()
      state.envs.push({ ...legacy })
      switch (scenario) {
        case 'alias-change':
          state.onQuery = () => {
            state.alias.deploymentId = 'dpl_changed'
          }
          break
        case 'revoked':
          state.statusCode = 401
          break
        case 'renamed':
          state.alias.projectId = 'prj_wrong'
          break
        case 'unsuitable-secret':
          state.envs[1]!.type = 'plain'
          break
        case 'deployment-target':
          Object.assign(state.deployment, { target: 'production' })
          break
        case 'hidden-legacy':
          state.envs[2]!.type = 'sensitive'
          break
      }
      const result = await call(['status', '--json'])
      expect(result.exitCode).toBe(1)
      if (scenario !== 'hidden-legacy') {
        expect(JSON.parse(result.output)).toEqual({ outcome: 'unknown' })
        const check = await call(['check', '--json'], second)
        expect(JSON.parse(check.output)).toEqual({ outcome: 'unverifiable', configured: null, active: null })
        const list = await call(['list', '--json'])
        expect(list.exitCode).toBe(1)
        expect(JSON.parse(list.output)).toEqual({ outcome: 'listed', recipients: [first], unresolvedLegacyCount: null })
      }
      expect((await call(['remove'], first)).exitCode).toBe(1)
      expect(state.writes).toHaveLength(0)
      if (scenario !== 'alias-change' && scenario !== 'revoked') expect(state.queries).toBe(0)
    },
  )
  it.each(['shared', 'ambiguous', 'team', 'owner', 'project', 'invalid-legacy'])(
    'rejects an unsafe destination or input (%s)',
    async (scenario) => {
      const { state, call } = provider()
      switch (scenario) {
        case 'shared':
          state.shared.push({ key })
          break
        case 'ambiguous':
          state.envs.push({ ...state.envs[0]!, id: 'duplicate' })
          break
        case 'team':
          state.team.slug = 'unrelated'
          break
        case 'owner':
          state.project.accountId = 'team_other'
          break
        case 'project':
          state.project.name = 'other'
          break
        case 'invalid-legacy':
          state.envs.push({ ...legacy, value: '[]invalid' })
          break
      }
      const result = await call(['add', '--json'], second)
      expect(JSON.parse(result.output)).toEqual({ outcome: 'failed' })
      expect(state.writes).toHaveLength(0)
    },
  )

  it.each(['', '*', '*@example.test', '?@example.test', 'not-an-address', '\n'])(
    'rejects the entire batch with an invalid entry %#',
    async (invalid) => {
      const { state, call } = provider()
      const result = await call(['remove', '--json'], first + '\n' + invalid + '\n')
      expect(result.exitCode).toBe(1)
      expect(JSON.parse(result.output)).toEqual({ outcome: 'failed' })
      expect(state.writes).toHaveLength(0)
    },
  )

  it.each(['drift', 'provider-error', 'same-size-mismatch'])(
    'stops without retry or rollback after %s',
    async (scenario) => {
      const { state, call } = provider()
      state.beforeRead = (count) => {
        if (scenario === 'drift' && count === 2) state.envs[0]!.value = JSON.stringify(['concurrent@example.test'])
        if (count !== 3) return
        if (scenario === 'provider-error') throw new Error(auth + digest + first)
        state.envs[0]!.value = JSON.stringify([first, 'concurrent@example.test'])
      }
      const result = await call(['add', '--json'], second)
      expect(result.exitCode).toBe(1)
      expect(JSON.parse(result.output)).toEqual({ outcome: scenario === 'drift' ? 'conflict' : 'uncertain' })
      expect(state.writes).toHaveLength(scenario === 'drift' ? 0 : 1)
    },
  )
  it('grants no implicit permission to write or print a private list', async () => {
    const { state, call } = provider()
    for (const argv of [[], ['add', second], ['--json'], ['list', 'add'], ['remove', '--json', '--json']]) {
      expect((await call(argv, first)).exitCode).toBe(1)
    }
    expect(state.writes).toHaveLength(0)
  })
  it('distinguishes an active legacy-only deployment from completed migration when both effective sets match', async () => {
    const { state, call } = provider()
    state.activeUnresolvedLegacyCount = 1
    const result = await call(['status', '--json'])
    expect(JSON.parse(result.output)).toEqual({
      outcome: 'match',
      deploymentId,
      unresolvedLegacyCount: 0,
      activeUnresolvedLegacyCount: 1,
    })
  })
  it('refuses to print private recipient lists in CI', async () => {
    const { call } = provider()
    const result = await call(['list', '--json'], '', true)
    expect(result.exitCode).toBe(1)
    expect(JSON.parse(result.output)).toEqual({ outcome: 'failed' })
  })
})
