import { randomUUID } from 'node:crypto'

import { expect, test, type APIRequestContext } from '@playwright/test'
import sharp from 'sharp'

import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'
import { buildRichTextWithMediaBlock } from '../../fixtures/richText'
import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'

const baseURL = new URL(resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env }))
const origin = `http://localhost:${Number(baseURL.port || 80) + 2}`
test.use({ baseURL: origin, hasTouch: true })
const runtime = registerInquiryPreparationRuntime({
  origin,
  artifacts: 'output/playwright/cms-publication/editorial-image-disclosure',
  clinicCount: 0,
  templateKind: 'baseline',
  readinessPath: '/favicon.ico',
})

const imageAlt = 'Empfang mit runder Theke und bodentiefen Fenstern'
const articleTitle = 'Welche Unterlagen brauche ich für den Klinikaufenthalt?'
const disclosureName = /Bildkennzeichnung/

type Disclosure = 'generated' | 'modified' | null

async function createEditorialArticle(request: APIRequestContext) {
  const headers = { ...(await runtime.platformHeaders()), Origin: origin }
  const slug = `editorial-disclosure-${randomUUID()}`
  const categories = await request.get('/api/categories?locale=de&limit=1&depth=0', { headers })
  expect(categories.ok(), 'Read a seeded blog category').toBe(true)
  const category = ((await categories.json()) as { docs: { id: number }[] }).docs[0]
  if (!category) throw new Error('Expected a seeded blog category')
  const uploaded = await request.post('/api/platformContentMedia', {
    headers,
    multipart: {
      _payload: JSON.stringify({ alt: imageAlt, aiDisclosure: 'generated' }),
      file: {
        name: `${slug}.webp`,
        mimeType: 'image/webp',
        buffer: await sharp('public/images/blog-header-clinic-reception.webp').toBuffer(),
      },
    },
  })
  expect(uploaded.status(), 'Upload editorial image').toBe(201)
  const { doc: media } = (await uploaded.json()) as { doc: { id: number } }
  const mediaPath = `/api/platformContentMedia/${media.id}`
  let postPath: string | undefined

  async function cleanup() {
    if (postPath) expect((await request.delete(postPath, { headers })).ok(), 'Clean up article').toBe(true)
    expect((await request.delete(mediaPath, { headers })).ok(), 'Clean up editorial image').toBe(true)
  }

  try {
    const published = await request.post('/api/posts?locale=de&draft=false', {
      headers,
      data: {
        title: articleTitle,
        slug,
        generateSlug: false,
        excerpt: 'Was Sie vor der Anreise klären und zum Termin mitbringen können.',
        content: buildRichTextWithMediaBlock(
          'Fragen Sie vor Ihrer Anreise nach den erforderlichen Unterlagen.',
          media.id,
        ),
        heroImage: media.id,
        categories: [category.id],
        _status: 'published',
      },
    })
    expect(published.status(), 'Publish article').toBe(201)
    const { doc: post } = (await published.json()) as { doc: { id: number } }
    postPath = `/api/posts/${post.id}`
  } catch (error) {
    await cleanup()
    throw error
  }

  return {
    path: `/posts/${slug}`,
    mediaId: media.id,
    headers,
    cleanup,
    async setDisclosure(aiDisclosure: Disclosure) {
      const updated = await request.patch(mediaPath, { headers, data: { aiDisclosure } })
      expect(updated.status(), 'Update editor’s disclosure choice').toBe(200)
    },
  }
}

test('labels stay on their images across responsive crops and keep card navigation separate', async ({
  page,
  request,
}, testInfo) => {
  const fixture = await createEditorialArticle(request)
  const landingPath = '/api/globals/landingPages?locale=de&depth=0'
  const landing = await request.get(landingPath, { headers: fixture.headers })
  expect(landing.ok(), 'Read current homepage hero').toBe(true)
  const { home } = (await landing.json()) as { home: { hero: { image: number; imageAlt: string | null } } }
  const setHero = async (image: number, alt: string | null) => {
    const response = await request.post(landingPath, {
      headers: fixture.headers,
      data: { home: { hero: { image, imageAlt: alt } } },
    })
    expect(response.ok(), 'Update homepage hero').toBe(true)
  }
  const settingsPath = '/api/globals/aiImageDisclosureSettings?locale=de'
  const settings = await request.get(`${settingsPath}&fallback-locale=null`, { headers: fixture.headers })
  expect(settings.ok(), 'Read initial disclosure explanations').toBe(true)
  type Explanation = { explanation: string | null; additionalInformation: string | null }
  const { modified } = (await settings.json()) as { modified?: Partial<Explanation> | null }
  const customExplanation = 'Das Foto wurde nach der Aufnahme digital bearbeitet.'
  const customContext = 'Die Beleuchtung am Empfang wurde angepasst.'
  const setModifiedExplanation = async (value: Explanation) => {
    const response = await request.post(settingsPath, { headers: fixture.headers, data: { modified: value } })
    expect(response.ok(), 'Save the central disclosure explanation').toBe(true)
  }
  const issues = createBrowserIssueCollector(page)
  const archiveLink = () =>
    page.getByRole('link', { name: articleTitle, exact: true }).and(page.locator(`[href="${fixture.path}"]`))
  const views = [
    {
      name: 'article-body',
      path: fixture.path,
      region: () => page.getByRole('img', { name: imageAlt }).last().locator('..'),
    },
    {
      name: 'blog-card',
      path: '/posts',
      region: () => archiveLink().locator('..'),
    },
    {
      name: 'landing-hero',
      path: '/',
      region: () => page.getByRole('heading', { level: 1 }).locator('xpath=ancestor::section[1]'),
    },
    {
      name: 'blog-hero',
      path: fixture.path,
      region: () => page.getByRole('img', { name: imageAlt }).first().locator('../..'),
    },
  ]
  const labelByView = new Map<string, string>()

  try {
    await setHero(fixture.mediaId, imageAlt)
    expect((await page.goto(fixture.path))?.status()).toBe(200)
    await page.getByRole('button', { name: 'Alle ablehnen' }).click()

    await setModifiedExplanation({ explanation: customExplanation, additionalInformation: customContext })
    for (const choice of ['generated', 'modified', null] as const) {
      await fixture.setDisclosure(choice)
      for (const { name, path, region } of views) {
        await test.step(`${name}: ${choice ?? 'empty'}`, async () => {
          expect((await page.goto(path))?.status()).toBe(200)
          const photo = region().locator('img').first()
          await expect(photo).toBeVisible()
          const trigger = region().getByRole('button', { name: disclosureName })
          if (!choice) {
            await expect(trigger).toHaveCount(0)
            return
          }

          await expect(trigger).toBeVisible()
          const text = await trigger.innerText()
          if (choice === 'generated') labelByView.set(name, text)
          else expect(text).not.toBe(labelByView.get(name))

          for (const width of [320, 375, 640, 768, 1024, 1280]) {
            const inline = width < 768
            const explanation = page.getByRole(inline ? 'region' : 'dialog', { name: disclosureName })
            await page.setViewportSize({ width, height: width === 640 ? 360 : 850 })
            await trigger.scrollIntoViewIfNeeded()
            await expect(trigger).toBeInViewport({ ratio: 0.99 })
            const imageBounds = await photo.boundingBox()
            const badgeBounds = await trigger.boundingBox()
            if (!imageBounds || !badgeBounds) throw new Error('Expected rendered image and badge bounds')
            expect(badgeBounds.x).toBeGreaterThanOrEqual(imageBounds.x)
            expect(badgeBounds.x + badgeBounds.width).toBeLessThanOrEqual(imageBounds.x + imageBounds.width)
            expect(badgeBounds.height).toBeGreaterThanOrEqual(44)
            if (inline && (name === 'article-body' || name === 'blog-card')) {
              const distanceFromImage = badgeBounds.y - (imageBounds.y + imageBounds.height)
              expect(distanceFromImage).toBeGreaterThanOrEqual(-1)
              expect(distanceFromImage).toBeLessThanOrEqual(24)
            } else {
              expect(badgeBounds.y).toBeGreaterThanOrEqual(imageBounds.y)
              expect(badgeBounds.y + badgeBounds.height).toBeLessThanOrEqual(imageBounds.y + imageBounds.height)
            }

            if (width < 1024) await trigger.tap()
            else {
              if (name === 'blog-card') {
                await archiveLink().focus()
                await page.keyboard.press('Tab')
                await expect(trigger).toBeFocused()
              } else {
                await trigger.focus()
              }
              await page.keyboard.press('Enter')
            }
            if (inline) await explanation.scrollIntoViewIfNeeded()
            await expect(explanation).toBeInViewport({ ratio: 0.99 })
            if (inline) {
              if (name !== 'article-body') {
                const panelBounds = await explanation.boundingBox()
                const heading = region()
                  .getByRole('heading', { level: name.includes('hero') ? 1 : 3 })
                  .first()
                const headingBounds = await heading.boundingBox()
                if (!panelBounds || !headingBounds) throw new Error('Expected explanation and heading bounds')
                if (name === 'blog-hero') {
                  expect(panelBounds.y).toBeGreaterThanOrEqual(headingBounds.y + headingBounds.height - 1)
                } else {
                  expect(panelBounds.y + panelBounds.height).toBeLessThanOrEqual(headingBounds.y + 1)
                }
              }
              await expect(explanation).toContainText(choice === 'modified' ? customExplanation : /\S/)
              if (choice === 'modified') await expect(explanation).toContainText(customContext)
            } else {
              await expect(explanation).toHaveAccessibleDescription(
                choice === 'modified' ? `${customExplanation} ${customContext}` : /\S/,
              )
            }
            if (choice === 'modified' && (width === 375 || width === 1280)) {
              const capture = { path: testInfo.outputPath(`${name}-${width}.png`), animations: 'disabled' as const }
              if (name === 'blog-card') {
                const card = region()
                await card.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
                await card.screenshot(capture)
              } else {
                await page.screenshot(capture)
              }
            }
            if (width < 1024) await trigger.tap()
            else {
              await page.keyboard.press('Escape')
              await expect(trigger).toBeFocused()
            }
            await expect(explanation).toBeHidden()
          }

          if (name === 'blog-card') {
            await expect(page).toHaveURL(/\/posts$/)
            await expect(archiveLink().getByRole('button', { name: disclosureName })).toHaveCount(0)
            await archiveLink().focus()
            await page.keyboard.press('Enter')
            await expect(page).toHaveURL(`${origin}${fixture.path}`)
          }
        })
      }
    }

    await expectNoBrowserIssues(issues)
  } finally {
    await setModifiedExplanation({
      explanation: modified?.explanation ?? null,
      additionalInformation: modified?.additionalInformation ?? null,
    })
    await setHero(home.hero.image, home.hero.imageAlt)
    await fixture.cleanup()
  }
})
