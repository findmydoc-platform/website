import de from '@findmydoc-platform/ui-copy/de.json'
import en from '@findmydoc-platform/ui-copy/en.json'
import { generateKeyPair } from 'jose'
import { revalidateTag } from 'next/cache'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { initializeUiCopyPreview } from '@/endpoints/uiCopyPreview'
import { authorizeUiCopyPreview } from '@/endpoints/uiCopyPreviewContract'

import { candidate, stubPreviewWorkflow, stubWorkflowIssuer, workflowHeaders } from '../../fixtures/uiCopyPreview'
import { previewStorage } from '../../fixtures/uiCopyStorage'
import { mockUsers } from '../helpers/mockUsers'
import { createMockReq } from '../helpers/testHelpers'

beforeAll(stubWorkflowIssuer)
beforeEach(stubPreviewWorkflow)
afterEach(() => vi.unstubAllEnvs())
afterAll(() => vi.unstubAllGlobals())

async function workflowRequest(
  body = candidate(),
  claims: Record<string, unknown> = {},
  key?: ReturnType<typeof generateKeyPair>,
) {
  return createMockReq(undefined, undefined, {
    headers: await workflowHeaders(body, claims, key),
    json: async () => body,
  })
}

async function initializationRequest(body = candidate()) {
  const req = await workflowRequest(body)
  type CopyRecord = { key: string; data: unknown }
  const records = new Map<string, CopyRecord & { id: string }>()
  const updateGlobal = vi.fn()
  Object.assign(req.payload, {
    findGlobal: async () => ({}),
    updateGlobal,
    find: async ({ where }: { where: { key: { equals: string } } }) => {
      const row = records.get(where.key.equals)
      return { docs: row ? [row] : [] }
    },
    create: async ({ data }: { data: CopyRecord }) => {
      if (records.has(data.key)) throw new Error('Duplicate test record')
      const row = { ...data, id: data.key }
      records.set(data.key, row)
      return row
    },
    delete: async ({ id }: { id: string }) => records.delete(id),
  })
  return { req, updateGlobal }
}

describe('Website Preview catalog initialization request', () => {
  it('refuses to upload into a public bucket', async ({ onTestFinished }) => {
    const storage = await previewStorage({ publicBucket: true })
    onTestFinished(storage.close)
    const { req, updateGlobal } = await initializationRequest()

    expect((await initializeUiCopyPreview(req)).status).toBe(503)
    expect(storage.requests).toEqual(['/storage/v1/bucket/private-copy'])
    expect(storage.files.size).toBe(0)
    expect(updateGlobal).not.toHaveBeenCalled()
  })

  it('denies activation on an unrelated storage conflict even when the file matches', async ({ onTestFinished }) => {
    const storage = await previewStorage({ duplicateCode: 'ResourceLocked' })
    onTestFinished(storage.close)
    const body = candidate()
    const { req, updateGlobal } = await initializationRequest(body)
    storage.files.set(`/private-copy/catalogs/${body.commit}/de.json`, body.files.de)

    expect((await initializeUiCopyPreview(req)).status).toBe(503)
    expect(updateGlobal).not.toHaveBeenCalled()
  })

  it('leaves the Global empty when the last upload succeeds but verification fails', async ({ onTestFinished }) => {
    const storage = await previewStorage()
    onTestFinished(storage.close)
    const body = candidate()
    const { req, updateGlobal } = await initializationRequest(body)
    const english = `/private-copy/catalogs/${body.commit}/en.json`
    storage.failedReads.add(english)

    expect((await initializeUiCopyPreview(req)).status).toBe(503)
    expect(storage.files.has(english)).toBe(true)
    expect(updateGlobal).not.toHaveBeenCalled()
  })

  it('resumes a partial upload only when the stored file matches byte for byte', async ({ onTestFinished }) => {
    const storage = await previewStorage()
    onTestFinished(storage.close)
    const body = candidate()
    const german = `/private-copy/catalogs/${body.commit}/de.json`
    const english = `/private-copy/catalogs/${body.commit}/en.json`
    const { req, updateGlobal } = await initializationRequest(body)

    storage.blocked.add(english)
    expect((await initializeUiCopyPreview(req)).status).toBe(503)
    storage.blocked.clear()
    const changed = candidate()
    changed.files.de += '\n'
    const conflict = await initializationRequest(changed)
    expect((await initializeUiCopyPreview(conflict.req)).status).toBe(409)
    expect(conflict.updateGlobal).not.toHaveBeenCalled()
    expect(storage.files.get(german) === body.files.de).toBe(true)
    expect(updateGlobal).not.toHaveBeenCalled()

    expect((await initializeUiCopyPreview(req)).status).toBe(200)
    expect(storage.files.get(english) === body.files.en).toBe(true)
    expect(updateGlobal).toHaveBeenCalledOnce()
  })

  it('reports the committed revision when cache revalidation fails', async () => {
    const body = candidate()
    const { req, updateGlobal } = await initializationRequest(body)
    const delivery = { activeCommit: body.commit, rollbackCommits: [] }
    updateGlobal.mockResolvedValue(delivery)
    const storage = await previewStorage()
    vi.mocked(revalidateTag).mockImplementationOnce(() => {
      throw new Error('Temporary cache failure')
    })
    try {
      const response = await initializeUiCopyPreview(req)
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ ...delivery, error: 'revalidation_failed' })
    } finally {
      await storage.close()
    }
  })

  it('denies a signed-in administrator without workflow credentials', async () => {
    const req = createMockReq(mockUsers.platform(), undefined, { headers: new Headers() })

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
  })

  it('accepts a pinned main dispatch and preserves both approved files byte for byte', async () => {
    const body = candidate()
    const english = structuredClone(en)
    english.blog.archive.count = '{count, plural, one {single} other {# entries}}'
    body.files.en = JSON.stringify(english)

    await expect(authorizeUiCopyPreview(await workflowRequest(body))).resolves.toEqual(body)
  })

  it.each([
    { workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/validate.yml@refs/heads/main' },
    { repository_id: '1234' },
    { repository_owner_id: '1234' },
    { repository: 'fork/ui-copy' },
    { event_name: 'pull_request' },
    { ref: 'refs/heads/feature' },
    { environment: 'production' },
    { sha: 'e'.repeat(40) },
    { workflow_sha: 'e'.repeat(40) },
    { actor_id: '67890' },
    { run_attempt: '2' },
    { sha: undefined },
    { workflow_sha: undefined },
    { actor_id: undefined },
    { run_attempt: undefined },
    { iss: 'https://other.example' },
    { sub: 'repo:findmydoc-platform@182466520/ui-copy@1463808616:environment:website-preview' },
    { sub: 'repo:findmydoc-platform/ui-copy:ref:refs/heads/main' },
    { aud: 'other-operation' },
  ])('denies a signed token for a different workflow context %j', async (claims) => {
    const req = await workflowRequest(candidate(), claims)

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
  })

  it.each(['UI_COPY_PREVIEW_WORKFLOW_SHA', 'UI_COPY_PREVIEW_OPERATOR_ID'])(
    'denies a signed dispatch when %s is missing',
    async (setting) => {
      vi.stubEnv(setting, undefined)

      await expect(authorizeUiCopyPreview(await workflowRequest())).resolves.toMatchObject({ status: 403 })
    },
  )

  it.each([undefined, '', 'abc1234', 'D'.repeat(40), 'z'.repeat(40)])(
    'denies an invalid workflow pin even with matching claims (case %#)',
    async (sha) => {
      vi.stubEnv('UI_COPY_PREVIEW_WORKFLOW_SHA', sha)
      const req = await workflowRequest(candidate(), { sha, workflow_sha: sha })

      await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
    },
  )

  it.each([undefined, '', '0', '-1', '0123', '123,456', 'operator'])(
    'denies an invalid operator ID even with a matching claim (case %#)',
    async (actor_id) => {
      vi.stubEnv('UI_COPY_PREVIEW_OPERATOR_ID', actor_id)
      const req = await workflowRequest(candidate(), { actor_id })

      await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
    },
  )

  it('rejects matching claims signed by an unrelated key', async () => {
    const req = await workflowRequest(candidate(), {}, generateKeyPair('RS256'))

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
  })

  it('rejects substitution of reviewed bytes after token issuance', async () => {
    const body = candidate()
    const req = await workflowRequest(body)
    body.files.en += '\n'

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
  })

  it('rejects a request without both original file strings', async () => {
    const req = await workflowRequest()
    req.json = async () => ({ commit: 'a'.repeat(40), files: { de: '{}' } })

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 400 })
  })

  it.each([
    '',
    '  ',
    de.auth.passwordRecovery.request.submit,
    '  ' + de.auth.passwordRecovery.request.submit + '\u200B',
  ])('rejects a missing or visibly unchanged German reset label (case %#)', async (label) => {
    const req = await workflowRequest(candidate(label))

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 422 })
  })

  it.each([
    { locale: 'de', blog: undefined },
    { locale: 'de', blog: 'missing namespace' },
    { locale: 'en', blog: { ...en.blog, unsupported: 'extra key' } },
    { locale: 'en', blog: { ...en.blog, archive: { ...en.blog.archive, count: null } } },
  ] as const)('rejects a $locale catalog with the wrong message structure (case %#)', async ({ locale, blog }) => {
    const body = candidate()
    body.files[locale] = JSON.stringify({ ...JSON.parse(body.files[locale]), blog })

    await expect(authorizeUiCopyPreview(await workflowRequest(body))).resolves.toMatchObject({ status: 422 })
  })

  it.each(['de', 'en'] as const)('rejects changes to shared %s consent controls in the reset pilot', async (locale) => {
    const body = candidate()
    const messages = JSON.parse(body.files[locale]) as typeof de | typeof en
    messages.cookieConsent.settings.title = 'Test-only consent title'
    body.files[locale] = JSON.stringify(messages)

    await expect(authorizeUiCopyPreview(await workflowRequest(body))).resolves.toMatchObject({ status: 422 })
  })

  it('rejects invalid English JSON even when the German catalog is compatible', async () => {
    const body = candidate()
    body.files.en = '{'

    await expect(authorizeUiCopyPreview(await workflowRequest(body))).resolves.toMatchObject({ status: 422 })
  })

  it.each([
    '{count, plural, one {single}}',
    '{total, plural, other {# entries}}',
    '{count, number}',
    '{count, plural, other {{extra} entries}}',
    '{count, plural, other {<link># entries</link>}}',
  ])('rejects invalid or incompatible English ICU arguments (case %#)', async (message) => {
    const english = structuredClone(en)
    english.blog.archive.count = message
    const body = candidate()
    body.files.en = JSON.stringify(english)

    await expect(authorizeUiCopyPreview(await workflowRequest(body))).resolves.toMatchObject({ status: 422 })
  })

  it('rejects a German label requiring a new formatter argument', async () => {
    const req = await workflowRequest(candidate('Test {recipient}'))

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 422 })
  })
})
