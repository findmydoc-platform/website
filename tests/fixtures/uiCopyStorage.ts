import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'

export async function previewStorage({
  publicBucket = false,
  duplicateCode = 'KeyAlreadyExists',
  beforeRemove,
}: { publicBucket?: boolean; duplicateCode?: string; beforeRemove?: (paths: string[]) => Promise<void> } = {}) {
  let serviceRole = randomUUID()
  const files = new Map<string, string>()
  const blocked = new Set<string>()
  const failedReads = new Set<string>()
  const requests: string[] = []
  const pending = new Set<string>()
  let releaseUploads: () => void
  const uploads = new Promise<void>((resolve) => {
    releaseUploads = resolve
  })
  const storage = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (request.headers.apikey !== serviceRole || request.headers.authorization !== `Bearer ${serviceRole}`) {
      response.writeHead(401).end()
      return
    }
    if (url.pathname === '/storage/v1/bucket/private-copy' && request.method === 'GET') {
      requests.push(url.pathname)
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ id: 'private-copy', name: 'private-copy', public: publicBucket }))
      return
    }
    if (url.pathname.startsWith('/storage/v1/object/info/') && request.method === 'GET') {
      const file = files.get(url.pathname.slice('/storage/v1/object/info'.length))
      response
        .writeHead(file === undefined ? 404 : 200, { 'Content-Type': 'application/json' })
        .end(
          JSON.stringify(
            file === undefined ? { code: 'NoSuchKey', message: 'Object not found' } : { size: file.length },
          ),
        )
      return
    }
    if (!url.pathname.startsWith('/storage/v1/object/')) {
      response.writeHead(404).end()
      return
    }
    const path = url.pathname.slice('/storage/v1/object'.length)
    requests.push(path)
    if (blocked.has(path)) {
      response.writeHead(403).end()
      return
    }
    if (request.method === 'DELETE' && path === '/private-copy') {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
      const { prefixes } = JSON.parse(Buffer.concat(chunks).toString())
      if (!Array.isArray(prefixes)) {
        response.writeHead(400).end()
        return
      }
      await beforeRemove?.(prefixes)
      const removed = prefixes.filter((key) => files.delete('/private-copy/' + key))
      response
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify(removed.map((name) => ({ name }))))
      return
    }
    if (request.method === 'POST') {
      if (request.headers['x-upsert'] !== 'false' || request.headers['content-type'] !== 'application/json') {
        response.writeHead(400).end()
        return
      }
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
      if (files.has(path)) {
        response.writeHead(400, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            statusCode: '409',
            code: duplicateCode,
            error: 'Duplicate',
            message: 'The resource already exists',
          }),
        )
        return
      }
      files.set(path, Buffer.concat(chunks).toString())
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ Key: path.slice(1) }))
      return
    }
    if (request.method !== 'GET') {
      response.writeHead(405).end()
      return
    }
    if (failedReads.has(path)) {
      response.writeHead(503).end()
      return
    }
    if (pending.delete(path)) {
      if (!pending.size) releaseUploads()
      await uploads
    }
    const file = files.get(path)
    response.writeHead(file === undefined ? 404 : 200, { 'Content-Type': 'application/json' }).end(file)
  })
  storage.listen(0, 'localhost')
  await once(storage, 'listening')
  const address = storage.address()
  if (!address || typeof address === 'string') throw new Error('Test storage did not bind')
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('S3_BUCKET', 'private-copy')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', `http://localhost:${address.port}`)
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', serviceRole)
  return {
    files,
    blocked,
    failedReads,
    pending,
    requests,
    rotateCredentials() {
      serviceRole = randomUUID()
      vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', serviceRole)
    },
    close: async () => {
      releaseUploads()
      storage.close()
      await once(storage, 'close')
    },
  }
}
