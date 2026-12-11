import config from '@payload-config'
import { revalidateTag } from 'next/cache'
import { getPayload, handleEndpoints } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { candidate, stubPreviewWorkflow, stubWorkflowIssuer, workflowHeaders } from '../fixtures/uiCopyPreview'
import { previewStorage } from '../fixtures/uiCopyStorage'
import { mockUsers } from '../unit/helpers/mockUsers'

vi.mock('next/headers.js', () => ({ cookies: async () => ({ getAll: () => [] }) }))

it('reserves delivery references for the trusted operation even for platform admins in enabled Preview', async () => {
  const payload = await getPayload({ config })
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  const slug = 'uiCopyDelivery'
  const user = mockUsers.platform()
  const data = { activeCommit: 'a'.repeat(40), rollbackCommits: [] }

  await expect(payload.findGlobal({ slug, user, overrideAccess: false })).rejects.toMatchObject({ status: 403 })
  await expect(payload.updateGlobal({ slug, user, data, overrideAccess: false })).rejects.toMatchObject({ status: 403 })
  await expect(payload.updateGlobal({ slug, data, overrideAccess: true })).rejects.toMatchObject({ status: 403 })
  expect((await payload.findGlobal({ slug, overrideAccess: true })).activeCommit).toBeUndefined()
})

beforeAll(stubWorkflowIssuer)
beforeEach(stubPreviewWorkflow)
afterAll(() => vi.unstubAllGlobals())
afterEach(() => vi.unstubAllEnvs())

const initialize = (body: ReturnType<typeof candidate>, headers: Headers) =>
  handleEndpoints({
    config,
    request: new Request('https://payload-http-boundary.test/api/ui-copy/initialize-preview', {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    }),
  })

it('denies a signed workflow in Production and unsigned callers in Preview', async () => {
  const body = candidate()
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('VERCEL_ENV', 'production')
  await expect(initialize(body, await workflowHeaders(body))).resolves.toMatchObject({ status: 403 })
  vi.stubEnv('VERCEL_ENV', 'preview')
  await expect(initialize(body, new Headers())).resolves.toMatchObject({ status: 403 })
})

it('denies a signed dispatch when both the server pins and their claims are missing', async () => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('VERCEL_ENV', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_PREVIEW_WORKFLOW_SHA', undefined)
  vi.stubEnv('UI_COPY_PREVIEW_OPERATOR_ID', undefined)
  const body = candidate()
  const headers = await workflowHeaders(body, { actor_id: undefined, sha: undefined, workflow_sha: undefined })

  await expect(initialize(body, headers)).resolves.toMatchObject({ status: 403 })
})

it('activates only a complete immutable catalog and rejects a second initialization', async () => {
  const payload = await getPayload({ config })
  const storage = await previewStorage()
  const body = candidate()
  const submit = async (input = body) => initialize(input, await workflowHeaders(input))
  const read = () => payload.findGlobal({ slug: 'uiCopyDelivery', overrideAccess: true })
  const german = `/private-copy/catalogs/${body.commit}/de.json`
  const english = `/private-copy/catalogs/${body.commit}/en.json`
  try {
    storage.blocked.add(english)
    expect((await submit()).status).toBe(503)
    expect((await read()).activeCommit).toBeUndefined()
    expect(storage.files.get(german) === body.files.de).toBe(true)

    storage.blocked.clear()
    const conflict = candidate('Konflikt')
    expect((await initialize(conflict, await workflowHeaders(conflict))).status).toBe(409)
    expect(storage.files.get(german) === body.files.de).toBe(true)
    expect((await read()).activeCommit).toBeUndefined()

    const competitor = { ...candidate('Parallelversand'), commit: 'b'.repeat(40) }
    // Both requests must reach the final object read before either can initialize the Global.
    storage.pending.add(english)
    storage.pending.add(`/private-copy/catalogs/${competitor.commit}/en.json`)
    vi.mocked(revalidateTag).mockClear()
    const attempts = await Promise.all([submit(), submit(competitor)])
    expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409])
    const winner = attempts.findIndex(({ status }) => status === 200)
    const delivery = { activeCommit: [body.commit, competitor.commit][winner], rollbackCommits: [] }
    expect(await attempts[winner]!.json()).toEqual(delivery)
    expect(revalidateTag).toHaveBeenCalledExactlyOnceWith('global:uiCopyDelivery', { expire: 0 })
    expect(storage.files.get(english) === body.files.en).toBe(true)
    expect(await read()).toMatchObject(delivery)

    storage.requests.length = 0
    const next = { ...candidate('Nächster Versuch'), commit: 'c'.repeat(40) }
    expect((await submit(next)).status).toBe(409)
    expect(storage.requests).toEqual([])
    expect(await read()).toMatchObject(delivery)
  } finally {
    await storage.close()
  }
})
