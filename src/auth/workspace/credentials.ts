import { decodeJwt } from 'jose'
import { z } from 'zod'
import type { WorkspaceConfiguration } from './configuration'

const scope = [
  'https://www.googleapis.com/auth/admin.directory.group.member.readonly',
  'https://www.googleapis.com/auth/admin.directory.user.readonly',
]
const accessToken = z.string().min(1).regex(/^\S+$/)
const exchangeResponse = z.object({
  access_token: accessToken,
  token_type: z.literal('Bearer'),
  expires_in: z.number().positive(),
})
const readerResponse = z.object({ accessToken, expireTime: z.string() })

async function exchange(
  url: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  bearer?: string,
): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: { 'content-type': 'application/json', ...(bearer ? { authorization: 'Bearer ' + bearer } : {}) },
    body: JSON.stringify(body),
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error('Workspace reader unavailable')
  }
  return response.json()
}

export async function directoryCredentials(config: WorkspaceConfiguration, signal: AbortSignal, headers?: Headers) {
  const preview = config.environment === 'preview'
  const token = preview ? headers?.get('x-vercel-oidc-token') : process.env.VERCEL_OIDC_TOKEN
  if (!token) throw new Error('Workload identity unavailable')
  const claims = decodeJwt(token)
  if (
    claims.environment !== config.environment ||
    (preview && claims.deployment_id !== process.env.VERCEL_DEPLOYMENT_ID) ||
    typeof claims.exp !== 'number' ||
    claims.exp * 1000 <= Date.now()
  )
    throw new Error('Workload identity unavailable')
  const federated = exchangeResponse.parse(
    await exchange(
      'https://sts.googleapis.com/v1/token',
      {
        audience: config.audience,
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        scope: 'https://www.googleapis.com/auth/cloud-platform',
        requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
        subject_token: token,
      },
      signal,
    ),
  )
  const endpoint =
    'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
    config.serviceAccount +
    ':generateAccessToken'
  const reader = readerResponse.parse(
    await exchange(endpoint, { scope, lifetime: '600s' }, signal, federated.access_token),
  )
  if (!(Date.parse(reader.expireTime) > Date.now())) throw new Error('Directory credentials expired')
  return reader.accessToken
}
