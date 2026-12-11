import { createHash } from 'node:crypto'

import de from '@findmydoc-platform/ui-copy/de.json'
import en from '@findmydoc-platform/ui-copy/en.json'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { authorizeUiCopyPreview } from '@/endpoints/uiCopyPreviewContract'

import { mockUsers } from '../helpers/mockUsers'
import { createMockReq } from '../helpers/testHelpers'

const signingKey = generateKeyPair('RS256')
const issuer = 'https://token.actions.githubusercontent.com'

beforeAll(async () => {
  const key = await exportJWK((await signingKey).publicKey)
  vi.stubGlobal('fetch', async (url: string) => {
    if (url !== issuer + '/.well-known/jwks') throw new Error('Unexpected issuer')
    return Response.json({ keys: [{ ...key, kid: 'github' }] })
  })
})

afterAll(() => vi.unstubAllGlobals())

function candidate(label = 'Testversand') {
  const german = structuredClone(de)
  german.auth.passwordRecovery.request.submit = label
  return { commit: 'a'.repeat(40), files: { de: JSON.stringify(german, null, 2) + '\n', en: JSON.stringify(en) } }
}

async function workflowRequest(body = candidate(), claims: Record<string, unknown> = {}, key = signingKey) {
  const digest = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  const token = await new SignJWT({
    iss: issuer,
    aud: 'findmydoc:ui-copy:initialize-preview:' + digest,
    sub: 'repo:findmydoc-platform@182466520/ui-copy@1463808616:environment:website-preview',
    repository: 'findmydoc-platform/ui-copy',
    repository_id: '1463808616',
    repository_owner_id: '182466520',
    ref: 'refs/heads/main',
    event_name: 'workflow_dispatch',
    workflow_ref: 'findmydoc-platform/ui-copy/.github/workflows/initialize-preview.yml@refs/heads/main',
    environment: 'website-preview',
    ...claims,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'github' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign((await key).privateKey)
  return createMockReq(undefined, undefined, {
    headers: new Headers({ Authorization: 'GitHubOIDC ' + token, 'Content-Type': 'application/json' }),
    json: async () => body,
  })
}

describe('Website Preview catalog initialization request', () => {
  it('denies a signed-in administrator without workflow credentials', async () => {
    const req = createMockReq(mockUsers.platform(), undefined, { headers: new Headers() })

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
  })

  it('authorizes the trusted workflow and preserves both reviewed files byte for byte', async () => {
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
    { iss: 'https://other.example' },
    { sub: 'repo:fork/ui-copy:environment:website-preview' },
    { aud: 'other-operation' },
  ])('denies a signed token for a different workflow context %j', async (claims) => {
    const req = await workflowRequest(candidate(), claims)

    await expect(authorizeUiCopyPreview(req)).resolves.toMatchObject({ status: 403 })
  })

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
