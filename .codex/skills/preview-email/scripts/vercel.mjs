import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { normalizePreviewRecipients, validatePreviewDigests } from './recipients.mjs'

const preview = 'preview.findmydoc.eu'
export const recipientsKey = 'LETTERMINT_PREVIEW_RECIPIENTS'

export class SettingsAccessDenied extends Error {
  constructor(resource, operation) {
    super(
      `Vercel denied ${operation} access to ${resource === 'shared-settings' ? 'shared team' : 'project'} environment settings.`,
    )
    this.resource = resource
    this.operation = operation
  }
}

function vercelApi(path, method = 'GET', body) {
  const args = [
    '--global-config',
    join(homedir(), '.vercel-findmydoc'),
    'api',
    path,
    '--scope',
    'findmydoc',
    '--non-interactive',
    '--raw',
  ]
  if (body) args.push('--method', method, '--input', '-', '--silent')
  try {
    const result = execFileSync('vercel', args, {
      env: {
        HOME: process.env.HOME,
        PATH: process.env.PATH,
        VERCEL_TOKEN_STORAGE: process.env.VERCEL_TOKEN_STORAGE,
        VERCEL_TELEMETRY_DISABLED: '1',
      },
      input: body && JSON.stringify(body),
      stdio: ['pipe', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 30000,
    })
    if (!body) return JSON.parse(result)
  } catch (error) {
    // The CLI reports API errors on stderr. Only propagate the operation and resource.
    const message = stripVTControlCharacters(String(error.stderr ?? ''))
    if (error.status === 1 && /\(403\)\s*$/m.test(message)) {
      if (path.startsWith('/v1/env?')) throw new SettingsAccessDenied('shared-settings', 'read')
      if (path.includes('/env')) throw new SettingsAccessDenied('project-settings', body ? 'write' : 'read')
    }
    throw new Error('Vercel request failed.')
  }
}

export const profile = {
  query(url, options) {
    const bypass = process.env.PREVIEW_EMAIL_STATUS_BYPASS_SECRET
    const headers = new Headers(options.headers)
    if (bypass) headers.set('x-vercel-protection-bypass', bypass)
    return fetch(url, { ...options, headers })
  },
  read: (path) => vercelApi(path),
  write: (path, method, body) => vercelApi(path, method, body),
}

function validId(value, pattern) {
  return typeof value === 'string' && pattern.test(value)
}

function validateScope(row) {
  const target = Array.isArray(row.target) ? row.target : [row.target]
  if (
    !validId(row.id, /^[A-Za-z0-9_-]+$/) ||
    !['encrypted', 'plain'].includes(row.type) ||
    target.length !== 1 ||
    target[0] !== 'preview' ||
    row.gitBranch != null ||
    (row.customEnvironmentIds != null &&
      (!Array.isArray(row.customEnvironmentIds) || row.customEnvironmentIds.length)) ||
    row.configurationId != null ||
    row.edgeConfigId != null ||
    (row.updatedAt !== undefined && !Number.isFinite(row.updatedAt))
  )
    throw new Error()
}

function checkedRows(rows) {
  if (!Array.isArray(rows) || !rows.every((row) => typeof row?.key === 'string')) throw new Error()
  return rows
}

export async function readConfiguration(provider, needStatus = false) {
  const team = await provider.read('/v2/teams/findmydoc')
  if (team.slug !== 'findmydoc' || !validId(team.id, /^team_[A-Za-z0-9_-]+$/)) throw new Error()
  const project = await provider.read('/v9/projects/findmydoc-portal')
  if (
    project.name !== 'findmydoc-portal' ||
    project.accountId !== team.id ||
    !validId(project.id, /^prj_[A-Za-z0-9_-]+$/)
  )
    throw new Error()

  const shared = await provider.read(`/v1/env?projectId=${project.id}&search=PREVIEW_`)
  const settings = await provider.read(`/v10/projects/${project.id}/env?decrypt=false`)
  if (shared.pagination?.next !== null || (settings.pagination !== undefined && settings.pagination?.next !== null))
    throw new Error()
  const data = checkedRows(shared.data)
  const envs = checkedRows(settings.envs)

  async function selected(key) {
    if (data.some((row) => row.key === key)) throw new Error()
    const rows = envs.filter((row) => row.key === key)
    if (!rows.length) return
    if (rows.length !== 1) throw new Error()
    const [meta] = rows
    validateScope(meta)
    if (key === 'PREVIEW_EMAIL_STATUS_SECRET' && meta.type !== 'encrypted') throw new Error()
    const row = await provider.read(`/v1/projects/${project.id}/env/${meta.id}`)
    validateScope(row)
    if (
      row.id !== meta.id ||
      row.key !== key ||
      row.type !== meta.type ||
      typeof row.value !== 'string' ||
      (row.decrypted !== undefined && row.decrypted !== true)
    )
      throw new Error()
    return { id: row.id, type: row.type, updatedAt: row.updatedAt, value: row.value }
  }

  const legacy = await selected('LETTERMINT_PREVIEW_RECIPIENT_DIGESTS')
  const legacyDigests = validatePreviewDigests(JSON.parse(legacy?.value ?? '[]'))
  const credential =
    needStatus || legacyDigests.length
      ? await selected('PREVIEW_EMAIL_STATUS_SECRET').catch(() => undefined)
      : undefined
  const list = await selected(recipientsKey)
  const recipients = normalizePreviewRecipients(JSON.parse(list?.value ?? '[]'))
  return { recipients, legacyDigests, legacy, credential, teamId: team.id, projectId: project.id, list }
}

async function binding(provider, saved) {
  const alias = await provider.read(`/v4/aliases/${preview}?projectId=${saved.projectId}`)
  if (
    alias.alias !== preview ||
    alias.projectId !== saved.projectId ||
    alias.deletedAt != null ||
    alias.redirect != null ||
    !validId(alias.deploymentId, /^dpl_[A-Za-z0-9_-]{1,128}$/)
  )
    throw new Error()
  return alias.deploymentId
}

export async function activeState(provider, saved, address) {
  const secret = saved.credential?.value
  if (!secret || secret.length < 32 || !/^[A-Za-z0-9._~+/-]+=*$/.test(secret)) throw new Error()
  const deploymentId = await binding(provider, saved)
  const deployment = await provider.read(`/v13/deployments/${deploymentId}`)
  if (
    deployment.id !== deploymentId ||
    deployment.projectId !== saved.projectId ||
    deployment.team?.id !== saved.teamId ||
    deployment.team.slug !== 'findmydoc' ||
    deployment.target !== null ||
    deployment.customEnvironment != null ||
    deployment.readyState !== 'READY'
  )
    throw new Error()
  const response = await provider.query(`https://${preview}/api/internal/transactional-email/preview-recipients`, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
    headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
    body: JSON.stringify({ recipients: saved.recipients, legacyDigests: saved.legacyDigests, address }),
  })
  if (response.status !== 200) throw new Error()
  const data = await response.json()
  if (
    data.deploymentId !== deploymentId ||
    typeof data.matches !== 'boolean' ||
    !Number.isSafeInteger(data.activeUnresolvedLegacyCount) ||
    data.activeUnresolvedLegacyCount < 0 ||
    !Number.isSafeInteger(data.unresolvedLegacyCount) ||
    data.unresolvedLegacyCount < 0 ||
    data.unresolvedLegacyCount > saved.legacyDigests.length
  )
    throw new Error()
  if (
    address &&
    (typeof data.active !== 'boolean' ||
      typeof data.legacyBlocked !== 'boolean' ||
      data.configured !== (saved.recipients.includes(address) || data.legacyBlocked))
  )
    throw new Error()
  if ((await binding(provider, saved)) !== deploymentId) throw new Error()
  return data
}
