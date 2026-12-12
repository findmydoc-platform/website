import { createHash } from 'node:crypto'

import de from '@findmydoc-platform/ui-copy/de.json'
import en from '@findmydoc-platform/ui-copy/en.json'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { vi } from 'vitest'

const signingKey = generateKeyPair('RS256')
const issuer = 'https://token.actions.githubusercontent.com'
const workflowSha = 'd'.repeat(40)
const operatorId = '12345'

export function stubPreviewWorkflow() {
  vi.stubEnv('UI_COPY_PREVIEW_WORKFLOW_SHA', workflowSha)
  vi.stubEnv('UI_COPY_PREVIEW_OPERATOR_ID', operatorId)
}

export async function stubWorkflowIssuer() {
  const key = await exportJWK((await signingKey).publicKey)
  const fetchLocal = globalThis.fetch
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.href === issuer + '/.well-known/jwks') return Response.json({ keys: [{ ...key, kid: 'github' }] })
    if (
      url.protocol === 'http:' &&
      url.hostname === 'localhost' &&
      url.origin === process.env.NEXT_PUBLIC_SUPABASE_URL
    ) {
      return fetchLocal(input, init)
    }
    throw new Error('Unexpected workflow request')
  })
}

export function candidate(label = 'Testversand') {
  const german = structuredClone(de)
  german.auth.passwordRecovery.request.submit = label
  return { commit: 'a'.repeat(40), files: { de: JSON.stringify(german, null, 2) + '\n', en: JSON.stringify(en) } }
}

export async function workflowHeaders(
  body: object = candidate(),
  claims: Record<string, unknown> = {},
  key = signingKey,
  audience = 'findmydoc:ui-copy:initialize-preview:',
) {
  const digest = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  const token = await new SignJWT({
    iss: issuer,
    aud: audience + digest,
    sub: 'repo:findmydoc-platform@182466520/ui-copy@1463808616:ref:refs/heads/main',
    repository: 'findmydoc-platform/ui-copy',
    repository_id: '1463808616',
    repository_owner_id: '182466520',
    ref: 'refs/heads/main',
    event_name: 'workflow_dispatch',
    workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/initialize-preview.yml@refs/heads/main',
    sha: workflowSha,
    workflow_sha: workflowSha,
    actor_id: operatorId,
    run_attempt: '1',
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'github' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign((await key).privateKey)
  return new Headers({ Authorization: 'GitHubOIDC ' + token, 'Content-Type': 'application/json' })
}
