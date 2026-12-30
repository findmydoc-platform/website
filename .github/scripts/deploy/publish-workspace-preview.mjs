import { appendFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'

const repository = 'findmydoc-platform/website'
const alias = 'preview.findmydoc.eu'
const workloadRole = 'roles/iam.workloadIdentityUser'
const deploymentHost = /^findmydoc-portal-[a-z0-9]{9}-findmydoc\.vercel\.app$/

class PublicationError extends Error {}
class RejectedRequest extends PublicationError {}
class UnprotectedLogin extends PublicationError {}

function requireState(ok, message) {
  if (!ok) throw new PublicationError(message)
}

function configuration(env) {
  const match = /^([a-z][a-z0-9-]{4,28}[a-z0-9])\/([1-9][0-9]{5,19})$/.exec(env.WEBSITE_PREVIEW_FEDERATION ?? '')
  const host = env.DEPLOYMENT_URL?.slice(8)
  requireState(
    env.GITHUB_EVENT_NAME === 'push' &&
      env.GITHUB_REF === 'refs/heads/main' &&
      env.GITHUB_REPOSITORY === repository &&
      env.GITHUB_WORKFLOW_REF === repository + '/.github/workflows/deploy-preview.yml@refs/heads/main' &&
      /^[1-9][0-9]*$/.test(env.GITHUB_REPOSITORY_ID ?? '') &&
      /^[1-9][0-9]*$/.test(env.GITHUB_RUN_ID ?? '') &&
      /^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') &&
      env.PREVIEW_ALIAS_RESERVED === 'false' &&
      env.PREVIEW_ALIAS_DOMAIN === alias &&
      match &&
      /^team_[A-Za-z0-9]+$/.test(env.VERCEL_ORG_ID ?? '') &&
      /^prj_[A-Za-z0-9]+$/.test(env.VERCEL_PROJECT_ID ?? '') &&
      env.EXPECTED_VERCEL_PROJECT_ID === env.VERCEL_PROJECT_ID &&
      deploymentHost.test(host ?? '') &&
      env.DEPLOYMENT_URL === 'https://' + host &&
      env.ACTIONS_ID_TOKEN_REQUEST_TOKEN &&
      env.VERCEL_TOKEN &&
      env.GITHUB_TOKEN &&
      URL.canParse(env.ACTIONS_ID_TOKEN_REQUEST_URL),
    'Invalid Website Preview publication context.',
  )
  const identity = new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL)
  requireState(
    identity.protocol === 'https:' &&
      !identity.port &&
      !identity.username &&
      !identity.password &&
      identity.hostname.endsWith('.actions.githubusercontent.com'),
    'Unexpected GitHub credential endpoint.',
  )
  const [, project, number] = match
  const pool = 'iam.googleapis.com/projects/' + number + '/locations/global/workloadIdentityPools/'
  const audience = '//' + pool + 'github-website-preview/providers/github'
  identity.searchParams.set('audience', 'https:' + audience)
  return {
    host,
    identity,
    audience,
    account:
      'https://iam.googleapis.com/v1/projects/' +
      project +
      '/serviceAccounts/fmd-website-preview@' +
      project +
      '.iam.gserviceaccount.com',
    editor: {
      role: 'projects/' + project + '/roles/websitePreviewPublisher',
      members: ['principal://' + pool + 'github-website-preview/subject/' + env.GITHUB_REPOSITORY_ID],
    },
    subject: (id) => 'principal://' + pool + 'vercel-website-preview/subject/' + id,
  }
}

function requests(transport) {
  return async (step, url, token, body) => {
    let response
    try {
      response = await transport(url, {
        method: body ? 'POST' : 'GET',
        headers: {
          accept: 'application/json',
          ...(token && { authorization: 'Bearer ' + token }),
          ...(body && { 'content-type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
      if (response.ok) return await response.json()
      await response.body?.cancel()
    } catch {
      throw new PublicationError(step + ' failed. Verify remote state before retrying.')
    }
    if ([400, 401, 403, 404, 422].includes(response.status)) throw new RejectedRequest(step + ' was rejected.')
    throw new PublicationError(step + ' returned an unconfirmed result.')
  }
}

async function verifyProtection(transport) {
  const login = 'https://' + alias + '/admin/login'
  const response = await transport(login, {
    redirect: 'manual',
    credentials: 'omit',
    signal: AbortSignal.timeout(12000),
  })
  if (response.status === 200 && response.headers.get('content-type')?.startsWith('text/html')) {
    const form = await response.text()
    if (/<input\b[^>]*\btype=["']email["']/i.test(form) && /<input\b[^>]*\btype=["']password["']/i.test(form)) {
      throw new UnprotectedLogin('The Preview login is public. Restore Vercel protection.')
    }
  } else {
    await response.body?.cancel()
  }
  const location = response.headers.get('location')
  const redirect = location && URL.canParse(location) && new URL(location)
  requireState(
    response.status === 302 &&
      redirect &&
      redirect.origin === 'https://vercel.com' &&
      !redirect.username &&
      !redirect.password &&
      redirect.pathname === '/sso-api' &&
      redirect.searchParams.get('url') === login &&
      !!redirect.searchParams.get('nonce'),
    'The Preview alias must challenge anonymous visitors.',
  )
}

function deploymentAccess(env, config, request) {
  const call = (path, body) =>
    request(
      'Vercel Preview operation',
      'https://api.vercel.com/' + path + '?teamId=' + env.VERCEL_ORG_ID,
      env.VERCEL_TOKEN,
      body,
    )
  async function main() {
    const ref = await request(
      'GitHub main check',
      'https://api.github.com/repos/' + repository + '/git/ref/heads/main',
      env.GITHUB_TOKEN,
    )
    requireState(ref?.object?.sha === env.GITHUB_SHA, 'This main revision has been superseded.')
  }
  async function project() {
    const result = await call('v9/projects/' + env.VERCEL_PROJECT_ID)
    requireState(
      result?.accountId === env.VERCEL_ORG_ID &&
        result.id === env.VERCEL_PROJECT_ID &&
        result.name === 'findmydoc-portal' &&
        result.autoExposeSystemEnvs === true &&
        result.oidcTokenConfig?.enabled === true &&
        result.oidcTokenConfig.issuerMode === 'team' &&
        ['all_except_custom_domains', 'all'].includes(result.ssoProtection?.deploymentType),
      'Unexpected Preview project, protection or OIDC issuer.',
    )
  }
  async function deployment(host) {
    const result = await call('v13/deployments/' + host)
    const meta = result?.meta
    requireState(
      result?.projectId === env.VERCEL_PROJECT_ID &&
        result.team?.id === env.VERCEL_ORG_ID &&
        result.readyState === 'READY' &&
        (result.target == null || result.target === 'preview') &&
        result.customEnvironmentId == null &&
        /^dpl_[A-Za-z0-9]+$/.test(result.id ?? '') &&
        deploymentHost.test(result.url ?? '') &&
        meta?.githubCommitOrg === 'findmydoc-platform' &&
        meta.githubCommitRepo === 'website' &&
        meta.githubCommitRef === 'main' &&
        /^[a-f0-9]{40}$/.test(meta.githubCommitSha ?? '') &&
        (host === alias
          ? result.aliasAssigned === true
          : result.url === config.host &&
            meta.githubCommitSha === env.GITHUB_SHA &&
            meta.workspacePreviewRun === env.GITHUB_RUN_ID),
      'Could not verify the Preview deployment or alias.',
    )
    return result.id
  }
  return {
    main,
    project,
    current: () => deployment(alias),
    candidate: () => deployment(config.host),
    assign: (id) => call('v2/deployments/' + id + '/aliases', { alias, redirect: null }),
  }
}

async function readerAccess(env, config, request) {
  const jwt = await request('GitHub workflow identity', config.identity, env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
  requireState(typeof jwt?.value === 'string' && /^\S+$/.test(jwt.value), 'No workflow identity.')
  const sts = await request('Google identity exchange', 'https://sts.googleapis.com/v1/token', null, {
    audience: config.audience,
    grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    subject_token: jwt.value,
  })
  requireState(
    sts?.token_type === 'Bearer' &&
      sts.expires_in > 0 &&
      typeof sts.access_token === 'string' &&
      /^\S+$/.test(sts.access_token),
    'Invalid Google identity exchange.',
  )
  const call = (action, body) =>
    request('Reader policy ' + action, config.account + ':' + action, sts.access_token, body)
  const get = () => call('getIamPolicy', { options: { requestedPolicyVersion: 3 } })
  const policy = async (value, bindings) => {
    const result = await call('setIamPolicy', {
      policy: { version: value.version, etag: value.etag, bindings },
      updateMask: 'bindings,etag',
    })
    requireState(result?.etag && result.etag !== value.etag, 'Missing updated reader policy version.')
    const verified = await get()
    requireState(verified?.etag === result.etag, 'Concurrent reader policy change. Check the alias and grant.')
    return verified
  }
  return { get, policy }
}

function runtimeMember(config, policy) {
  const bindings = policy?.bindings
  requireState(
    typeof policy?.etag === 'string' &&
      policy.etag.length > 0 &&
      [1, 3].includes(policy.version) &&
      Array.isArray(bindings) &&
      [1, 2].includes(bindings.length) &&
      bindings.every(
        (binding) => binding?.condition == null && Array.isArray(binding?.members) && binding.members.length === 1,
      ),
    'Invalid reader policy. Check existing grants.',
  )
  const editor = bindings.find((entry) => entry.role === config.editor.role)
  const runtime = bindings.find((entry) => entry.role === workloadRole)
  requireState(
    editor?.members[0] === config.editor.members[0] &&
      (bindings.length === 1 || typeof runtime?.members[0] === 'string'),
    'Unexpected reader policy. Check publisher and runtime grants.',
  )
  return runtime?.members[0]
}

async function moveAlias(deployments, before, target, restore) {
  requireState(
    (await deployments.current()) === before,
    'Concurrent Preview alias change. Inspect the reader before retrying.',
  )
  let attempted = false
  try {
    await deployments.main()
    attempted = true
    await deployments.assign(target)
  } catch (error) {
    if (!attempted || error instanceof RejectedRequest) {
      const current = await deployments.current()
      if (current === target) return
      requireState(current === before, 'Unexpected Preview alias after rejection. Check the reader manually.')
      await restore()
      throw error
    }
  }
  for (const delay of [0, 250, 1000]) {
    if (delay) await pause(delay)
    const current = await deployments.current()
    if (current === target) return
    requireState(current === before, 'Unexpected Preview alias. Check the reader manually.')
  }
  throw new PublicationError(
    'Preview alias assignment unconfirmed. Verify live routing and the reader before retrying.',
  )
}

async function verifyPublishedAccess({ deployments, reader, config, target, updated, transport }) {
  const verifyTarget = async () => {
    const [active, policy] = await Promise.all([deployments.current(), reader.get()])
    requireState(
      active === target && policy?.etag === updated.etag && runtimeMember(config, policy) === config.subject(target),
      'Verify the live alias and matching reader policy before accepting Preview.',
    )
  }
  await verifyTarget()
  try {
    await verifyProtection(transport)
  } catch (error) {
    if (!(error instanceof UnprotectedLogin)) throw error
    await verifyTarget()
    const revoked = await reader.policy(updated, [config.editor])
    requireState(runtimeMember(config, revoked) === undefined, 'Verify reader revocation manually.')
    throw new PublicationError(
      'The exposed Preview runtime grant was revoked. Restore Vercel protection before retrying.',
    )
  }
}

export async function publishPreview(env, transport = fetch) {
  const config = configuration(env)
  const request = requests(transport)
  const deployments = deploymentAccess(env, config, request)
  const [before, target] = await Promise.all([
    deployments.current(),
    deployments.candidate(),
    deployments.project(),
    deployments.main(),
    verifyProtection(transport),
  ])
  const reader = await readerAccess(env, config, request)
  const previous = await reader.get()
  const member = runtimeMember(config, previous)
  const subject = config.subject(target)
  requireState(
    member === undefined || member === config.subject(before) || member === subject,
    'The reader grant does not match the live alias.',
  )
  if (member === subject && before === target) return
  await deployments.main()
  requireState((await deployments.current()) === before, 'The Preview alias changed before publication.')
  const updated =
    member === subject
      ? previous
      : await reader.policy(previous, [config.editor, { role: workloadRole, members: [subject] }])
  requireState(runtimeMember(config, updated) === subject, 'Reader grant verification failed.')
  if (before !== target) {
    await moveAlias(deployments, before, target, async () => {
      if (member === subject) return
      const restored = await reader.policy(updated, previous.bindings)
      requireState(runtimeMember(config, restored) === member, 'Reader policy rollback needs verification.')
      throw new PublicationError('Preview alias unchanged. The previous grant was restored.')
    })
  }
  await verifyPublishedAccess({ deployments, reader, config, target, updated, transport })
}

if (process.argv[1] === import.meta.filename) {
  try {
    await publishPreview(process.env)
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        'Verified the protected Website Preview alias and its Workspace reader grant.\n',
      )
    }
    process.stdout.write('Protected Preview alias and Workspace reader verified.\n')
  } catch (error) {
    process.stderr.write(
      (error instanceof PublicationError
        ? error.message
        : 'Preview verification failed. Check the alias and reader policy.') + '\n',
    )
    process.exitCode = 1
  }
}
