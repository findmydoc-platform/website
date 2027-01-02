import { readFileSync } from 'node:fs'
import { data, Evaluator, Lexer, Parser } from '@actions/expressions'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { publishPreview } from '../../../.github/scripts/deploy/publish-workspace-preview.mjs'

const domain = 'preview.findmydoc.eu'
const repo = 'findmydoc-platform/website'
const sha = 'a'.repeat(40)
const env = {
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'synthetic-request',
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://pipelines.actions.githubusercontent.com/test?api-version=2.0',
  DEPLOYMENT_URL: 'https://findmydoc-portal-123456789-findmydoc.vercel.app',
  EXPECTED_VERCEL_PROJECT_ID: 'prj_Website',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: repo,
  GITHUB_REPOSITORY_ID: '12345',
  GITHUB_RUN_ID: '5678',
  GITHUB_SHA: sha,
  GITHUB_TOKEN: 'synthetic-gh',
  GITHUB_WORKFLOW_REF: repo + '/.github/workflows/deploy-preview.yml@refs/heads/main',
  PREVIEW_ALIAS_DOMAIN: domain,
  PREVIEW_ALIAS_RESERVED: 'false',
  VERCEL_ORG_ID: 'team_Fmd',
  VERCEL_PROJECT_ID: 'prj_Website',
  VERCEL_TOKEN: 'synthetic-vercel',
  WEBSITE_PREVIEW_FEDERATION: 'example-project/123456789',
}
const pool = 'iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/'
const publisher = {
  role: 'projects/example-project/roles/websitePreviewPublisher',
  members: ['principal://' + pool + 'github-website-preview/subject/12345'],
}
const identity = (id: string) => 'principal://' + pool + 'vercel-website-preview/subject/' + id
const role = 'roles/iam.workloadIdentityUser'
const current = { role, members: [identity('dpl_Current')] }
const next = { role, members: [identity('dpl_Approved')] }
const account = 'projects/example-project/serviceAccounts/fmd-website-preview@example-project.iam.gserviceaccount.com'
const endpoint = '/v1/' + account
const audience = '//' + pool + 'github-website-preview/providers/github'
const url = new URL(env.DEPLOYMENT_URL).host
const candidate = {
  id: 'dpl_Approved',
  team: { id: 'team_Fmd' },
  projectId: 'prj_Website',
  target: null,
  readyState: 'READY',
  url,
  aliasAssigned: true,
  meta: {
    githubCommitSha: sha,
    githubCommitRef: 'main',
    githubCommitOrg: 'findmydoc-platform',
    githubCommitRepo: 'website',
    workspacePreviewRun: '5678',
  },
}

type Binding = typeof current & { condition?: { expression: string } }
type Options = {
  bindings?: Binding[]
  change?: Record<string, unknown>
  old?: Record<string, unknown>
  badEtag?: boolean
  status?:
    | 'alias-rejected'
    | 'alias-timeout'
    | 'delayed'
    | 'uncertain'
    | 'server-error'
    | 'open-after'
    | 'protection-error'
    | 'policy-after'
    | 'moved-after'
    | 'stale-write'
    | 'no-protection'
    | 'invalid-credential'
    | 'alias-drift'
    | 'superseded'
  existing?: boolean
}

function preview(options: Options = {}) {
  const prior = {
    ...candidate,
    id: 'dpl_Current',
    url: 'findmydoc-portal-987654321-findmydoc.vercel.app',
    meta: { ...candidate.meta, githubCommitSha: 'b'.repeat(40), workspacePreviewRun: '5000' },
    ...options.old,
  }
  let live = options.existing ? candidate : prior
  let stored = { version: 1, etag: options.badEtag ? '' : 'v1', bindings: options.bindings ?? [publisher, current] }
  const writes: string[] = []
  const reads: string[] = []
  let pendingReads = 0
  const allowed = new Map([
    ['api.github.com', env.GITHUB_TOKEN],
    ['api.vercel.com', env.VERCEL_TOKEN],
    ['pipelines.actions.githubusercontent.com', env.ACTIONS_ID_TOKEN_REQUEST_TOKEN],
    ['iam.googleapis.com', 'synthetic-sts'],
  ])
  const transport: typeof fetch = async (target, init = {}) => {
    const { hostname, pathname, searchParams, protocol } = new URL(
      typeof target === 'object' && 'url' in target ? target.url : target,
    )
    expect(protocol).toBe('https:')
    expect(init.redirect).toBe(hostname === domain ? 'manual' : 'error')
    const credential = allowed.get(hostname)
    expect(new Headers(init.headers).get('authorization')).toBe(credential ? 'Bearer ' + credential : null)
    const body = init.body && JSON.parse(String(init.body))
    reads.push(hostname)
    if (hostname === 'api.github.com') {
      if (pathname === '/repos/' + repo + '/git/ref/heads/main') {
        return Response.json({ object: { sha: options.status === 'superseded' ? 'c'.repeat(40) : sha } })
      }
    }
    if (hostname === domain && pathname === '/admin/login') {
      if (options.status === 'no-protection') return new Response('open')
      if (live === candidate && options.status === 'protection-error')
        return new Response('unavailable', { status: 503 })
      if (live === candidate && ['open-after', 'policy-after', 'moved-after'].includes(options.status ?? '')) {
        if (options.status === 'policy-after') stored.etag = 'concurrent-change'
        if (options.status === 'moved-after') live = prior
        return new Response('<form><input type="email" /><input name="password" type="password" /></form>', {
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      }
      return Response.redirect(
        'https://vercel.com/sso-api?url=' + encodeURIComponent('https://' + domain + '/admin/login') + '&nonce=test',
      )
    }
    if (hostname === 'api.vercel.com') {
      expect(searchParams.get('teamId')).toBe(env.VERCEL_ORG_ID)
      if (pathname === '/v9/projects/prj_Website') {
        return Response.json({
          name: 'findmydoc-portal',
          id: 'prj_Website',
          accountId: 'team_Fmd',
          autoExposeSystemEnvs: true,
          ssoProtection: { deploymentType: 'all_except_custom_domains' },
          oidcTokenConfig: { enabled: true, issuerMode: 'team' },
        })
      }
      if (pathname === '/v13/deployments/' + url) return Response.json({ ...candidate, ...options.change })
      if (pathname === '/v13/deployments/' + domain) {
        if (writes.includes('alias')) {
          pendingReads++
          if (options.status === 'delayed' && pendingReads === 2) live = candidate
        }
        if (options.status === 'alias-drift' && writes.length > 0)
          return Response.json({ ...prior, id: 'dpl_Concurrent' })
        return Response.json(live)
      }
      if (pathname === '/v2/deployments/dpl_Approved/aliases' && init.method === 'POST') {
        expect(body).toEqual({ alias: domain, redirect: null })
        writes.push('alias')
        if (options.status === 'alias-rejected')
          return Response.json({ error: 'sensitive-test-error' }, { status: 403 })
        if (options.status === 'uncertain' || options.status === 'delayed') throw new Error('sensitive-test-error')
        if (options.status === 'server-error') return Response.json({}, { status: 502 })
        live = candidate
        if (options.status === 'alias-timeout') throw new Error('sensitive-test-error')
        return Response.json({ alias: domain })
      }
    }
    if (hostname === 'pipelines.actions.githubusercontent.com') {
      expect(searchParams.get('api-version')).toBe('2.0')
      expect(searchParams.get('audience')).toBe('https:' + audience)
      return Response.json({ value: 'synthetic-jwt' })
    }
    if (hostname === 'sts.googleapis.com' && pathname === '/v1/token') {
      expect(init.method).toBe('POST')
      expect(body).toMatchObject({
        audience,
        subject_token: 'synthetic-jwt',
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      })
      if (options.status === 'invalid-credential')
        return Response.json({ error: 'sensitive-test-error' }, { status: 400 })
      return Response.json({ access_token: 'synthetic-sts', token_type: 'Bearer', expires_in: 3600 })
    }
    if (hostname === 'iam.googleapis.com' && init.method === 'POST') {
      if (pathname === endpoint + ':getIamPolicy') {
        expect(body).toEqual({ options: { requestedPolicyVersion: 3 } })
        return Response.json(stored)
      }
      if (pathname === endpoint + ':setIamPolicy') {
        expect(body.policy.etag).toBe(stored.etag)
        expect(body.updateMask).toBe('bindings,etag')
        const revoke = writes.length > 0 && options.status === 'open-after'
        const expected = revoke
          ? [publisher]
          : writes.length === 0
            ? [publisher, next]
            : (options.bindings ?? [publisher, current])
        expect(body.policy.bindings).toEqual(expected)
        if (options.status === 'stale-write') return Response.json({}, { status: 409 })
        writes.push(revoke ? 'revoke' : writes.length ? 'restore' : 'pin')
        stored = { ...body.policy, etag: 'v' + (writes.length + 1) }
        return Response.json(stored)
      }
    }
    throw new Error('Unexpected Preview network operation')
  }
  return {
    run: (override: Partial<typeof env> = {}) => publishPreview({ ...env, ...override }, transport),
    reads,
    writes,
    pendingReads: () => pendingReads,
    state: () => ({ deployment: live.id, bindings: stored.bindings }),
  }
}

describe('protected Preview grant and alias handoff', () => {
  it('grants only the signed runtime of a verified deployment before moving the alias', async () => {
    for (const bindings of [[publisher], [publisher, current]]) {
      const flow = preview({ bindings })
      await flow.run()
      expect(flow.writes).toEqual(['pin', 'alias'])
      expect(flow.state()).toEqual({ deployment: candidate.id, bindings: [publisher, next] })
      await flow.run()
      expect(flow.writes).toEqual(['pin', 'alias'])
    }
  })

  it('stops before any remote request when a workflow input crosses the trust boundary', async () => {
    for (const override of [
      { GITHUB_EVENT_NAME: 'pull_request' },
      { GITHUB_EVENT_NAME: 'workflow_dispatch' },
      { GITHUB_REF: 'refs/tags/main' },
      { GITHUB_REPOSITORY: 'else/website' },
      { GITHUB_WORKFLOW_REF: 'fork' },
      { GITHUB_SHA: 'not-a-commit' },
      { PREVIEW_ALIAS_RESERVED: 'true' },
      { PREVIEW_ALIAS_DOMAIN: 'findmydoc.eu' },
      { VERCEL_PROJECT_ID: 'prj_Other' },
      { WEBSITE_PREVIEW_FEDERATION: '' },
      { WEBSITE_PREVIEW_FEDERATION: 'project/../../other' },
      { GITHUB_REPOSITORY_ID: '1/subject/user' },
      { DEPLOYMENT_URL: 'https://preview.findmydoc.eu' },
      { DEPLOYMENT_URL: env.DEPLOYMENT_URL + '/wrong-path' },
      { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://foreign.example.com' },
    ]) {
      const flow = preview()
      await expect(flow.run(override)).rejects.toThrow()
      expect(flow.reads).toEqual([])
    }
  })

  it('stops on inconsistent Preview provenance, stale pushes and an unprotected alias before minting credentials', async () => {
    for (const options of [
      { change: { url: 'wrong.vercel.app' } },
      { change: { id: 'bad' } },
      { change: { team: { id: 'team_Other' } } },
      { change: { projectId: 'prj_Other' } },
      { change: { customEnvironmentId: 'env_Other' } },
      { change: { target: 'production' } },
      { change: { readyState: 'ERROR' } },
      { old: { target: 'production' } },
      { change: { meta: { ...candidate.meta, githubCommitSha: 'c'.repeat(40) } } },
      { change: { meta: { ...candidate.meta, workspacePreviewRun: '5679' } } },
      { change: { meta: { ...candidate.meta, githubCommitRef: 'pr' } } },
      { status: 'no-protection' },
      { status: 'superseded' },
    ] satisfies Options[]) {
      const flow = preview(options)
      await expect(flow.run()).rejects.toThrow()
      expect(flow.reads).not.toContain('pipelines.actions.githubusercontent.com')
      expect(flow.writes).toEqual([])
    }
  })

  it('preserves the policy on grant drift, token failure or a concurrent write', async () => {
    for (const options of [
      { bindings: [] },
      { bindings: [publisher, publisher] },
      { bindings: [current] },
      { bindings: [publisher, { ...current, members: [identity('dpl_Wrong')] }] },
      { bindings: [publisher, { ...current, members: [''] }] },
      { bindings: [publisher, { ...current, members: [...current.members, 'allUsers'] }] },
      { bindings: [publisher, { ...current, condition: { expression: 'true' } }] },
      { bindings: [publisher, { role: 'roles/owner', members: ['allUsers'] }] },
      { badEtag: true },
      { status: 'stale-write' },
      { status: 'invalid-credential' },
    ] satisfies Options[]) {
      const flow = preview(options)
      await expect(flow.run()).rejects.toThrow()
      expect(flow.writes).toEqual([])
    }
  })

  it('restores only the previous verified grant on alias rejection and reconciles a lost response', async () => {
    const failed = preview({ status: 'alias-rejected' })
    await expect(failed.run()).rejects.toThrow(/restored/)
    expect(failed.writes).toEqual(['pin', 'alias', 'restore'])
    expect(failed.state()).toEqual({ deployment: 'dpl_Current', bindings: [publisher, current] })
    const unknown = preview({ status: 'alias-timeout' })
    await unknown.run()
    expect(unknown.writes).toEqual(['pin', 'alias'])
    expect(unknown.state().deployment).toBe(candidate.id)
  })

  it('keeps the approved grant while reconciling delayed and unresolved assignment results', async () => {
    const delayed = preview({ status: 'delayed' })
    await delayed.run()
    expect(delayed.state()).toEqual({ deployment: candidate.id, bindings: [publisher, next] })
    expect(delayed.writes).toEqual(['pin', 'alias'])
    for (const status of ['uncertain', 'server-error'] as const) {
      const flow = preview({ status })
      await expect(flow.run()).rejects.toThrow(/unconfirmed/i)
      expect(flow.pendingReads()).toBeGreaterThan(1)
      expect(flow.pendingReads()).toBeLessThanOrEqual(4)
      expect(flow.writes).toEqual(['pin', 'alias'])
    }
  })

  it('withdraws just the new runtime grant if the alias starts serving the login without protection', async () => {
    const exposed = preview({ status: 'open-after' })
    await expect(exposed.run()).rejects.toThrow(/revoked/i)
    expect(exposed.writes).toEqual(['pin', 'alias', 'revoke'])
    expect(exposed.state()).toEqual({ deployment: candidate.id, bindings: [publisher] })
    for (const status of ['policy-after', 'moved-after', 'protection-error'] as const) {
      const conflict = preview({ status })
      await expect(conflict.run()).rejects.toThrow()
      expect(conflict.writes).toEqual(['pin', 'alias'])
    }
  })

  it('does not overwrite a concurrent alias change or disclose upstream error details', async () => {
    const flow = preview({ status: 'alias-drift' })
    await expect(flow.run()).rejects.toThrow(/alias/)
    expect(flow.writes).toEqual(['pin'])
    const failure = preview({ status: 'invalid-credential' })
    await expect(failure.run()).rejects.toThrow(/exchange/i)
    await expect(failure.run()).rejects.not.toThrow(/sensitive-test-error|synthetic-sts|synthetic-jwt/)
  })
})

it('grants workflow identity only to an isolated main publisher without package installs', () => {
  const workflow = parse(
    readFileSync(new URL('../../../.github/workflows/deploy-preview.yml', import.meta.url), 'utf8'),
  )
  expect(workflow.permissions).toEqual({ contents: 'read' })
  const jobs = workflow.jobs
  expect(Object.keys(jobs).filter((key) => jobs[key].permissions?.['id-token'] === 'write')).toEqual([
    'publish-workspace',
  ])
  const publish = jobs['publish-workspace']
  expect(publish.needs).toBe('deploy-preview')
  expect(publish.environment.name).toBe('Preview')
  expect(publish.if).toContain("github.event_name == 'push'")
  expect(publish.if).toContain("github.ref == 'refs/heads/main'")
  expect(publish.if).toContain("needs.deploy-preview.outputs.publishWorkspace == 'true'")
  expect(publish.if).toContain("vars.PREVIEW_ALIAS_RESERVATION == ''")
  expect(workflow.concurrency['cancel-in-progress']).toContain("github.event_name == 'pull_request'")
  expect(publish.permissions).toEqual({ contents: 'read', 'id-token': 'write' })
  expect(publish.steps).toHaveLength(3)
  expect(publish.steps[0]).toMatchObject({
    uses: expect.stringMatching(/^actions\/checkout@[a-f0-9]{40}$/),
    with: {
      ref: '${{ github.sha }}',
      'persist-credentials': false,
      'sparse-checkout': '.github/scripts/deploy/publish-workspace-preview.mjs',
    },
  })
  expect(publish.steps[0].with.repository).toBeUndefined()
  expect(publish.steps[1]).toMatchObject({
    uses: expect.stringMatching(/^actions\/setup-node@[a-f0-9]{40}$/),
    with: { 'node-version': '${{ env.NODE_VERSION }}', 'package-manager-cache': false },
  })
  expect(jobs['deploy-preview'].outputs).toMatchObject({
    publishWorkspace: '${{ steps.vercel_preview.outputs.publishWorkspace }}',
    deploymentUrl: '${{ steps.vercel_preview.outputs.deploymentUrl }}',
  })
  const deploy = jobs['deploy-preview'].steps.find((step: { id?: string }) => step.id === 'vercel_preview')
  expect(deploy.env.WORKSPACE_PREVIEW_PUBLISH).toBe(
    "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && vars.PREVIEW_ALIAS_RESERVATION == '' && vars.WEBSITE_PREVIEW_FEDERATION != '' }}",
  )
  const run = publish.steps.filter((step: { run?: string }) => step.run)
  expect(run).toHaveLength(1)
  expect(run[0].run).toBe('node .github/scripts/deploy/publish-workspace-preview.mjs')
  expect(run[0].env.DEPLOYMENT_URL).toBe('${{ needs.deploy-preview.outputs.deploymentUrl }}')
  expect(run[0].env.WEBSITE_PREVIEW_FEDERATION).toContain('vars.WEBSITE_PREVIEW_FEDERATION')
  const alias = jobs['deploy-preview'].steps.find((step: { id?: string }) => step.id === 'preview_alias')
  expect(alias.if).toContain("steps.vercel_preview.outputs.publishWorkspace == 'false'")
})

it('isolates unrelated label events from pending and running PR previews', () => {
  const workflow = parse(
    readFileSync(new URL('../../../.github/workflows/deploy-preview.yml', import.meta.url), 'utf8'),
  )
  const template: string = workflow.concurrency.group

  function group(action: string, label?: string, number = 7) {
    const github = {
      workflow: workflow.name,
      event_name: 'pull_request',
      ref: `refs/pull/${number}/merge`,
      event: { action, pull_request: { number }, label: label ? { name: label } : undefined },
    }
    const context = JSON.parse(JSON.stringify({ github }), data.reviver)
    return template
      .replace(/\$\{\{(.*?)\}\}/g, (_, source: string) => {
        const { tokens } = new Lexer(source.trim()).lex()
        const expression = new Parser(tokens, ['github'], []).parse()
        return new Evaluator(expression, context).evaluate().coerceString()
      })
      .toLowerCase()
  }

  const requested = group('labeled', 'deploy-preview')
  expect(group('synchronize')).toBe(requested)
  expect(group('labeled', 'feature')).not.toBe(requested)
  expect(group('synchronize', undefined, 8)).not.toBe(requested)
})

it('requests trusted PR previews only with the deploy-preview label', () => {
  const workflow = parse(
    readFileSync(new URL('../../../.github/workflows/deploy-preview.yml', import.meta.url), 'utf8'),
  )
  expect(workflow.on.pull_request.types).toContain('labeled')
  const condition = workflow.jobs['deploy-preview'].if
  expect(condition).toContain("contains(github.event.pull_request.labels.*.name, 'deploy-preview')")
  expect(condition).toContain("github.event.action != 'labeled' || github.event.label.name == 'deploy-preview'")
  expect(condition).toContain('github.event.pull_request.head.repo.full_name == github.repository')
  expect(condition).toContain("github.event.pull_request.user.login != 'dependabot[bot]'")
  expect(condition).toContain("github.event_name == 'push' && github.ref_name == 'main'")
  expect(condition).toContain('needs.paths.outputs.deployable')
})
