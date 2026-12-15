import { randomUUID } from 'node:crypto'
import { expect, test, type APIResponse, type Locator, type Page } from '@playwright/test'
import { JSDOM } from 'jsdom'
import sharp from 'sharp'

import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'
import { buildRichText } from '../../fixtures/richText'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'

// Give the editorial suite its own origin, separate from the clinic cache suite.
const clinicBaseURL = new URL(resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env }))
const origin = `http://localhost:${Number(clinicBaseURL.port || 80) + 1}`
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

async function expectDisclosureAtImageEnd(page: Page, trigger: Locator) {
  const image = page.getByRole('img', { name: 'Heller Empfangsbereich einer Klinik' })
  await expect(image).toBeVisible()
  await expect(trigger).toBeVisible()
  const imageBox = (await image.boundingBox())!
  const triggerBox = (await trigger.boundingBox())!
  const rightInset = imageBox.x + imageBox.width - (triggerBox.x + triggerBox.width)
  const bottomInset = imageBox.y + imageBox.height - (triggerBox.y + triggerBox.height)
  expect(rightInset).toBeGreaterThanOrEqual(0)
  expect(rightInset).toBeLessThanOrEqual(80)
  expect(bottomInset).toBeGreaterThanOrEqual(0)
  expect(bottomInset).toBeLessThanOrEqual(24)
  const cookieLauncher = await page.locator('[data-floating-cookie-settings]').boundingBox()
  if (cookieLauncher) expect(triggerBox.x + triggerBox.width).toBeLessThan(cookieLauncher.x)
}

async function expectExplanationAboveTrigger(panel: Locator, trigger: Locator) {
  await expect(panel).toBeVisible()
  const panelBox = (await panel.boundingBox())!
  const triggerBox = (await trigger.boundingBox())!
  expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(triggerBox.y + 1)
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

test('the published Post hero follows the editor’s disclosure choice', async ({ browser, request, page }, testInfo) => {
  const headers = { ...(await runtime.platformHeaders()), Origin: origin }
  const slug = `image-disclosure-${randomUUID()}`
  const path = `/posts/${slug}`
  const title = 'Wie bereite ich mich auf einen Klinikaufenthalt vor?'
  const uploaded = await request.post('/api/platformContentMedia', {
    headers,
    multipart: {
      _payload: JSON.stringify({ alt: 'Heller Empfangsbereich einer Klinik' }),
      file: {
        name: `${slug}.webp`,
        mimeType: 'image/webp',
        buffer: await sharp('public/images/blog-header-clinic-reception.webp').toBuffer(),
      },
    },
  })
  await expectStatus(uploaded, 201, 'Upload unlabelled editorial image')
  const { doc: media } = (await uploaded.json()) as { doc: { id: number } }
  const mediaPath = `/api/platformContentMedia/${media.id}`

  let postPath: string | undefined
  try {
    const published = await request.post('/api/posts?locale=de&draft=false', {
      headers,
      data: {
        title,
        slug,
        generateSlug: false,
        excerpt: 'Was Sie vor der Anreise klären und für Ihren Aufenthalt mitnehmen können.',
        content: buildRichText('Klären Sie vorab, welche Unterlagen die Klinik benötigt.'),
        heroImage: media.id,
        _status: 'published',
      },
    })
    await expectStatus(published, 201, 'Publish Post with editorial image')
    const { doc } = (await published.json()) as { doc: { id: number } }
    postPath = `/api/posts/${doc.id}`

    const article = page.getByRole('article').filter({ has: page.getByRole('heading', { name: title }) })
    const disclosureButton = article.getByRole('button', { name: /Bildkennzeichnung/ })
    const visit = async () => {
      const response = await page.goto(path)
      expect(response?.status()).toBe(200)
      await expect(article).toBeVisible()
    }
    const setDisclosure = async (value: 'generated' | 'modified' | null) => {
      const response = await request.patch(mediaPath, {
        headers,
        data: { aiOrigin: 'generated', aiDisclosure: value },
      })
      await expectStatus(response, 200, 'Save the editorial disclosure')
    }

    await page.goto(path)
    await page.getByRole('button', { name: 'Alle ablehnen' }).click()
    await expect(article).toBeVisible()
    await expect(disclosureButton).toHaveCount(0)

    await setDisclosure('generated')
    await visit()
    await expect(disclosureButton).toHaveText('KI-generiert')
    await expectDisclosureAtImageEnd(page, disclosureButton)
    await disclosureButton.click()
    const explanation = page.getByRole('dialog', { name: /Bildkennzeichnung/ })
    await expect(explanation).toHaveAccessibleDescription('Dieses Bild wurde mit künstlicher Intelligenz erstellt.')
    await page.keyboard.press('Escape')
    await expect(explanation).toBeHidden()
    await expect(disclosureButton).toBeFocused()

    const mobile = await browser.newContext({ baseURL: origin, viewport: { width: 320, height: 812 }, hasTouch: true })
    try {
      const touchPage = await mobile.newPage()
      await touchPage.goto(path)
      await touchPage.getByRole('button', { name: 'Alle ablehnen' }).tap()
      const trigger = touchPage.getByRole('button', { name: /Bildkennzeichnung/ })
      for (const width of [320, 375, 640, 768]) {
        const inline = width < 768
        const panel = touchPage.getByRole(inline ? 'region' : 'dialog', { name: /Bildkennzeichnung/ })
        await touchPage.setViewportSize({ width, height: width === 640 ? 360 : 812 })
        await expectDisclosureAtImageEnd(touchPage, trigger)
        await trigger.scrollIntoViewIfNeeded()
        await expect(trigger).toBeInViewport({ ratio: 1 })
        await trigger.tap()
        await expectExplanationAboveTrigger(panel, trigger)
        await expect(panel).toContainText(/\S/)
        if (width === 375) {
          await touchPage.evaluate(() => window.scrollTo(0, 0))
          await touchPage.screenshot({ path: testInfo.outputPath('ai-disclosure-mobile.png'), animations: 'disabled' })
        }
        await trigger.tap()
        await expect(panel).toBeHidden()
      }
    } finally {
      await mobile.close()
    }

    await setDisclosure('modified')
    const editorialMedia = await request.get(mediaPath, { headers })
    await expectStatus(editorialMedia, 200, 'Read editorial media as platform staff')
    expect(await editorialMedia.json()).toMatchObject({ aiOrigin: 'generated', aiDisclosure: 'modified' })
    const publicMedia = await request.get(mediaPath)
    await expectStatus(publicMedia, 200, 'Read editorial media without authentication')
    const publicMediaData = await publicMedia.json()
    expect(publicMediaData).toMatchObject({ aiDisclosure: 'modified' })
    expect(publicMediaData).not.toHaveProperty('aiOrigin')

    await page.setViewportSize({ width: 1024, height: 850 })
    await visit()
    await expect(disclosureButton).toHaveText('Mit KI verändert')
    await expectDisclosureAtImageEnd(page, disclosureButton)
    await disclosureButton.scrollIntoViewIfNeeded()
    await expect(disclosureButton).toBeInViewport({ ratio: 1 })
    await page.setViewportSize({ width: 1280, height: 850 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await article.getByRole('navigation').getByRole('link').last().focus()
    await page.keyboard.press('Tab')
    await expect(disclosureButton).toBeFocused()
    await page.keyboard.press('Enter')
    await expectExplanationAboveTrigger(explanation, disclosureButton)
    await expect(explanation).toHaveAccessibleDescription('Dieses Bild wurde mit künstlicher Intelligenz verändert.')
    await page.screenshot({ path: testInfo.outputPath('ai-disclosure-desktop.png'), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(disclosureButton).toBeFocused()

    const englishSlug = `${slug}-en`
    const english = await request.patch(`${postPath}?locale=en&draft=false&publishSpecificLocale=en`, {
      headers,
      data: {
        title: 'How do I prepare for a clinic stay?',
        slug: englishSlug,
        generateSlug: false,
        excerpt: 'Learn what to arrange before your stay and what to bring.',
        content: buildRichText('Ask the clinic which documents you need.'),
        _status: 'published',
      },
    })
    await expectStatus(english, 200, 'Publish the English translation')
    const englishPost = await page.goto(`/en/posts/${englishSlug}`)
    expect(englishPost?.status()).toBe(200)
    const englishButton = page.getByRole('button', { name: /image label/i })
    await expect(englishButton).toHaveText('Modified with AI')
    await englishButton.click()
    const englishExplanation = page.getByRole('dialog', { name: /image label/i })
    await expect(englishExplanation).toHaveAttribute('lang', 'en')
    await expect(englishExplanation).toHaveAccessibleDescription(
      'This image was modified using artificial intelligence.',
    )

    await setDisclosure(null)
    await visit()
    await expect(disclosureButton).toHaveCount(0)
    await expect(article.getByText('Mit KI verändert', { exact: true })).toHaveCount(0)
  } finally {
    const post = postPath ? await request.delete(postPath, { headers }) : undefined
    const mediaDeletion = await request.delete(mediaPath, { headers })
    if (post) expect(post.ok(), 'Clean up the synthetic Post').toBe(true)
    expect(mediaDeletion.ok(), 'Clean up the synthetic media').toBe(true)
  }
})

test('localized AI image settings update a warmed public Post hero', async ({ browser, request, page }, testInfo) => {
  const headers = { ...(await runtime.platformHeaders()), Origin: origin }
  const settingsPath = '/api/globals/aiImageDisclosureSettings'
  const slug = `badge-settings-${randomUUID()}`
  const mediaCollection = '/api/platformContentMedia'
  const uploaded = await request.post(mediaCollection, {
    headers,
    multipart: {
      _payload: JSON.stringify({ alt: 'Heller Empfangsbereich einer Klinik', aiDisclosure: 'generated' }),
      file: {
        name: `${slug}.webp`,
        mimeType: 'image/webp',
        buffer: await sharp('public/images/blog-header-clinic-reception.webp').toBuffer(),
      },
    },
  })
  await expectStatus(uploaded, 201, 'Upload a labelled editorial image')
  const { doc: media } = (await uploaded.json()) as { doc: { id: number } }
  const mediaPath = `${mediaCollection}/${media.id}`
  const postData = {
    title: 'Editorial image settings',
    slug,
    generateSlug: false,
    excerpt: 'A synthetic article for testing editorial image settings.',
    content: buildRichText('Synthetic editorial article.'),
    heroImage: media.id,
    _status: 'published',
  }
  type Locale = 'de' | 'en'
  type Disclosure = 'generated' | 'modified'
  type Explanation = { explanation: string | null; additionalInformation?: string | null }
  const labels = {
    de: { generated: 'KI-generiert', modified: 'Mit KI verändert' },
    en: { generated: 'AI-generated', modified: 'Modified with AI' },
  } as const
  const texts = {
    de: {
      generated: { explanation: 'Der Empfang wurde digital erstellt.' },
      modified: { explanation: 'Die Lichtverhältnisse wurden nach der Aufnahme digital angepasst.' },
    },
    en: {
      generated: {
        explanation: 'The reception was created digitally.',
        additionalInformation: 'The image shows an invented building and does not depict a real clinic.',
      },
      modified: { explanation: 'The lighting was digitally adjusted after the photo was taken.' },
    },
  }
  const locales = ['de', 'en'] as const
  const infoButton = (locale: Locale) =>
    page.getByRole('article').getByRole('button', { name: locale === 'de' ? /Bildkennzeichnung/ : /image label/i })
  const panel = (locale: Locale) =>
    page.getByRole('dialog', { name: locale === 'de' ? /Bildkennzeichnung/ : /image label/i })
  const visit = async (locale: Locale) => {
    const response = await page.goto(locale === 'de' ? `/posts/${slug}` : `/en/posts/${slug}-en`)
    expect(response?.status()).toBe(200)
  }
  const openWithKeyboard = async (locale: Locale, disclosure: Disclosure) => {
    await expect(infoButton(locale)).toHaveText(labels[locale][disclosure])
    await page.getByRole('article').getByRole('navigation').first().getByRole('link').last().focus()
    await page.keyboard.press('Tab')
    await expect(infoButton(locale)).toBeFocused()
    await expect(infoButton(locale)).toBeInViewport({ ratio: 1 })
    await page.keyboard.press('Enter')
    await expect(panel(locale)).toBeVisible()
    await expect(panel(locale)).toHaveAttribute('lang', locale)
  }
  const closeWithKeyboard = async (locale: Locale) => {
    await page.keyboard.press('Escape')
    await expect(panel(locale)).toBeHidden()
    await expect(infoButton(locale)).toBeFocused()
  }
  const save = async (locale: Locale, data: Partial<Record<Disclosure, Explanation>>) => {
    const response = await request.post(`${settingsPath}?locale=${locale}`, { headers, data })
    await expectStatus(response, 200, `Save the ${locale} disclosure settings`)
  }

  const originalSettings = new Map<Locale, Record<Disclosure, Explanation>>()
  let postPath: string | undefined
  try {
    const german = await request.post('/api/posts?locale=de&draft=false', { headers, data: postData })
    await expectStatus(german, 201, 'Publish the German article')
    const { doc } = (await german.json()) as { doc: { id: number } }
    postPath = `/api/posts/${doc.id}`
    const english = await request.patch(`${postPath}?locale=en&draft=false&publishSpecificLocale=en`, {
      headers,
      data: { ...postData, slug: `${slug}-en` },
    })
    await expectStatus(english, 200, 'Publish the English translation')

    await visit('de')
    await page.getByRole('button', { name: 'Alle ablehnen' }).click()
    const defaults = {} as Record<Locale, string>
    for (const locale of locales) {
      const current = await request.get(`${settingsPath}?locale=${locale}&fallback-locale=null`, { headers })
      await expectStatus(current, 200, `Read the ${locale} disclosure settings`)
      const { generated, modified } = (await current.json()) as Partial<Record<Disclosure, Partial<Explanation> | null>>
      originalSettings.set(locale, {
        generated: {
          explanation: generated?.explanation ?? null,
          additionalInformation: generated?.additionalInformation ?? null,
        },
        modified: {
          explanation: modified?.explanation ?? null,
          additionalInformation: modified?.additionalInformation ?? null,
        },
      })
      await visit(locale)
      await openWithKeyboard(locale, 'generated')
      await expect(panel(locale)).toHaveAccessibleDescription(/\S/)
      defaults[locale] = (await panel(locale).innerText()).trim()
      await closeWithKeyboard(locale)
    }
    expect(defaults.de).not.toEqual(defaults.en)

    const rejected = await request.post(`${settingsPath}?locale=de`, {
      headers: { Origin: origin },
      data: texts.de,
    })
    await expectStatus(rejected, 403, 'Reject an unauthenticated settings edit')

    for (const locale of locales) await save(locale, texts[locale])
    for (const locale of locales) {
      await visit(locale)
      await openWithKeyboard(locale, 'generated')
      const expected = texts[locale].generated.explanation
      await expect(panel(locale)).toHaveAccessibleDescription(
        locale === 'en' ? `${expected} ${texts.en.generated.additionalInformation}` : expected,
      )
      await closeWithKeyboard(locale)
    }

    await save('de', { generated: { explanation: '   ', additionalInformation: 'Nur zu Testzwecken.' } })
    await visit('de')
    await openWithKeyboard('de', 'generated')
    await expect(panel('de')).toHaveAccessibleDescription(`${defaults.de} Nur zu Testzwecken.`)
    await closeWithKeyboard('de')
    await save('en', { generated: { explanation: null, additionalInformation: null } })
    await visit('en')
    await openWithKeyboard('en', 'generated')
    await expect(panel('en')).toHaveAccessibleDescription(defaults.en)
    await closeWithKeyboard('en')

    const modified = await request.patch(mediaPath, { headers, data: { aiDisclosure: 'modified' } })
    await expectStatus(modified, 200, 'Set the image disclosure to modified')
    for (const locale of locales) {
      await visit(locale)
      await openWithKeyboard(locale, 'modified')
      await expect(panel(locale)).toHaveAccessibleDescription(texts[locale].modified.explanation)
      await closeWithKeyboard(locale)
    }

    const mobile = await browser.newContext({
      baseURL: origin,
      hasTouch: true,
      viewport: { width: 320, height: 812 },
      storageState: await page.context().storageState(),
    })
    try {
      const touchPage = await mobile.newPage()
      await touchPage.goto(`/posts/${slug}`)
      const button = touchPage.getByRole('button', { name: /Bildkennzeichnung/ })
      for (const width of [320, 375, 640, 768, 1024, 1280]) {
        const inline = width < 768
        const panel = touchPage.getByRole(inline ? 'region' : 'dialog', { name: /Bildkennzeichnung/ })
        await touchPage.setViewportSize({ width, height: width === 640 ? 360 : 812 })
        await button.scrollIntoViewIfNeeded()
        await expect(button).toBeInViewport({ ratio: 1 })
        await button.tap()
        await panel.scrollIntoViewIfNeeded()
        await expect(panel).toBeInViewport({ ratio: 1 })
        if (inline) await expect(panel).toContainText(texts.de.modified.explanation)
        else await expect(panel).toHaveAccessibleDescription(texts.de.modified.explanation)
        if (width === 375 || width === 1280) {
          await touchPage.screenshot({
            path: testInfo.outputPath(`localized-ai-disclosure-${width}.png`),
            animations: 'disabled',
          })
        }
        await button.tap()
        await expect(panel).toBeHidden()
      }
    } finally {
      await mobile.close()
    }
  } finally {
    for (const [locale, settings] of originalSettings) await save(locale, settings)
    const post = postPath ? await request.delete(postPath, { headers }) : undefined
    const mediaDeletion = await request.delete(mediaPath, { headers })
    if (post) expect(post.ok(), 'Clean up the synthetic Post').toBe(true)
    expect(mediaDeletion.ok(), 'Clean up the synthetic media').toBe(true)
  }
})
