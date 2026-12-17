import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import { cleanupTrackedUsers, createPlatformTestUser } from '../fixtures/testUsers'

describe('MCP clinic gallery', () => {
  let payload: Payload
  const staffIds: Array<number | string> = []
  const keyIds: number[] = []
  const clinicIds: number[] = []
  const mediaIds: number[] = []
  const readToken = randomUUID()
  const editToken = randomUUID()
  const workflowToken = randomUUID()
  const publishOnlyToken = randomUUID()
  const noGrantsToken = randomUUID()

  beforeAll(async () => {
    payload = await getPayload({ config })
    const staff = await createPlatformTestUser(payload, {
      emailPrefix: 'mcp-gallery',
      createdStaffIds: staffIds,
    })
    for (const [token, grants] of [
      [readToken, { read: true }],
      [editToken, { read: true, update: true }],
      [workflowToken, { read: true, upload: true, update: true, publish: true, delete: true }],
      [publishOnlyToken, { publish: true }],
      [noGrantsToken, {}],
    ] as const) {
      const key = await payload.create({
        collection: 'payload-mcp-api-keys',
        overrideAccess: true,
        data: { user: staff.id, enableAPIKey: true, apiKey: token, clinicGallery: grants },
      })
      keyIds.push(key.id)
    }
  }, 60_000)

  afterAll(async () => {
    if (!payload) return
    for (const id of clinicIds) {
      await payload.update({ collection: 'clinics', id, data: { profileGallery: [] }, overrideAccess: true })
    }
    for (const id of mediaIds)
      await payload.delete({ collection: 'clinicMedia', id, overrideAccess: true, trash: true })
    for (const id of clinicIds) await payload.delete({ collection: 'clinics', id, overrideAccess: true })
    for (const id of keyIds) await payload.delete({ collection: 'payload-mcp-api-keys', id, overrideAccess: true })
    await cleanupTrackedUsers(payload, { staffIds })
  })

  async function galleryTools(token: string) {
    const { error, result } = await sendMcpRequest(payload, token, { method: 'tools/list' })
    expect(error).toBeUndefined()
    return result?.tools ?? []
  }

  it('advertises only the gallery tools and write actions granted to the current key', async () => {
    expect(await galleryTools(readToken)).toMatchObject([
      { name: 'readClinicGallery', inputSchema: { properties: { action: { enum: ['read', 'readImage'] } } } },
    ])
    const edit = await galleryTools(editToken)
    expect(edit.map(({ name }) => name).sort()).toEqual(['readClinicGallery', 'updateClinicGallery'])
    expect(edit.find(({ name }) => name === 'updateClinicGallery')?.inputSchema).toMatchObject({
      required: ['action'],
      properties: { action: { enum: ['update'] } },
    })

    const all = await galleryTools(workflowToken)
    expect(all.map(({ name }) => name).sort()).toEqual([
      'deleteClinicImage',
      'readClinicGallery',
      'updateClinicGallery',
      'uploadClinicGalleryImage',
    ])
    expect(all.find(({ name }) => name === 'updateClinicGallery')?.inputSchema).toMatchObject({
      properties: { action: { enum: ['update', 'publish'] } },
    })
    expect(await galleryTools(noGrantsToken)).toEqual([])
    expect(await galleryTools(publishOnlyToken)).toEqual([])
  })

  function call(token: string, name: string, args: Record<string, unknown>) {
    return sendMcpRequest(payload, token, { method: 'tools/call', params: { name, arguments: args } })
  }

  async function createClinic() {
    const slug = 'mcp-gallery-' + randomUUID()
    const { id } = await payload.create({ collection: 'clinics', overrideAccess: true, data: { name: slug, slug } })
    clinicIds.push(id)
    return id
  }

  async function readGallery(clinicId: number) {
    const { result } = await call(readToken, 'readClinicGallery', { action: 'read', clinicId })
    const gallery = result?.structuredContent
    if (typeof gallery?.revision !== 'number') throw new Error('Expected the current gallery revision')
    return { ...gallery, revision: gallery.revision }
  }

  async function uploadInput(clinicId: number) {
    const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#99aabb' } })
      .png()
      .toBuffer()
    return { clinicId, name: randomUUID() + '.png', mimeType: 'image/png', base64: bytes.toString('base64') }
  }

  async function uploadDraft(input: Awaited<ReturnType<typeof uploadInput>>, metadata = {}) {
    const { result } = await call(workflowToken, 'uploadClinicGalleryImage', { ...input, ...metadata })
    const id = result?.structuredContent?.id
    if (typeof id === 'number') mediaIds.push(id)
    expect(result).toMatchObject({
      structuredContent: { id: expect.any(Number), clinicId: input.clinicId, status: 'draft', ...metadata },
    })
    if (typeof id !== 'number') throw new Error('Expected the uploaded draft ID')
    return id
  }

  const taskError = (code: string) => ({ result: { isError: true, structuredContent: { code } } })

  it('scopes draft metadata, publication and binary reads, and preserves text when reordering', async () => {
    const clinicId = await createClinic()
    const otherClinicId = await createClinic()
    const input = await uploadInput(clinicId)
    const entrance = { alt: 'Entrance', captionText: 'Main door' }
    const reception = { alt: 'Reception', captionText: 'Check-in desk' }
    const entranceId = await uploadDraft(input, entrance)
    const receptionId = await uploadDraft({ ...input, name: 'reception-' + input.name }, reception)
    const draftId = await uploadDraft({ ...input, name: 'unlabeled-' + input.name })
    const foreignId = await uploadDraft({ ...input, clinicId: otherClinicId }, { alt: 'Other clinic' })
    const before = await readGallery(clinicId)
    expect(before).toMatchObject({
      clinicId,
      items: [],
      drafts: [
        { id: draftId, alt: '', status: 'draft' },
        { id: receptionId, ...reception, status: 'draft' },
        { id: entranceId, ...entrance, status: 'draft' },
      ],
      nextDraftPage: null,
    })

    const readImage = (target: number, mediaId: number, token = readToken) =>
      call(token, 'readClinicGallery', { action: 'readImage', clinicId: target, mediaId })
    expect(await readImage(clinicId, entranceId)).toMatchObject(taskError('invalid_input'))

    const update = (token: string, action: string, expectedRevision: number, items: unknown[]) =>
      call(token, 'updateClinicGallery', { action, clinicId, expectedRevision, items })
    const items = [{ mediaId: entranceId }, { mediaId: receptionId }]
    expect(await update(editToken, 'publish', before.revision, items)).toMatchObject(taskError('forbidden'))
    expect(await update(editToken, 'update', before.revision, items)).toMatchObject(taskError('forbidden'))
    expect(await update(workflowToken, 'publish', before.revision, [...items, { mediaId: draftId }])).toMatchObject(
      taskError('invalid_input'),
    )
    expect(await update(workflowToken, 'publish', before.revision, [...items, { mediaId: foreignId }])).toMatchObject(
      taskError('invalid_input'),
    )
    expect(await readGallery(clinicId)).toEqual(before)

    expect(await update(workflowToken, 'publish', before.revision, items)).toMatchObject({
      result: {
        structuredContent: {
          items: [
            { id: entranceId, ...entrance, status: 'published' },
            { id: receptionId, ...reception, status: 'published' },
          ],
        },
      },
    })
    const selected = await readGallery(clinicId)
    expect(await update(editToken, 'update', before.revision, items)).toMatchObject(taskError('conflict'))
    expect(await update(editToken, 'update', selected.revision, [...items].reverse())).toMatchObject({
      result: {
        structuredContent: {
          items: [
            { id: receptionId, ...reception, status: 'published' },
            { id: entranceId, ...entrance, status: 'published' },
          ],
        },
      },
    })
    const clinic = await payload.findByID({ collection: 'clinics', id: clinicId, depth: 0, overrideAccess: true })
    expect(clinic.thumbnail).toBe(receptionId)
    const image = (await readImage(clinicId, entranceId)).result?.structuredContent
    expect(image).toMatchObject({ clinicId, mediaId: entranceId, mimeType: 'image/png', data: expect.any(String) })
    if (typeof image?.data !== 'string') throw new Error('Expected selected image bytes')
    expect(await sharp(Buffer.from(image.data, 'base64')).metadata()).toMatchObject({
      format: 'png',
      width: 320,
      height: 240,
    })
    expect(await readImage(otherClinicId, entranceId)).toMatchObject(taskError('invalid_input'))
    expect(await readImage(clinicId, draftId)).toMatchObject(taskError('invalid_input'))
    expect((await readImage(clinicId, entranceId, noGrantsToken)).result?.structuredContent).toBeUndefined()
  }, 60_000)

  it('keeps files after removing a selection and deletes only an unreferenced file of the selected clinic', async () => {
    const clinicId = await createClinic()
    const otherClinicId = await createClinic()
    const input = await uploadInput(clinicId)
    expect(await call(workflowToken, 'uploadClinicGalleryImage', { ...input, base64: 'invalid' })).toMatchObject(
      taskError('invalid_input'),
    )
    expect(
      await call(workflowToken, 'uploadClinicGalleryImage', {
        ...input,
        base64: Buffer.from('not an image').toString('base64'),
      }),
    ).toMatchObject(taskError('invalid_input'))
    const mediaId = await uploadDraft(input, { alt: 'Waiting room' })
    const foreignId = await uploadDraft({ ...input, clinicId: otherClinicId }, { alt: 'Other waiting room' })
    const before = await readGallery(clinicId)
    expect(
      await call(workflowToken, 'updateClinicGallery', {
        action: 'publish',
        clinicId,
        expectedRevision: before.revision,
        items: [{ mediaId }],
      }),
    ).toMatchObject({ result: { structuredContent: { items: [{ id: mediaId, status: 'published' }] } } })
    const current = await readGallery(clinicId)
    const deleteFile = (token: string, target: number, revision: number) =>
      call(token, 'deleteClinicImage', { clinicId, mediaId: target, expectedRevision: revision })
    expect(await deleteFile(workflowToken, mediaId, current.revision)).toMatchObject(taskError('conflict'))
    expect(await deleteFile(workflowToken, foreignId, current.revision)).toMatchObject(taskError('invalid_input'))
    expect(
      await call(editToken, 'updateClinicGallery', {
        action: 'update',
        clinicId,
        expectedRevision: current.revision,
        items: [],
      }),
    ).toMatchObject({ result: { structuredContent: { items: [] } } })
    const detached = await readGallery(clinicId)
    expect(detached).toMatchObject({ drafts: [{ id: mediaId, alt: 'Waiting room', status: 'draft' }] })
    expect(await deleteFile(workflowToken, mediaId, current.revision)).toMatchObject(taskError('conflict'))
    expect((await deleteFile(editToken, mediaId, detached.revision)).result?.structuredContent).toBeUndefined()
    expect(await readGallery(clinicId)).toEqual(detached)
    expect(await deleteFile(workflowToken, mediaId, detached.revision)).toMatchObject({
      result: { structuredContent: { clinicId, mediaId, deleted: true } },
    })
    mediaIds.splice(mediaIds.indexOf(mediaId), 1)
    expect(await readGallery(clinicId)).toMatchObject({ items: [], drafts: [] })
    expect(await readGallery(otherClinicId)).toMatchObject({ drafts: [{ id: foreignId }] })
  }, 60_000)
})
