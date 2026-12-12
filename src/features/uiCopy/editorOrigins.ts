import { runtimePilotEnabled } from '@/globals/UiCopyDelivery/preview'

export const COPY_EDITOR_SHELL_ROOT = '/copy-editor'

const editorDeployment = /^https:\/\/findmydoc-ui-copy-editor-[a-z0-9]{9}-findmydoc\.vercel\.app$/
const vercelHostname = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/

export function vercelCopyEditor() {
  const serviceOrigin = process.env.UI_COPY_EDITOR_SERVICE_ORIGIN
  const websiteHost = process.env.VERCEL_URL
  if (
    process.env.VERCEL !== '1' ||
    process.env.VERCEL_ENV !== 'preview' ||
    !runtimePilotEnabled() ||
    !serviceOrigin ||
    !editorDeployment.test(serviceOrigin) ||
    !websiteHost ||
    !vercelHostname.test(websiteHost)
  ) {
    return null
  }
  return { websiteOrigin: `https://${websiteHost}`, serviceOrigin }
}

function configuredEditorOrigin() {
  const configured = process.env.UI_COPY_EDITOR_ORIGIN
  if (!configured) return null
  const url = URL.parse(configured)
  if (url?.origin !== configured) return null
  if (url.protocol === 'https:') return url.origin
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  return process.env.NODE_ENV !== 'production' && url.protocol === 'http:' && loopback ? url.origin : null
}

export function copyEditorBrowserMode() {
  if (process.env.UI_COPY_EDITOR_SERVICE_ORIGIN !== undefined) {
    const deployment = vercelCopyEditor()
    return deployment && { mode: 'same-origin' as const, origin: deployment.websiteOrigin }
  }
  const configuredOrigin = configuredEditorOrigin()
  return configuredOrigin ? { mode: 'cross-origin' as const, origin: configuredOrigin } : null
}

export function copyEditorOrigin() {
  return copyEditorBrowserMode()?.origin ?? null
}

export function copyEditorDeploymentToken(headers: Headers) {
  // Vercel injects the invocation identity separately from an incoming Trusted Sources credential.
  return process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview' ? headers.get('x-vercel-oidc-token') : null
}
