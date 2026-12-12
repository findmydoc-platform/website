import { copyEditorDeploymentToken, copyEditorOrigin, vercelCopyEditor } from './editorOrigins'

const timeouts = {
  catalog: 10_000,
  prepare: 30_000,
  review: 30_000,
  'delivery-status': 12_000,
}

export function copyEditorService(requestHeaders: Headers) {
  const deployment = vercelCopyEditor()
  const origin = deployment?.serviceOrigin ?? copyEditorOrigin()
  const serviceToken = process.env.UI_COPY_EDITOR_SERVICE_TOKEN
  if (!origin || !serviceToken || serviceToken.length < 32) return null

  const destination = new URL(origin)
  if (
    !deployment &&
    process.env.VERCEL === '1' &&
    (destination.protocol !== 'https:' || !destination.hostname.endsWith('.findmydoc.eu') || destination.port)
  ) {
    return null
  }
  const deploymentToken = copyEditorDeploymentToken(requestHeaders)
  if (deployment && !deploymentToken) return null

  return {
    post(operation: keyof typeof timeouts, body: object) {
      return fetch(new URL(`/internal/${operation}`, destination), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${serviceToken}`,
          'content-type': 'application/json',
          ...(deploymentToken && { 'x-vercel-trusted-oidc-idp-token': deploymentToken }),
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(timeouts[operation]),
      })
    },
  }
}

export type CopyEditorService = NonNullable<ReturnType<typeof copyEditorService>>
