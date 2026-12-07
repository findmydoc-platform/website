import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { request, type APIRequestContext } from '@playwright/test'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { runEditorialPilot } from '../../../scripts/media-editorial-pilot'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'editorial-pilot-test-'))
  vi.stubEnv('MEDIA_PILOT_ADMIN_STATE', 'synthetic-platform-session')
  vi.stubEnv('S3_ENDPOINT', 'https://storage.example.test')
  vi.stubEnv('S3_ACCESS_KEY_ID', 'fixture-access')
  vi.stubEnv('S3_SECRET_ACCESS_KEY', 'fixture-secret') // pragma: allowlist secret
  vi.stubEnv('S3_BUCKET', 'fixture-bucket')
  vi.stubEnv('S3_REGION', 'us-east-1')
})

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  await rm(directory, { recursive: true, force: true })
})

function response(status: number, body?: unknown) {
  return { ok: () => status === 200, status: () => status, json: async () => body }
}

function stubPayloadSession(session: ReturnType<typeof response>) {
  const anonymous = { dispose: async () => undefined }
  const get = vi.fn(async (route: string) => {
    if (route === '/api/platformStaff/me?depth=0') return session
    if (route === '/api/platformStaff?limit=1&depth=0') return response(200, { docs: [{ id: 741 }] })
    if (route === '/api/categories?limit=1&depth=0') return response(200, { docs: [{ id: 36 }] })
    throw new Error('Unexpected Preview read')
  })
  const post = vi.fn(async (route: string, _options: Parameters<APIRequestContext['post']>[1]) => {
    if (route === '/api/platformContentMedia') return response(200, { doc: { id: 52 } })
    if (route === '/api/posts?locale=de&draft=false') return response(409)
    throw new Error('Unexpected Preview write')
  })
  vi.spyOn(request, 'newContext').mockImplementation(async (options) => {
    return (options?.storageState === 'synthetic-platform-session'
      ? { ...anonymous, get, post }
      : anonymous) as unknown as APIRequestContext
  })
  return post
}

it('publishes the new fixture under the current platform staff account and keeps the existing category selection', async () => {
  const post = stubPayloadSession(response(200, { user: { id: 29, collection: 'platformStaff' } }))

  await expect(runEditorialPilot('prepare', join(directory, 'baseline.json'))).rejects.toThrow('cms-publish-http-409')

  const publication = post.mock.calls.find(([route]) => route === '/api/posts?locale=de&draft=false')
  expect(publication?.[1]?.data).toMatchObject({ authors: [29], categories: [36], heroImage: 52 })
})

it.each([
  { name: 'rejected session', session: response(401), reason: 'platform-staff-session-http-401' },
  { name: 'missing user', session: response(200, { user: null }), reason: 'invalid-platform-staff-session' },
  {
    name: 'numeric string ID',
    session: response(200, { user: { id: '29', collection: 'platformStaff' } }),
    reason: 'invalid-platform-staff-session',
  },
  {
    name: 'different user collection',
    session: response(200, { user: { id: 29, collection: 'clinicStaff' } }),
    reason: 'invalid-platform-staff-session',
  },
])('stops before creating a fixture with a $name', async ({ session, reason }) => {
  const post = stubPayloadSession(session)

  await expect(runEditorialPilot('prepare', join(directory, 'baseline.json'))).rejects.toThrow(reason)

  expect(post.mock.calls.length).toBe(0)
  expect(await readdir(directory)).toEqual([])
})
