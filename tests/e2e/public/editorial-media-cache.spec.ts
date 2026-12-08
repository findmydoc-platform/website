import { randomUUID } from 'node:crypto'
import { expect, test, type APIResponse } from '@playwright/test'
import { JSDOM } from 'jsdom'
import sharp from 'sharp'

import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'
import { buildRichText } from '../../fixtures/richText'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'

// The clinic suite owns the default port. Its Next.js child can still be releasing the listener.
const clinicBaseURL = new URL(resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env }))
const origin = resolvePlaywrightBaseURL({ E2E_PORT: String(Number(clinicBaseURL.port || '80') + 1) })
test.use({ baseURL: origin })
const runtime = registerInquiryPreparationRuntime({
  origin,
  artifacts: 'output/playwright/cms-publication/editorial-media-cache',
  clinicCount: 0,
  templateKind: 'empty',
  readinessPath: '/favicon.ico',
})

async function expectStatus(response: APIResponse, status: number, operation: string) {
  if (response.status() === status) return

  const contentType = response.headers()['content-type']?.split(';', 1)[0]
  let diagnostic = 'non-JSON response'
  if (contentType === 'application/json') {
    const body = await response.json().catch(() => undefined)
    diagnostic = Array.isArray(body?.errors) ? `JSON response with ${body.errors.length} errors` : 'JSON response'
    const message = body?.errors?.[0]?.message
    if (message === 'You are not allowed to perform this action.' || message === 'Forbidden') {
      diagnostic = 'collection access denied'
    }
  }

  expect(response.status(), `${operation} failed (${diagnostic})`).toBe(status)
}

test('a warmed public Post serves current image bytes after a same-name replacement', async ({ request }) => {
  const headers = { ...(await runtime.platformHeaders()), Origin: origin }
  const account = await request.get('/api/platformStaff/me?depth=0&select[id]=true', { headers })
  await expectStatus(account, 200, 'Read synthetic platform staff session')
  expect(
    (await account.json()).user?.collection === 'platformStaff',
    'Synthetic platform staff session is active',
  ).toBe(true)

  const slug = `editorial-media-${randomUUID()}`
  const path = `/posts/${slug}`
  const alt = 'Synthetic editorial image'
  const collectionPath = '/api/platformContentMedia'
  const image = (background: string) =>
    sharp({ create: { width: 1600, height: 900, channels: 3, background } })
      .png()
      .toBuffer()
  const upload = (buffer: Buffer) => ({
    headers,
    multipart: {
      _payload: JSON.stringify({ alt }),
      file: { name: `${slug}.png`, mimeType: 'image/png', buffer },
    },
  })

  const original = await image('#ff0000')
  const created = await request.post(collectionPath, upload(original))
  await expectStatus(created, 201, 'Upload synthetic editorial image')
  const { doc: media } = (await created.json()) as { doc: { id: number } }
  const mediaPath = `${collectionPath}/${media.id}`

  let postPath: string | undefined
  try {
    const published = await request.post('/api/posts?locale=de&draft=false', {
      headers,
      data: {
        title: 'Synthetischer Artikel mit Bild',
        slug,
        generateSlug: false,
        excerpt: 'Synthetische Zusammenfassung',
        content: buildRichText('Synthetischer Artikeltext'),
        heroImage: media.id,
        meta: { image: media.id },
        _status: 'published',
      },
    })
    await expectStatus(published, 201, 'Publish synthetic Post')
    const { doc } = (await published.json()) as { doc: { id: number } }
    postPath = `/api/posts/${doc.id}`

    async function readPublicImageLinks() {
      const response = await request.get(path, { maxRedirects: 0 })
      expect(response.status()).toBe(200)
      const { window } = new JSDOM(await response.text())
      const hero = window.document.querySelector(`article img[alt="${alt}"]`)?.getAttribute('src')
      const preview = window.document.querySelector('meta[property="og:image"]')?.getAttribute('content')
      window.close()
      if (!hero || !preview) throw new Error('Expected the Post to render a hero image and a social preview image.')
      return { hero, preview }
    }

    async function readImage(url: string) {
      const response = await request.get(url)
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toMatch(/^image\//)
      return response.body()
    }

    async function expectPublicImages(expectedFile: Buffer, expectedColor: [number, number, number]) {
      const links = await readPublicImageLinks()
      const response = await request.get(mediaPath)
      expect(response.status()).toBe(200)
      const publicMedia = (await response.json()) as { id: number; url: string }
      expect(publicMedia.id).toBe(media.id)
      expect(await readImage(publicMedia.url)).toEqual(expectedFile)
      for (const [label, url] of Object.entries(links)) {
        const { channels } = await sharp(await readImage(url)).stats()
        for (const [channel, expected] of expectedColor.entries()) {
          // The optimizer can re-encode the rendered image.
          expect(Math.abs(channels[channel]!.mean - expected), `${label} RGB channel ${channel}`).toBeLessThan(3)
        }
      }
    }

    await readPublicImageLinks()
    await expectPublicImages(original, [255, 0, 0])

    const replacement = await image('#0000ff')
    const updated = await request.patch(mediaPath, upload(replacement))
    await expectStatus(updated, 200, 'Replace synthetic editorial image')
    expect((await updated.json()).doc.id).toBe(media.id)

    // Reload the same published URL without republishing the Post or bypassing the cache.
    await expectPublicImages(replacement, [0, 0, 255])
  } finally {
    const post = postPath ? await request.delete(postPath, { headers }) : undefined
    const mediaDeletion = await request.delete(mediaPath, { headers })
    if (post) expect(post.ok(), 'Clean up the synthetic Post').toBe(true)
    expect(mediaDeletion.ok(), 'Clean up the synthetic media').toBe(true)
  }
})
