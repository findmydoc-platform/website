import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

import { contentDigest } from '@/features/uiCopy/review/receipts'
import { isProductionCopyRuntime, runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'

const issuer = 'https://token.actions.githubusercontent.com'
const keys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))
const repository = 'findmydoc-platform/ui-copy'
const main = 'refs/heads/main'
export const commitSha = z.string().regex(/^[a-f0-9]{40}$/)
export const digestHex = z.string().regex(/^[a-f0-9]{64}$/)
export const operationId = z.string().regex(/^[1-9]\d{0,19}$/)

export const privateResponse = (status: number, body?: unknown) =>
  body === undefined
    ? new Response(null, { status, headers: { 'cache-control': 'private, no-store' } })
    : Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } })

export async function authorizeCopyOperation<Schema extends z.ZodType>(
  req: PayloadRequest,
  scope: 'release' | 'retention',
  schema: Schema,
  action: (body: z.output<Schema>) => string,
  boundary: 'delivery' | 'promotion-proof' | 'production-stage' = 'delivery',
): Promise<Response | { input: z.output<Schema>; runId: string; target: 'preview' | 'production' }> {
  const production = isProductionCopyRuntime()
  const preview = runtimePilotEnabled()
  if (
    (!production && !preview) ||
    (boundary === 'promotion-proof' && !preview) ||
    (boundary === 'production-stage' && !production)
  )
    return privateResponse(403)
  const target = production || boundary === 'promotion-proof' ? 'production' : 'preview'
  const token = req.headers.get('authorization')?.match(/^GitHubOIDC (\S+)$/)?.[1]
  const variable = 'UI_COPY_' + (target === 'production' ? 'PRODUCTION_' : '') + scope.toUpperCase()
  const pin = process.env[variable + '_WORKFLOW_SHA']
  const actors = process.env[variable + '_OPERATOR_IDS']
  const caller = scope + '-website-copy' + (target === 'production' ? '-production' : '')
  const job = 'run-website-copy-' + (target === 'production' ? 'production-' : '') + scope
  const allowedActors = new Set(
    actors
      ?.split(',')
      .map((value) => value.trim())
      .filter((value) => operationId.safeParse(value).success),
  )
  if (!token || !commitSha.safeParse(pin).success || allowedActors.size === 0) return privateResponse(403)

  const verified = await jwtVerify(token, keys, {
    algorithms: ['RS256'],
    issuer,
    subject: 'repo:findmydoc-platform@182466520/ui-copy@1463808616:ref:' + main,
    requiredClaims: ['exp', 'iat', 'aud'],
    maxTokenAge: '1m',
  }).catch(() => null)
  const claims = verified?.payload
  if (
    !claims ||
    claims.repository !== repository ||
    claims.repository_id !== '1463808616' ||
    claims.repository_owner_id !== '182466520' ||
    claims.ref !== main ||
    claims.environment !== undefined ||
    claims.event_name !== 'workflow_dispatch' ||
    typeof claims.actor_id !== 'string' ||
    !allowedActors.has(claims.actor_id) ||
    !operationId.safeParse(claims.run_attempt).success ||
    typeof claims.run_id !== 'string' ||
    !operationId.safeParse(claims.run_id).success ||
    !commitSha.safeParse(claims.sha).success ||
    claims.workflow_ref !== repository + '/.github/workflows/' + caller + '.yml@' + main ||
    claims.job_workflow_ref !== repository + '/.github/workflows/' + job + '.yml@' + pin ||
    claims.job_workflow_sha !== pin
  )
    return privateResponse(403)

  const parsed = schema.safeParse(await req.json?.().catch(() => undefined))
  if (!parsed.success) return privateResponse(400)
  const namespace = 'findmydoc:ui-copy:' + target + ':' + action(parsed.data) + ':'
  if (claims.aud !== namespace + contentDigest(JSON.stringify(parsed.data))) return privateResponse(403)
  return { input: parsed.data, runId: claims.run_id, target }
}
