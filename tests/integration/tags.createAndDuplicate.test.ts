import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { getPayload } from 'payload'
import type { Payload } from 'payload'
import config from '@payload-config'

import { ensureBaseline } from '../fixtures/ensureBaseline'
import { cleanupTestEntities } from '../fixtures/cleanupTestEntities'
import { testSlug } from '../fixtures/testSlug'
import { slugify } from '@/utilities/slugify'
import type { Tag } from '@/payload-types'

describe('Tags integration - create and duplicate behavior', () => {
  let payload: Payload
  type PayloadCreateArgs = Parameters<Payload['create']>[0]
  const slugPrefix = slugify(testSlug('tags.createAndDuplicate.test.ts'))

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
  })

  afterEach(async () => {
    await cleanupTestEntities(payload, 'tags', slugPrefix)
  })

  it('stores the public label per locale and keeps the shared tag identity', async () => {
    const name = `${slugPrefix} shared`
    const tag = await payload.create({
      collection: 'tags',
      data: { name, slug: slugify(name), displayName: 'Sample service' },
      locale: 'en',
      depth: 0,
    })
    const translated = await payload.update({
      collection: 'tags',
      id: tag.id,
      locale: 'de',
      data: { displayName: 'Beispielangebot' },
      depth: 0,
    })
    expect(translated).toMatchObject({ name, slug: tag.slug, displayName: 'Beispielangebot' })
    const english = await payload.findByID({
      collection: 'tags',
      id: tag.id,
      locale: 'en',
      fallbackLocale: false,
      depth: 0,
    })
    expect(english).toMatchObject({ name, slug: tag.slug, displayName: 'Sample service' })
  })

  it('creates distinct tag slugs and rejects a duplicate tag', async () => {
    const nameA = `${slugPrefix} alpha`
    const nameB = `${slugPrefix} beta`
    const nameDup = `${slugPrefix} alpha`

    const a = (await payload.create({
      collection: 'tags',
      data: { name: nameA },
      overrideAccess: true,
      depth: 0,
    } as PayloadCreateArgs)) as Tag
    expect(a.slug).toBe(slugify(nameA))

    const b = (await payload.create({
      collection: 'tags',
      data: { name: nameB },
      overrideAccess: true,
      depth: 0,
    } as PayloadCreateArgs)) as Tag
    expect(b.slug).toBe(slugify(nameB))

    await expect(async () => {
      await payload.create({
        collection: 'tags',
        data: { name: nameDup },
        overrideAccess: true,
        depth: 0,
      } as PayloadCreateArgs)
    }).rejects.toThrowError(/slug|unique|duplicate|violates|constraint|tags_slug_idx/i)
  })
})
