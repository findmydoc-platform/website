import { randomUUID } from 'node:crypto'
import { getPayload, type Payload } from 'payload'
import sharp from 'sharp'
import { revalidatePath, revalidateTag } from 'next/cache'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

const uploadLimitBytes = 3_100_000
const mcpBodyLimitBytes = 4 * 1024 * 1024

const toolRequest = (args: Record<string, unknown>, name = 'uploadEditorialImage') => ({
  method: 'tools/call' as const,
  params: { name, arguments: args },
})

const requestBytes = (args: Record<string, unknown>) =>
  Buffer.byteLength(JSON.stringify({ jsonrpc: '2.0', id: 1, ...toolRequest(args) }))

describe('MCP editorial image upload', () => {
  let payload: Payload
  let staffId: number
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const mediaIds: number[] = []
  const postIds: number[] = []
  const suffix = randomUUID()
  const upload = {
    name: `editorial-${suffix}.png`,
    mimeType: 'image/png',
    alt: 'Editorial image',
    base64: createTinyPngFile('editorial-image.png').data.toString('base64'),
  }
  const grantedToken = randomUUID()
  const draftOnlyToken = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: `editorial-image-${suffix}`,
      createdStaffIds: staffIds,
    })
    staffId = staff.id
    for (const [token, grantUpload] of [
      [grantedToken, true],
      [draftOnlyToken, false],
    ] as const) {
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        overrideAccess: true,
        data: {
          user: staffId,
          label: `Editorial image test ${suffix}`,
          enableAPIKey: true,
          apiKey: token,
          postEditorial: grantUpload ? { uploadImage: true } : { read: true, editDraft: true },
        },
      })
      keyIds.push(key.id)
    }
  })

  afterAll(async () => {
    await cleanupTrackedDocs(payload, [
      { collection: 'posts', ids: postIds },
      { collection: 'platformContentMedia', ids: mediaIds },
      { collection: 'payload-mcp-api-keys', ids: keyIds },
    ])
    await cleanupTrackedUsers(payload, { staffIds })
  })

  const countUploads = async () =>
    (
      await payload.count({
        collection: 'platformContentMedia',
        overrideAccess: false,
        where: { createdBy: { equals: staffId } },
      })
    ).totalDocs

  it('advertises upload to the upload-only key and denies it to the draft key', async () => {
    const before = await countUploads()
    const { result } = await sendMcpRequest(payload, grantedToken, { method: 'tools/list' })
    expect(result?.tools?.map(({ name }) => name)).toEqual(['uploadEditorialImage'])
    const denied = await sendMcpRequest(payload, draftOnlyToken, toolRequest(upload))
    expect(denied.result?.isError).toBe(true)
    expect(await countUploads()).toBe(before)
  })

  it.each([
    ['blank alt text', { alt: '  ' }],
    ['invalid base64', { base64: 'not-an-image!' }],
    ['invalid file content', { base64: Buffer.from('not an image').toString('base64') }],
    ['unsupported MIME type', { mimeType: 'text/plain' }],
  ])('rejects %s without creating media', async (_case, change) => {
    const before = await countUploads()
    await expect(sendMcpRequest(payload, grantedToken, toolRequest({ ...upload, ...change }))).resolves.toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    expect(await countUploads()).toBe(before)
  })

  it('rejects a file over the MCP limit even when the complete HTTP body fits', async () => {
    const before = await countUploads()
    const args = { ...upload, base64: Buffer.alloc(uploadLimitBytes + 1).toString('base64') }
    expect(requestBytes(args)).toBeLessThan(mcpBodyLimitBytes)
    await expect(sendMcpRequest(payload, grantedToken, toolRequest(args))).resolves.toMatchObject({
      result: { isError: true, structuredContent: { code: 'invalid_input' } },
    })
    expect(await countUploads()).toBe(before)
  })

  it('uploads a near-limit PNG and attaches it to a Post draft without publishing', async () => {
    const post = await payload.create({
      collection: 'posts',
      data: { title: `Editorial image draft ${suffix}`, _status: 'draft' },
      draft: true,
      locale: 'de',
    })
    postIds.push(post.id)

    const image = await sharp({ create: { width: 1024, height: 1006, channels: 3, background: '#537292' } })
      .png({ compressionLevel: 0 })
      .toBuffer()
    expect(image.length).toBeGreaterThan(uploadLimitBytes - 16_384)
    expect(image.length).toBeLessThanOrEqual(uploadLimitBytes)
    const alt = 'ä'.repeat(2_000)
    const args = { ...upload, alt, base64: image.toString('base64') }
    expect(requestBytes(args)).toBeLessThan(mcpBodyLimitBytes)

    vi.mocked(revalidateTag).mockClear()
    vi.mocked(revalidatePath).mockClear()
    const { result } = await sendMcpRequest(payload, grantedToken, toolRequest(args))
    expect(result?.isError).not.toBe(true)
    const mediaId = result?.structuredContent?.id
    if (typeof mediaId !== 'number') throw new Error('Expected an editorial image ID')
    mediaIds.push(mediaId)
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(
      await payload.findByID({ collection: 'platformContentMedia', id: mediaId, overrideAccess: false, depth: 0 }),
    ).toMatchObject({
      id: mediaId,
      mimeType: 'image/png',
      alt,
      createdBy: staffId,
    })

    const { result: draft } = await sendMcpRequest(
      payload,
      draftOnlyToken,
      toolRequest({ action: 'read', id: post.id, locale: 'de' }, 'readPosts'),
    )
    const expectedRevision = draft?.structuredContent?.revision
    await expect(
      sendMcpRequest(
        payload,
        draftOnlyToken,
        toolRequest(
          { action: 'edit', id: post.id, data: { heroImage: mediaId }, locale: 'de', expectedRevision },
          'managePostDraft',
        ),
      ),
    ).resolves.toMatchObject({ result: { structuredContent: { id: post.id, locale: 'de', status: 'draft' } } })
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
    expect(
      await payload.findByID({ collection: 'posts', id: post.id, draft: true, locale: 'de', depth: 0 }),
    ).toMatchObject({
      _status: 'draft',
      heroImage: mediaId,
    })
    expect(
      (
        await payload.find({
          collection: 'posts',
          where: { id: { equals: post.id } },
          locale: 'de',
          overrideAccess: false,
        })
      ).docs,
    ).toEqual([])
  })
})
