import { randomUUID } from 'node:crypto'

import { expect, test, type APIRequestContext, type Locator } from '@playwright/test'
import type { AiImageDisclosurePlacement } from '@findmydoc-platform/payload-ai-image-disclosure/react'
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
const articleBody = 'Fragen Sie vor Ihrer Anreise nach den erforderlichen Unterlagen.'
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
  const postData = {
    title: articleTitle,
    slug,
    generateSlug: false,
    excerpt: 'Was Sie vor der Anreise klären und zum Termin mitbringen können.',
    content: buildRichTextWithMediaBlock(articleBody, media.id),
    heroImage: media.id,
    categories: [category.id],
    _status: 'published',
  }

  async function cleanup() {
    if (postPath) expect((await request.delete(postPath, { headers })).ok(), 'Clean up article').toBe(true)
    expect((await request.delete(mediaPath, { headers })).ok(), 'Clean up editorial image').toBe(true)
  }

  try {
    const published = await request.post('/api/posts?locale=de&draft=false', {
      headers,
      data: postData,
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
    async publishEnglishVersion() {
      const englishSlug = `${slug}-en`
      const published = await request.patch(`${postPath}?locale=en&draft=false&publishSpecificLocale=en`, {
        headers,
        data: {
          ...postData,
          slug: englishSlug,
          title: 'What documents should I bring to the hospital?',
          excerpt: 'What to confirm before arrival and bring to your appointment.',
          content: buildRichTextWithMediaBlock('Ask which documents you need before you travel.', media.id),
        },
      })
      expect(published.ok(), 'Publish the English translation').toBe(true)
      return `/en/posts/${englishSlug}`
    },
    async setDisclosure(aiDisclosure: Disclosure, aiDisclosureOnImage?: boolean) {
      const updated = await request.patch(mediaPath, { headers, data: { aiDisclosure, aiDisclosureOnImage } })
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
  const image = page.getByRole('img', { name: imageAlt, exact: true })
  const pageTitle = page.getByRole('heading', { level: 1 })
  const imageFrames = page.locator('[data-ai-image-disclosure-frame]').filter({ has: image })
  const views = [
    {
      name: 'article-body',
      path: fixture.path,
      region: () => page.getByText(articleBody, { exact: true }).locator('xpath=ancestor-or-self::p/parent::*'),
    },
    {
      name: 'blog-card',
      path: '/posts',
      region: () => archiveLink().locator('..'),
    },
    {
      name: 'landing-hero',
      path: '/',
      region: () => imageFrames.filter({ has: pageTitle }),
    },
    {
      name: 'blog-hero',
      path: fixture.path,
      region: () => imageFrames.filter({ has: pageTitle }),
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
          const photo =
            name === 'blog-card'
              ? region().locator('img').first()
              : region().getByRole('img', { name: imageAlt, exact: true })
          await expect(photo, `Show the editorial image in ${name}`).toBeVisible()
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
            const explanation = page.getByRole('dialog', { name: disclosureName })
            const checkCompactBadge = name === 'blog-hero' && width === 375
            const detail = trigger.locator('.ai-image-disclosure-detail-clip')
            await page.setViewportSize({ width, height: width === 640 ? 360 : 850 })
            await trigger.scrollIntoViewIfNeeded()
            await expect(trigger).toBeInViewport({ ratio: 0.99 })
            if (checkCompactBadge) {
              await expect(trigger.getByText('AI', { exact: true })).toBeVisible()
              await expect(detail).toHaveCSS('width', '0px')
            }
            const imageBounds = await photo.boundingBox()
            const badgeBounds = await trigger.boundingBox()
            if (!imageBounds || !badgeBounds) throw new Error('Expected rendered image and badge bounds')
            expect(badgeBounds.x).toBeGreaterThanOrEqual(imageBounds.x)
            expect(badgeBounds.x + badgeBounds.width).toBeLessThanOrEqual(imageBounds.x + imageBounds.width)
            expect(badgeBounds.height).toBeGreaterThanOrEqual(44)
            if (name.endsWith('-hero')) {
              const leftInset = badgeBounds.x - imageBounds.x
              const rightInset = imageBounds.x + imageBounds.width - badgeBounds.x - badgeBounds.width
              expect(Math.min(leftInset, rightInset)).toBeLessThanOrEqual(33)
            }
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
            await expect(explanation).toBeInViewport({ ratio: 0.99 })
            if (checkCompactBadge) await expect(detail).not.toHaveCSS('width', '0px')
            await expect(explanation).toHaveAccessibleDescription(
              choice === 'modified' ? `${customExplanation} ${customContext}` : /\S/,
            )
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

function frameFor(image: Locator) {
  return image.locator('xpath=ancestor::*[@data-ai-image-disclosure-frame][1]')
}

async function expectPlacement(
  image: Locator,
  trigger: Locator,
  placement: Exclude<AiImageDisclosurePlacement, 'auto'>,
) {
  await expect(trigger).toBeVisible()
  const imageBox = await image.boundingBox()
  const badgeBox = await trigger.boundingBox()
  if (!imageBox || !badgeBox) throw new Error('Expected a rendered image and image disclosure')

  if (placement === 'below') {
    const gap = badgeBox.y - imageBox.y - imageBox.height
    expect(gap).toBeGreaterThanOrEqual(-1)
    expect(gap).toBeLessThanOrEqual(16)
    return
  }

  const [vertical, horizontal] = placement.split('-')
  const x = horizontal === 'left' ? badgeBox.x - imageBox.x : imageBox.x + imageBox.width - badgeBox.x - badgeBox.width
  const y = vertical === 'top' ? badgeBox.y - imageBox.y : imageBox.y + imageBox.height - badgeBox.y - badgeBox.height
  expect(x).toBeGreaterThanOrEqual(-1)
  expect(x).toBeLessThanOrEqual(80)
  expect(y).toBeGreaterThanOrEqual(-1)
  expect(y).toBeLessThanOrEqual(32)
}

test('public placement follows separate desktop and mobile settings and keeps required disclosures on the image', async ({
  page,
  request,
}) => {
  const fixture = await createEditorialArticle(request)
  const settingsPath = '/api/globals/aiImageDisclosureSettings?locale=de'
  const initial = await request.get(settingsPath, { headers: fixture.headers })
  expect(initial.ok()).toBe(true)
  const { desktopPlacement, mobilePlacement } = (await initial.json()) as Record<
    string,
    AiImageDisclosurePlacement | null
  >
  const save = async (positions: {
    desktopPlacement: AiImageDisclosurePlacement | null
    mobilePlacement: AiImageDisclosurePlacement | null
  }) => {
    const response = await request.post(settingsPath, { headers: fixture.headers, data: positions })
    expect(response.ok()).toBe(true)
  }
  const articleImage = page.getByRole('img', { name: imageAlt }).last()
  const disclosure = frameFor(articleImage).getByRole('button', { name: disclosureName })
  const cases = [
    { desktopPlacement: 'top-left', mobilePlacement: 'below' },
    { desktopPlacement: 'top-right', mobilePlacement: 'bottom-left' },
    { desktopPlacement: 'bottom-left', mobilePlacement: 'bottom-right' },
    { desktopPlacement: 'bottom-right', mobilePlacement: 'top-left' },
    { desktopPlacement: 'below', mobilePlacement: 'top-right' },
  ] as const

  try {
    expect((await page.goto(fixture.path))?.ok()).toBe(true)
    await page.getByRole('button', { name: 'Alle ablehnen' }).click()
    for (const positions of cases) {
      await save(positions)
      expect((await page.reload())?.ok()).toBe(true)
      await page.setViewportSize({ width: 1280, height: 850 })
      await expectPlacement(articleImage, disclosure, positions.desktopPlacement)
      await page.setViewportSize({ width: 375, height: 812 })
      await expectPlacement(articleImage, disclosure, positions.mobilePlacement)
    }

    await page.setViewportSize({ width: 1280, height: 850 })
    expect((await page.goto('/posts'))?.ok()).toBe(true)
    const featuredCard = page.getByRole('article').first()
    await expect(featuredCard.getByRole('link', { name: articleTitle, exact: true })).toHaveAttribute(
      'href',
      fixture.path,
    )
    const featuredBadge = featuredCard.getByRole('button', { name: disclosureName })
    await expectPlacement(featuredCard.locator('img').first(), featuredBadge, 'below')
    await featuredBadge.press('Enter')
    await expect(page.getByRole('dialog', { name: disclosureName })).toBeVisible()
    await page.keyboard.press('Escape')

    await save({ desktopPlacement: 'below', mobilePlacement: 'below' })
    await fixture.setDisclosure('generated', true)
    await page.setViewportSize({ width: 375, height: 812 })
    expect((await page.goto(fixture.path))?.ok()).toBe(true)
    await expectPlacement(articleImage, disclosure, 'top-right')
    await expect(disclosure.locator('.ai-image-disclosure-detail-clip')).not.toHaveCSS('width', '0px')
    await page.setViewportSize({ width: 1280, height: 850 })
    await expectPlacement(articleImage, disclosure, 'top-right')
  } finally {
    await save({ desktopPlacement: desktopPlacement ?? null, mobilePlacement: mobilePlacement ?? null })
    await fixture.cleanup()
  }
})

test('saving badge opacity updates a warmed public hero and blog card', async ({ page, request }, testInfo) => {
  const fixture = await createEditorialArticle(request)
  const settingsPath = '/api/globals/aiImageDisclosureSettings?locale=de'
  const initial = await request.get(settingsPath, { headers: fixture.headers })
  expect(initial.ok()).toBe(true)
  const { badgeBackgroundOpacity } = (await initial.json()) as { badgeBackgroundOpacity?: number | null }
  const save = async (value: number | null) => {
    const response = await request.post(settingsPath, {
      headers: fixture.headers,
      data: { badgeBackgroundOpacity: value },
    })
    expect(response.ok()).toBe(true)
  }

  const archive = await page.context().newPage()
  const english = await page.context().newPage()
  const hero = frameFor(page.getByRole('img', { name: imageAlt }).first())
  const card = archive
    .getByRole('link', { name: articleTitle, exact: true })
    .and(archive.locator(`[href="${fixture.path}"]`))
    .locator('..')
  const heroBadge = hero.getByRole('button', { name: disclosureName }).locator('.ai-image-disclosure-label')
  const cardBadge = card.getByRole('button', { name: disclosureName }).locator('.ai-image-disclosure-label')
  const englishBadge = english
    .getByRole('article')
    .getByRole('button', { name: /image label/i })
    .first()
    .locator('.ai-image-disclosure-label')

  try {
    const englishPath = await fixture.publishEnglishVersion()
    await save(null)
    await page.setViewportSize({ width: 1280, height: 900 })
    await archive.setViewportSize({ width: 375, height: 844 })
    expect((await page.goto(fixture.path))?.ok()).toBe(true)
    await page.getByRole('button', { name: 'Alle ablehnen' }).click()
    expect((await archive.goto('/posts'))?.ok()).toBe(true)
    expect((await english.goto(englishPath))?.ok()).toBe(true)
    await expect(heroBadge).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.5)')
    await expect(cardBadge).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.5)')
    await expect(englishBadge).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.5)')

    await save(63)
    expect((await page.reload())?.ok()).toBe(true)
    expect((await archive.reload())?.ok()).toBe(true)
    expect((await english.reload())?.ok()).toBe(true)
    await expect(heroBadge).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.63)')
    await expect(cardBadge).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.63)')
    await expect(englishBadge).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.63)')
    await page.screenshot({ path: testInfo.outputPath('desktop.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 375, height: 844 })
    await expect(heroBadge).toBeInViewport()
    await page.screenshot({ path: testInfo.outputPath('mobile.png'), animations: 'disabled' })
  } finally {
    await Promise.all([archive.close(), english.close()])
    await save(badgeBackgroundOpacity ?? null)
    await fixture.cleanup()
  }
})

test('discloses editorial media in both image blocks on a public CMS page', async ({ page, request }, testInfo) => {
  const fixture = await createEditorialArticle(request)
  const slug = `cms-media-disclosure-${randomUUID()}`
  const caption = 'Ansicht des Eingangsbereichs'
  const issues = createBrowserIssueCollector(page)
  let pageId: number | undefined

  try {
    const published = await request.post('/api/pages?locale=de&draft=false', {
      headers: fixture.headers,
      data: {
        title: 'Informationen zur Anreise',
        slug,
        generateSlug: false,
        _status: 'published',
        layout: [
          { blockType: 'content', columns: [{ size: 'full', image: fixture.mediaId, caption }] },
          { blockType: 'mediaBlock', media: fixture.mediaId },
        ],
      },
    })
    expect(published.status(), 'Publish a CMS page with a content column and a media block').toBe(201)
    const { doc } = (await published.json()) as { doc: { id: number } }
    pageId = doc.id

    await fixture.setDisclosure('generated', true)
    expect((await page.goto(`/${slug}`))?.status()).toBe(200)
    await page.getByRole('button', { name: 'Alle ablehnen' }).click()
    await expect(page.getByText(caption, { exact: true })).toBeVisible()
    const images = page.getByRole('img', { name: imageAlt })
    await expect(images).toHaveCount(2)

    for (const width of [320, 375, 640, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: width === 640 ? 360 : 850 })
      for (const [index, name] of ['cms-content-image', 'cms-media-block'].entries()) {
        const image = images.nth(index)
        const frame = frameFor(image)
        const trigger = frame.getByRole('button', { name: disclosureName })
        await expect(trigger).toBeVisible()
        await trigger.scrollIntoViewIfNeeded()
        await expect(trigger).toBeInViewport({ ratio: 0.99 })

        const imageBounds = await image.boundingBox()
        const triggerBounds = await trigger.boundingBox()
        if (!imageBounds || !triggerBounds) throw new Error('Expected the trigger to overlay the CMS image')
        expect(triggerBounds.x).toBeGreaterThanOrEqual(imageBounds.x - 1)
        expect(triggerBounds.x + triggerBounds.width).toBeLessThanOrEqual(imageBounds.x + imageBounds.width + 1)
        expect(triggerBounds.y).toBeGreaterThanOrEqual(imageBounds.y - 1)
        expect(triggerBounds.y + triggerBounds.height).toBeLessThanOrEqual(imageBounds.y + imageBounds.height + 1)

        if (width < 1024) await trigger.tap()
        else await trigger.press('Enter')
        const explanation = page.getByRole('dialog', { name: disclosureName })
        await expect(explanation).toBeInViewport({ ratio: 0.99 })
        await expect(explanation).toHaveAccessibleDescription(/\S/)
        if (width === 375 || width === 1280) {
          await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), animations: 'disabled' })
        }
        await page.keyboard.press('Escape')
        await expect(explanation).toBeHidden()
      }
    }

    await fixture.setDisclosure(null)
    expect((await page.reload())?.status()).toBe(200)
    await expect(images).toHaveCount(2)
    await expect(page.getByRole('button', { name: disclosureName })).toHaveCount(0)
    await expectNoBrowserIssues(issues)
  } finally {
    try {
      if (pageId !== undefined) {
        const deleted = await request.delete(`/api/pages/${pageId}`, { headers: fixture.headers })
        expect(deleted.ok(), 'Clean up CMS page').toBe(true)
      }
    } finally {
      await fixture.cleanup()
    }
  }
})
