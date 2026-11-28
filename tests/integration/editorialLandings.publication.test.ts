import config from '@payload-config'
import { getPayload } from 'payload'
import { expect, it } from 'vitest'

import { findPublishedEditorialLanding } from '@/utilities/landing/editorialLandingAvailability'
import { ensureBaseline } from '../fixtures/ensureBaseline'

it('publishes and withdraws each fixed editorial page and language independently', async () => {
  const payload = await getPayload({ config })
  await ensureBaseline(payload)
  const context = { disableRevalidate: true }
  const title = 'Sample editorial draft 5728'
  const read = (page: 'about' | 'clinicPartners', locale: 'de' | 'en') =>
    findPublishedEditorialLanding(payload, page, locale)

  const previous = await payload.findGlobal({ slug: 'aboutLanding', locale: 'en' })
  const partners = await read('clinicPartners', 'en')
  expect(partners?.hero?.image).toBeTruthy()
  try {
    await payload.updateGlobal({
      slug: 'aboutLanding',
      locale: 'en',
      draft: false,
      data: { _status: 'draft' },
      context,
    })
    await payload.updateGlobal({
      slug: 'aboutLanding',
      locale: 'en',
      draft: true,
      data: { hero: { title } },
      context,
    })
    expect(await read('about', 'en')).toBeNull()
    expect((await read('about', 'de'))?._status).toBe('published')
    expect((await read('clinicPartners', 'en'))?.hero?.image).toEqual(partners?.hero?.image)
    await expect(
      payload.findGlobal({
        slug: 'aboutLanding',
        locale: 'en',
        draft: true,
        overrideAccess: false,
      }),
    ).rejects.toThrow()

    await payload.updateGlobal({
      slug: 'aboutLanding',
      locale: 'en',
      publishSpecificLocale: 'en',
      data: { hero: { title }, _status: 'published' },
      context,
    })
    expect((await read('about', 'en'))?.hero?.title).toBe(title)
    await payload.updateGlobal({
      slug: 'aboutLanding',
      locale: 'en',
      draft: false,
      data: { _status: 'draft' },
      context,
    })
    expect(await read('about', 'en')).toBeNull()
    expect((await read('about', 'de'))?._status).toBe('published')
    expect((await read('clinicPartners', 'en'))?._status).toBe('published')
  } finally {
    await payload.updateGlobal({
      slug: 'aboutLanding',
      locale: 'en',
      publishSpecificLocale: 'en',
      data: { ...previous, _status: 'published' },
      context,
    })
  }
})
