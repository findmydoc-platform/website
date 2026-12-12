import type { NextRequest } from 'next/server'

import { SEARCH_ROBOTS_HEADER_VALUE } from '@/features/searchIndexing'
import { COPY_EDITOR_SHELL_ROOT, copyEditorDeploymentToken, vercelCopyEditor } from './editorOrigins'

const assets = new Map([
  ['index.html', { path: '/', type: 'text/html' }],
  ['editor.css', { path: '/editor.css', type: 'text/css' }],
  ['editor.mjs', { path: '/editor.mjs', type: 'text/javascript' }],
  ['copy-browser.mjs', { path: '/copy-browser.mjs', type: 'text/javascript' }],
  ['preview-location.mjs', { path: '/preview-location.mjs', type: 'text/javascript' }],
  ['autosave.mjs', { path: '/autosave.mjs', type: 'text/javascript' }],
])

const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "connect-src 'self'",
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; '),
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': SEARCH_ROBOTS_HEADER_VALUE,
}

const maxAssetBytes = 256 * 1024

async function readAsset(response: Response, contentType: string) {
  if (
    response.status !== 200 ||
    response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== contentType ||
    !response.body
  ) {
    await response.body?.cancel()
    return null
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let content = ''
  try {
    let chunk = await reader.read()
    while (!chunk.done) {
      bytes += chunk.value.byteLength
      if (bytes > maxAssetBytes) return null
      content += decoder.decode(chunk.value, { stream: true })
      chunk = await reader.read()
    }
    return content + decoder.decode()
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}

export async function serveCopyEditorShell(request: NextRequest) {
  const deployment = vercelCopyEditor()
  const { origin, pathname, search } = request.nextUrl
  if (!deployment || origin !== deployment.websiteOrigin || search) {
    return new Response(null, { status: 404, headers })
  }
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET' } })
  }
  if (pathname === COPY_EDITOR_SHELL_ROOT) {
    return new Response(null, {
      status: 307,
      headers: { ...headers, Location: COPY_EDITOR_SHELL_ROOT + '/index.html' },
    })
  }
  if (!pathname.startsWith(COPY_EDITOR_SHELL_ROOT + '/')) {
    return new Response(null, { status: 404, headers })
  }
  const name = pathname.slice(COPY_EDITOR_SHELL_ROOT.length + 1)
  if (name === 'editor-config') {
    return Response.json({ websiteOrigin: deployment.websiteOrigin }, { headers })
  }
  const asset = assets.get(name)
  if (!asset) return new Response(null, { status: 404, headers })
  const token = copyEditorDeploymentToken(request.headers)
  if (!token) return new Response(null, { status: 503, headers })

  try {
    const response = await fetch(new URL(asset.path, deployment.serviceOrigin), {
      method: 'GET',
      headers: { 'x-vercel-trusted-oidc-idp-token': token },
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    const content = await readAsset(response, asset.type)
    if (content !== null) {
      return new Response(content, { headers: { ...headers, 'Content-Type': `${asset.type}; charset=utf-8` } })
    }
  } catch {
    // Keep upstream errors and credentials out of the browser response.
  }
  return new Response(null, { status: 502, headers })
}
