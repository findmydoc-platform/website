import { execFileSync } from 'node:child_process'
import { readCliAuthConfig } from '@vercel/cli-auth/credentials-store.js'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import {
  normalizePreviewRecipients,
  validatePreviewDigests,
} from '../src/features/transactionalEmail/previewRecipients'

export type Provider = {
  query(url: string, options: RequestInit): Promise<Response>
  read(path: string): Promise<unknown>
  write(
    path: string,
    method: 'PATCH' | 'POST',
    body: { value: string; key?: string; target?: string[]; type?: string },
  ): Promise<void>
}

export const profile: Provider = {
  query(url, options) {
    const bypass = process.env.PREVIEW_EMAIL_STATUS_BYPASS_SECRET
    const headers = new Headers(options.headers)
    if (bypass) headers.set('x-vercel-protection-bypass', bypass)
    return fetch(url, { ...options, headers })
  },
  async read(path) {
    const command =
      'source "$HOME/automations/vercel/profiles.zsh" && vercel-findmydoc api "$1" --scope findmydoc --non-interactive --raw'
    // The CLI subprocess needs its profile and executable path only.
    const environment: Partial<NodeJS.ProcessEnv> = {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      VERCEL_TOKEN_STORAGE: process.env.VERCEL_TOKEN_STORAGE,
      VERCEL_TELEMETRY_DISABLED: '1',
    }
    const result = execFileSync('zsh', ['-f', '-c', command, 'preview-email', path], {
      env: environment as NodeJS.ProcessEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 30000,
    })
    return JSON.parse(result)
  },
  // vercel api retries failed requests. Issue the one mutation with the verified CLI profile instead.
  async write(path, method, body) {
    const { token } = z
      .object({ token: z.string().min(1) })
      .parse(readCliAuthConfig(join(homedir(), '.vercel-findmydoc')))
    const response = await fetch('https://api.vercel.com' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error()
  },
}

export const recipientsKey = 'LETTERMINT_PREVIEW_RECIPIENTS'
const entry = z.object({ key: z.string() })
const onlyPreview = entry.extend({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/),
  type: z.enum(['encrypted', 'plain']),
  target: z.union([z.tuple([z.literal('preview')]), z.literal('preview')]),
  gitBranch: z.null().optional(),
  customEnvironmentIds: z.tuple([]).nullish(),
  configurationId: z.null().optional(),
  edgeConfigId: z.null().optional(),
  updatedAt: z.number().optional(),
})

export async function readConfiguration(provider: Provider, needStatus = false) {
  const team = z
    .object({ slug: z.literal('findmydoc'), id: z.string().regex(/^team_[A-Za-z0-9_-]+$/) })
    .parse(await provider.read('/v2/teams/findmydoc'))
  const project = z
    .object({
      name: z.literal('findmydoc-portal'),
      accountId: z.literal(team.id),
      id: z.string().regex(/^prj_[A-Za-z0-9_-]+$/),
    })
    .parse(await provider.read('/v9/projects/findmydoc-portal'))
  const { data } = z
    .object({ data: z.array(entry), pagination: z.object({ next: z.null() }) })
    .parse(await provider.read(`/v1/env?projectId=${project.id}&search=PREVIEW_`))
  const { envs } = z
    .object({ envs: z.array(z.looseObject({ key: z.string() })), pagination: z.object({ next: z.null() }).optional() })
    .parse(await provider.read(`/v10/projects/${project.id}/env?decrypt=false`))

  async function selected(key: string) {
    if (data.some((row) => row.key === key)) throw new Error()
    const rows = envs.filter((row) => row.key === key)
    if (!rows.length) return
    const [meta] = z.tuple([onlyPreview]).parse(rows)
    if (key === 'PREVIEW_EMAIL_STATUS_SECRET' && meta.type !== 'encrypted') throw new Error()
    return onlyPreview
      .extend({
        key: z.literal(key),
        id: z.literal(meta.id),
        type: z.literal(meta.type),
        value: z.string(),
        decrypted: z.literal(true).optional(),
      })
      .parse(await provider.read(`/v1/projects/${project.id}/env/${meta.id}`))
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

type Saved = Awaited<ReturnType<typeof readConfiguration>>
const preview = 'preview.findmydoc.eu'

async function binding(provider: Provider, saved: Saved) {
  const alias = z
    .object({
      alias: z.literal(preview),
      projectId: z.literal(saved.projectId),
      deploymentId: z.string().regex(/^dpl_[A-Za-z0-9_-]{1,128}$/),
      deletedAt: z.null().optional(),
      redirect: z.null().optional(),
    })
    .parse(await provider.read(`/v4/aliases/${preview}?projectId=${saved.projectId}`))
  return alias.deploymentId
}

export async function activeState(provider: Provider, saved: Saved, address?: string) {
  const secret = z
    .string()
    .min(32)
    .regex(/^[A-Za-z0-9._~+\/-]+=*$/)
    .parse(saved.credential?.value)
  const deploymentId = await binding(provider, saved)
  z.object({
    id: z.literal(deploymentId),
    projectId: z.literal(saved.projectId),
    team: z.object({ id: z.literal(saved.teamId), slug: z.literal('findmydoc') }),
    target: z.null(),
    customEnvironment: z.null().optional(),
    readyState: z.literal('READY'),
  }).parse(await provider.read(`/v13/deployments/${deploymentId}`))
  const response = await provider.query(`https://${preview}/api/internal/transactional-email/preview-recipients`, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
    headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
    body: JSON.stringify({ recipients: saved.recipients, legacyDigests: saved.legacyDigests, address }),
  })
  if (response.status !== 200) throw new Error()
  const data = z
    .object({
      deploymentId: z.literal(deploymentId),
      matches: z.boolean(),
      active: z.boolean().optional(),
      configured: z.boolean().optional(),
      legacyBlocked: z.boolean().optional(),
      activeUnresolvedLegacyCount: z.int().nonnegative(),
      unresolvedLegacyCount: z.int().min(0).max(saved.legacyDigests.length),
    })
    .parse(await response.json())
  if (
    address &&
    (data.active === undefined ||
      data.legacyBlocked === undefined ||
      data.configured !== (saved.recipients.includes(address) || data.legacyBlocked))
  )
    throw new Error()
  if ((await binding(provider, saved)) !== deploymentId) throw new Error()
  return data
}
