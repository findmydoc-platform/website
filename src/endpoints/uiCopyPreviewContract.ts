import { createHash } from 'node:crypto'

import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

const issuer = 'https://token.actions.githubusercontent.com'
const githubKeys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))
const subject = 'repo:findmydoc-platform@182466520/ui-copy@1463808616:environment:website-preview'

const workflow = z.object({
  repository: z.literal('findmydoc-platform/ui-copy'),
  repository_id: z.literal('1463808616'),
  repository_owner_id: z.literal('182466520'),
  ref: z.literal('refs/heads/main'),
  event_name: z.literal('workflow_dispatch'),
  workflow_ref: z.literal('findmydoc-platform/ui-copy/.github/workflows/initialize-preview.yml@refs/heads/main'),
  environment: z.literal('website-preview'),
})

const catalog = z.strictObject({
  commit: z.string().regex(/^[a-f0-9]{40}$/),
  files: z.strictObject({ de: z.string(), en: z.string() }),
})

export async function authorizeUiCopyPreview(req: PayloadRequest): Promise<Response | z.infer<typeof catalog>> {
  // Bearer credentials go through the Website's Supabase authentication strategy.
  const token = req.headers.get('authorization')?.match(/^GitHubOIDC (\S+)$/)?.[1]
  if (!token) return new Response(null, { status: 403 })

  const verified = await jwtVerify(token, githubKeys, {
    algorithms: ['RS256'],
    issuer,
    subject,
    requiredClaims: ['exp', 'iat', 'aud'],
  }).catch(() => null)
  if (!verified || !workflow.safeParse(verified.payload).success) return new Response(null, { status: 403 })

  const parsed = catalog.safeParse(await req.json?.().catch(() => undefined))
  if (!parsed.success) return new Response(null, { status: 400 })

  const {
    commit,
    files: { de, en },
  } = parsed.data
  const digest = createHash('sha256')
    .update(JSON.stringify({ commit, files: { de, en } }))
    .digest('hex')
  if (verified.payload.aud !== 'findmydoc:ui-copy:initialize-preview:' + digest) {
    return new Response(null, { status: 403 })
  }

  return parsed.data
}
