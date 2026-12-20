import { randomUUID } from 'node:crypto'
import english from '@findmydoc-platform/ui-copy/en.json'
import german from '@findmydoc-platform/ui-copy/de.json'
import sharp from 'sharp'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import config from '@payload-config'
import { readClinicGallerySnapshot, saveClinicGallery } from '@/features/clinicDashboard/gallery/service'
import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { getClinicDetailServerData } from '@/utilities/clinicDetail/serverData'
import type { ClinicMedia } from '@/payload-types'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { buildRichText } from '../fixtures/richText'
import { sendMcpRequest } from '../fixtures/mcpRequest'
import {
  asClinicScopedPayloadUser,
  cleanupTrackedUsers,
  createClinicTestUser,
  createPlatformTestUser,
} from '../fixtures/testUsers'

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

  async function readGallery(clinicId: number, locale: 'en' | 'de' = 'en') {
    const { result } = await call(readToken, 'readClinicGallery', { action: 'read', clinicId, locale })
    const gallery = result?.structuredContent
    if (typeof gallery?.revision !== 'number') throw new Error('Expected the current gallery revision')
    type PreviewImage = { id: number; revision: string }
    return {
      ...gallery,
      revision: gallery.revision,
      items: gallery.items as PreviewImage[],
      drafts: gallery.drafts as PreviewImage[],
    }
  }

  function mediaRevisions(preview: Awaited<ReturnType<typeof readGallery>>) {
    return [...preview.items, ...preview.drafts].map(({ id: mediaId, revision }) => ({ mediaId, revision }))
  }

  async function uploadInput(clinicId: number, locale: 'en' | 'de' = 'en') {
    const bytes = await sharp({ create: { width: 320, height: 240, channels: 3, background: '#99aabb' } })
      .png()
      .toBuffer()
    return { clinicId, locale, name: randomUUID() + '.png', mimeType: 'image/png', base64: bytes.toString('base64') }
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

    const update = (token: string, action: string, preview: typeof before, items: unknown[]) =>
      call(token, 'updateClinicGallery', {
        action,
        clinicId,
        locale: 'en',
        expectedRevision: preview.revision,
        expectedMediaRevisions: mediaRevisions(preview),
        items,
      })
    const items = [{ mediaId: entranceId }, { mediaId: receptionId }]
    expect(await update(editToken, 'publish', before, items)).toMatchObject(taskError('forbidden'))
    expect(await update(editToken, 'update', before, items)).toMatchObject(taskError('forbidden'))
    expect(await update(workflowToken, 'publish', before, [...items, { mediaId: draftId }])).toMatchObject(
      taskError('invalid_input'),
    )
    expect(await update(workflowToken, 'publish', before, [...items, { mediaId: foreignId }])).toMatchObject(
      taskError('invalid_input'),
    )
    expect(await readGallery(clinicId)).toEqual(before)

    expect(await update(workflowToken, 'publish', before, items)).toMatchObject({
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
    expect(await update(editToken, 'update', before, items)).toMatchObject(taskError('conflict'))
    expect(await update(editToken, 'update', selected, [...items].reverse())).toMatchObject({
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
    const image = (await readImage(clinicId, entranceId)).result
    expect(image?.structuredContent).toEqual({ clinicId, mediaId: entranceId, mimeType: 'image/png' })
    expect(image?.content).toEqual([{ type: 'image', data: expect.any(String), mimeType: 'image/png' }])
    const file = image?.content?.[0]
    if (typeof file?.data !== 'string') throw new Error('Expected selected image bytes')
    expect(await sharp(Buffer.from(file.data, 'base64')).metadata()).toMatchObject({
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
        locale: 'en',
        expectedRevision: before.revision,
        expectedMediaRevisions: mediaRevisions(before),
        items: [{ mediaId }],
      }),
    ).toMatchObject({ result: { structuredContent: { items: [{ id: mediaId, status: 'published' }] } } })
    const current = await readGallery(clinicId)
    const deleteFile = (token: string, target: number, preview: typeof current, expectedMediaRevision?: string) =>
      call(token, 'deleteClinicImage', {
        clinicId,
        mediaId: target,
        locale: 'en',
        expectedRevision: preview.revision,
        expectedMediaRevision:
          expectedMediaRevision ?? mediaRevisions(preview).find(({ mediaId }) => mediaId === target)?.revision,
      })
    expect(await deleteFile(workflowToken, mediaId, current)).toMatchObject(taskError('conflict'))
    const foreign = await readGallery(otherClinicId)
    expect(await deleteFile(workflowToken, foreignId, current, foreign.drafts[0]?.revision)).toMatchObject(
      taskError('invalid_input'),
    )
    expect(
      await call(editToken, 'updateClinicGallery', {
        action: 'update',
        clinicId,
        locale: 'en',
        expectedRevision: current.revision,
        expectedMediaRevisions: mediaRevisions(current),
        items: [],
      }),
    ).toMatchObject({ result: { structuredContent: { items: [] } } })
    const detached = await readGallery(clinicId)
    expect(detached).toMatchObject({ drafts: [{ id: mediaId, alt: 'Waiting room', status: 'draft' }] })
    expect(await deleteFile(workflowToken, mediaId, current)).toMatchObject(taskError('conflict'))
    expect((await deleteFile(editToken, mediaId, detached)).result?.structuredContent).toBeUndefined()
    expect(await readGallery(clinicId)).toEqual(detached)
    await payload.update({
      collection: 'clinicMedia',
      id: mediaId,
      locale: 'en',
      data: { localizedAlt: 'New waiting room' },
    })
    expect(await deleteFile(workflowToken, mediaId, detached)).toMatchObject(taskError('conflict'))
    const refreshed = await readGallery(clinicId)
    expect(refreshed).toMatchObject({ drafts: [{ id: mediaId, alt: 'New waiting room' }] })
    expect(await deleteFile(workflowToken, mediaId, refreshed)).toMatchObject({
      result: { structuredContent: { clinicId, mediaId, deleted: true } },
    })
    mediaIds.splice(mediaIds.indexOf(mediaId), 1)
    expect(await readGallery(clinicId)).toMatchObject({ items: [], drafts: [] })
    expect(await readGallery(otherClinicId)).toMatchObject({ drafts: [{ id: foreignId }] })
  }, 60_000)

  it('requires an English default before publishing a German gallery draft', async () => {
    const clinicId = await createClinic()
    const mediaId = await uploadDraft(await uploadInput(clinicId, 'de'), { alt: 'Haupteingang' })
    const german = await readGallery(clinicId, 'de')
    expect(
      await call(workflowToken, 'updateClinicGallery', {
        action: 'publish',
        clinicId,
        locale: 'de',
        expectedRevision: german.revision,
        expectedMediaRevisions: mediaRevisions(german),
        items: [{ mediaId }],
      }),
    ).toMatchObject(taskError('invalid_input'))
    expect(await readGallery(clinicId, 'de')).toEqual(german)

    const english = await readGallery(clinicId, 'en')
    expect(
      await call(workflowToken, 'updateClinicGallery', {
        action: 'publish',
        clinicId,
        locale: 'en',
        expectedRevision: english.revision,
        expectedMediaRevisions: mediaRevisions(english),
        items: [{ mediaId, alt: 'Main entrance' }],
      }),
    ).toMatchObject({ result: { structuredContent: { items: [{ id: mediaId, alt: 'Main entrance' }] } } })
    expect(await readGallery(clinicId, 'de')).toMatchObject({ items: [{ id: mediaId, alt: 'Haupteingang' }] })
    expect(await readGallery(clinicId, 'en')).toMatchObject({ items: [{ id: mediaId, alt: 'Main entrance' }] })
  }, 60_000)

  it('prepares publication with effective localized text and rejects an independently edited draft', async () => {
    const clinicId = await createClinic()
    const mediaId = await uploadDraft(await uploadInput(clinicId), { alt: 'Entrance', captionText: 'Main door' })
    const before = await readGallery(clinicId, 'de')
    expect(before).toMatchObject({ locale: 'de', drafts: [{ id: mediaId, alt: '', captionText: '' }] })
    await payload.update({
      collection: 'clinicMedia',
      id: mediaId,
      locale: 'de',
      data: { localizedAlt: 'Seiteneingang' },
    })
    const publish = (preview: typeof before) =>
      call(workflowToken, 'updateClinicGallery', {
        action: 'publish',
        clinicId,
        locale: 'de',
        expectedRevision: preview.revision,
        expectedMediaRevisions: mediaRevisions(preview),
        items: [{ mediaId, alt: 'Haupteingang', captionText: 'Erste Tür' }],
      })
    expect(await publish(before)).toMatchObject(taskError('conflict'))
    const current = await readGallery(clinicId, 'de')
    expect(await publish(current)).toMatchObject({
      result: {
        structuredContent: {
          locale: 'de',
          items: [{ id: mediaId, alt: 'Haupteingang', captionText: 'Erste Tür' }],
        },
      },
    })
    expect(await readGallery(clinicId)).toMatchObject({
      items: [{ id: mediaId, alt: 'Entrance', captionText: 'Main door' }],
    })
    const stored = await payload.findByID({ collection: 'clinicMedia', id: mediaId, locale: 'de', depth: 0 })
    expect(stored).toMatchObject({ alt: 'Entrance', localizedAlt: 'Haupteingang' })
  }, 60_000)

  it('reorders published default-only images in German and preserves the original texts', async () => {
    const clinicId = await createClinic()
    const bytes = Buffer.from((await uploadInput(clinicId)).base64, 'base64')
    const published: { id: number; alt: string; captionText: string }[] = []
    for (const [alt, captionText] of [
      ['Clinic desk', 'Check-in'],
      ['Clinic door', 'Street entrance'],
    ] as const) {
      const image = (await payload.create({
        collection: 'clinicMedia',
        data: { clinic: clinicId, status: 'published', alt, caption: buildRichText(captionText) },
        file: { name: randomUUID() + '.png', data: bytes, size: bytes.length, mimetype: 'image/png' },
      } as Parameters<Payload['create']>[0])) as ClinicMedia
      mediaIds.push(image.id)
      published.push({ id: image.id, alt, captionText })
    }
    await payload.update({
      collection: 'clinics',
      id: clinicId,
      data: { profileGallery: published.map(({ id }) => id) },
    })
    const before = await readGallery(clinicId, 'de')
    const reversed = [...published].reverse()
    const args = {
      action: 'update',
      clinicId,
      locale: 'de',
      expectedRevision: before.revision,
      expectedMediaRevisions: mediaRevisions(before),
    }
    expect(
      await call(editToken, 'updateClinicGallery', {
        ...args,
        items: reversed.map(({ id }, index) => (index === 0 ? { mediaId: id, alt: '' } : { mediaId: id })),
      }),
    ).toMatchObject(taskError('invalid_input'))
    expect(
      await call(editToken, 'updateClinicGallery', {
        ...args,
        items: reversed.map(({ id }) => ({ mediaId: id })),
      }),
    ).toMatchObject({
      result: {
        structuredContent: {
          locale: 'de',
          items: reversed.map(({ id }) => ({ id, alt: '', captionText: '', status: 'published' })),
        },
      },
    })
    expect(await readGallery(clinicId)).toMatchObject({ items: reversed })
  }, 60_000)

  it('keeps Dashboard text visible in English until an intentional localized override exists', async () => {
    await ensureBaseline(payload)
    const {
      docs: [city],
    } = await payload.find({
      collection: 'cities',
      where: { 'country.isoCode': { equals: 'TR' } },
      limit: 1,
      depth: 0,
    })
    if (!city) throw new Error('Expected a baseline city in Türkiye')
    const slug = 'mcp-localized-gallery-' + randomUUID()
    const clinic = await payload.create({
      collection: 'clinics',
      data: {
        name: 'Localized Gallery Clinic',
        slug,
        status: 'approved',
        supportedLanguages: ['english', 'german'],
        address: { country: city.country, city: city.id, street: 'Main St', houseNumber: '1', zipCode: '12345' },
        internalPrimaryContact: {
          firstName: 'Test',
          lastName: 'Contact',
          email: 'mcp-gallery@example.test',
          role: 'Clinic Management',
        },
      },
    })
    clinicIds.push(clinic.id)
    const staff = await createClinicTestUser(payload, { createdStaffIds: staffIds, emailPrefix: slug })
    const dashboard = await createLocalReq(
      { user: await asClinicScopedPayloadUser(payload, staff, clinic.id) },
      payload,
    )
    const mediaId = await uploadDraft(await uploadInput(clinic.id), {
      alt: 'Uploaded alt',
      captionText: 'Uploaded caption',
    })
    const currentEnglish = () =>
      payload.findByID({ collection: 'clinicMedia', id: mediaId, locale: 'en', fallbackLocale: false })
    const afterUpload = await currentEnglish()
    expect([afterUpload.localizedAlt ?? null, afterUpload.localizedCaption ?? null]).toEqual([null, null])

    async function changeFromMcp(action: 'publish' | 'update', alt: string, captionText: string) {
      const preview = await readGallery(clinic.id)
      return call(workflowToken, 'updateClinicGallery', {
        action,
        clinicId: clinic.id,
        locale: 'en',
        expectedRevision: preview.revision,
        expectedMediaRevisions: mediaRevisions(preview),
        items: [{ mediaId, alt, captionText }],
      })
    }
    async function changeFromDashboard(alt: string, captionText?: string) {
      const { snapshot } = await readClinicGallerySnapshot(dashboard, clinic.id)
      await saveClinicGallery(dashboard, clinic.id, {
        expectedRevision: snapshot.revision,
        items: [{ mediaId: String(mediaId), alt, captionText }],
      })
    }
    async function publicImage(locale: 'de' | 'en' = 'en') {
      const messages = locale === 'en' ? english : german
      const translate = createClinicProfileTranslator(locale, messages.website.clinicProfile)
      const profile = await getClinicDetailServerData(payload, slug, { draft: false, locale }, translate)
      const image = profile?.galleryImages.find(({ id }) => id === String(mediaId))
      if (!image) throw new Error('Expected the published gallery image on the clinic profile')
      return image
    }

    expect(await changeFromMcp('publish', 'Published alt', 'Published caption')).toMatchObject({
      result: {
        structuredContent: { items: [{ id: mediaId, alt: 'Published alt', captionText: 'Published caption' }] },
      },
    })
    const initiallyPublished = await currentEnglish()
    expect([initiallyPublished.localizedAlt ?? null, initiallyPublished.localizedCaption ?? null]).toEqual([null, null])
    await changeFromDashboard('Dashboard alt', 'Dashboard caption')
    expect(await publicImage()).toMatchObject({ alt: 'Dashboard alt', caption: 'Dashboard caption' })
    await changeFromDashboard('New Dashboard alt')
    expect(await publicImage()).toMatchObject({ alt: 'New Dashboard alt' })
    expect(await publicImage()).not.toHaveProperty('caption')
    await changeFromDashboard('Default text', 'Default caption')

    await payload.update({
      collection: 'clinicMedia',
      id: mediaId,
      locale: 'en',
      data: {
        localizedAlt: 'Localized heading',
        localizedCaption: buildRichText('Localized caption'),
      },
    })
    await payload.update({
      collection: 'clinicMedia',
      id: mediaId,
      locale: 'de',
      data: {
        localizedAlt: 'Empfang',
        localizedCaption: buildRichText('Erste Tür'),
      },
    })
    expect(await changeFromMcp('update', 'New localized alt', '')).toMatchObject({
      result: { structuredContent: { items: [{ id: mediaId, alt: 'New localized alt', captionText: '' }] } },
    })
    expect(await currentEnglish()).toMatchObject({ alt: 'Default text', localizedAlt: 'New localized alt' })
    expect(await publicImage()).toMatchObject({ alt: 'New localized alt' })
    expect(await publicImage()).not.toHaveProperty('caption')
    expect(await publicImage('de')).toMatchObject({ alt: 'Empfang', caption: 'Erste Tür' })
  }, 60_000)

  it('rolls back earlier native media writes when a later clinic gallery write fails', async () => {
    const clinicId = await createClinic()
    const mediaId = await uploadDraft(await uploadInput(clinicId), { alt: 'Draft image' })
    const before = await readGallery(clinicId)
    const options = {
      action: 'publish',
      clinicId,
      locale: 'en',
      expectedRevision: before.revision,
      expectedMediaRevisions: mediaRevisions(before),
      items: [{ mediaId, alt: 'Published image' }],
    }
    const update = payload.update.bind(payload)
    let changedMediaInTransaction = false
    const fault = vi.spyOn(payload, 'update').mockImplementation((async (
      input: Parameters<typeof payload.update>[0],
    ) => {
      if (input.collection === 'clinics' && 'profileGallery' in input.data) {
        expect(changedMediaInTransaction).toBe(true)
        throw new Error('Injected later clinic gallery write failure')
      }
      const result = await update(input)
      if (input.collection === 'clinicMedia' && 'status' in input.data && input.data.status === 'published')
        changedMediaInTransaction = true
      return result
    }) as typeof payload.update)
    try {
      expect(await call(workflowToken, 'updateClinicGallery', options)).toMatchObject(taskError('write_indeterminate'))
      expect(changedMediaInTransaction).toBe(true)
    } finally {
      fault.mockRestore()
    }
    expect(await readGallery(clinicId)).toEqual(before)
    expect(await call(workflowToken, 'updateClinicGallery', options)).toMatchObject({
      result: {
        structuredContent: {
          items: [{ id: mediaId, alt: 'Published image', status: 'published' }],
        },
      },
    })
  }, 60_000)
})
