import { once } from 'node:events'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'

export async function previewStorage() {
  const files = new Map<string, string>()
  const blocked = new Set<string>()
  const requests: string[] = []
  const pending = new Set<string>()
  let releaseUploads: () => void
  const uploads = new Promise<void>((resolve) => {
    releaseUploads = resolve
  })
  const storage = createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    requests.push(path)
    if (blocked.has(path)) {
      response.writeHead(403).end()
      return
    }
    if (request.method === 'PUT') {
      if (request.headers['if-none-match'] !== '*') {
        response.writeHead(400).end()
        return
      }
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(chunk)
      if (files.has(path)) {
        response.writeHead(412).end()
        return
      }
      files.set(path, Buffer.concat(chunks).toString())
      response.writeHead(200).end()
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
  vi.stubEnv('UI_COPY_S3_BUCKET', 'private-copy')
  vi.stubEnv('UI_COPY_S3_REGION', 'test-region')
  vi.stubEnv('UI_COPY_S3_ENDPOINT', `http://localhost:${address.port}`)
  vi.stubEnv('UI_COPY_S3_ACCESS_KEY_ID', randomUUID())
  vi.stubEnv('UI_COPY_S3_SECRET_ACCESS_KEY', randomUUID())
  return {
    files,
    blocked,
    pending,
    requests,
    close: async () => {
      releaseUploads()
      storage.close()
      await once(storage, 'close')
    },
  }
}
