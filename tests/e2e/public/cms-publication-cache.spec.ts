import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { JSDOM } from 'jsdom'

import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'
import { buildRichText } from '../../fixtures/richText'
import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'

const origin = resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env })
const runtime = registerInquiryPreparationRuntime({
  origin,
  artifacts: 'output/playwright/cms-publication',
  clinicCount: 0,
  templateKind: 'empty',
})

test('warmed public Page and sitemap follow native locale publish, rename, and withdrawal', async ({ request }) => {
  const headers = await runtime.platformHeaders()
  const prefix = `cache-${randomUUID().slice(0, 8)}`
  const germanSlug = `${prefix}-original`
  const englishSlug = `${prefix}-translation`
  const renamedSlug = `${prefix}-renamed`
  const germanPath = `/${germanSlug}`
  const recognizedPath = `/en${germanPath}`
  const englishPath = `/en/${englishSlug}`
  const renamedPath = `/en/${renamedSlug}`
  const germanTitle = 'Synthetischer Seitentitel 884'
  const draftTitle = 'Synthetic unpublished title 274'
  const publishedTitle = 'Synthetic published title 630'
  const data = (title: string, slug: string) => ({
    title,
    slug,
    generateSlug: false,
    layout: [{ blockType: 'content', columns: [{ size: 'full', richText: buildRichText(title) }] }],
  })
  const published = await request.post('/api/pages?locale=de&draft=false', {
    headers,
    data: { ...data(germanTitle, germanSlug), _status: 'published' },
  })
  expect(published.ok()).toBeTruthy()
  const { doc } = await published.json()
  const englishEditor = `/api/pages/${doc.id}?locale=en&fallback-locale=null`
  const alternate = (html: string, language: string) => {
    const document = new JSDOM(html).window.document
    return document.querySelector(`link[rel="alternate"][hreflang="${language}"]`)?.getAttribute('href')
  }
  const read = (path: string) => request.get(path, { maxRedirects: 0 })
  const sitemap = async () => {
    const response = await read('/pages-sitemap.xml')
    expect(response.status()).toBe(200)
    return response.text()
  }
  const publishEnglish = async (slug: string) => {
    const response = await request.patch(`${englishEditor}&draft=false&publishSpecificLocale=en`, {
      headers,
      data: { ...data(publishedTitle, slug), _status: 'published' },
    })
    expect(response.ok()).toBeTruthy()
  }

  const saveDraft = await request.patch(`${englishEditor}&draft=true`, {
    headers,
    data: { ...data(draftTitle, englishSlug), _status: 'draft' },
  })
  expect(saveDraft.ok()).toBeTruthy()

  for (let visit = 0; visit < 2; visit += 1) {
    const german = await read(germanPath)
    expect(german.status()).toBe(200)
    const html = await german.text()
    expect(html).toContain(germanTitle)
    expect(alternate(html, 'en')).toBeUndefined()
    const notice = await read(recognizedPath)
    expect(notice.status()).toBe(200)
    expect(notice.headers()['x-robots-tag']).toContain('noindex')
    expect(await notice.text()).not.toContain(draftTitle)
    const xml = await sitemap()
    expect(xml).toContain(`<loc>${origin}${germanPath}</loc>`)
    expect(xml).not.toContain(englishPath)
  }

  await publishEnglish(englishSlug)
  await expect.poll(async () => (await sitemap()).includes(englishPath)).toBe(true)
  const english = await read(englishPath)
  expect(english.status()).toBe(200)
  expect(await english.text()).toContain(publishedTitle)
  expect(alternate(await english.text(), 'de')).toBe(`${origin}${germanPath}`)
  expect(alternate(await (await read(germanPath)).text(), 'en')).toBe(`${origin}${englishPath}`)

  await publishEnglish(renamedSlug)
  await expect.poll(async () => (await sitemap()).includes(renamedPath)).toBe(true)
  expect(await sitemap()).not.toContain(englishPath)
  const previous = await read(englishPath)
  expect(previous.status()).toBe(301)
  expect(new URL(previous.headers().location!, origin).href).toBe(`${origin}${renamedPath}`)
  expect(await (await read(renamedPath)).text()).toContain(publishedTitle)

  const withdrawal = await request.patch(`${englishEditor}&draft=false`, {
    headers,
    data: { _status: 'draft' },
  })
  expect(withdrawal.ok()).toBeTruthy()
  await expect.poll(async () => (await sitemap()).includes(renamedPath)).toBe(false)
  expect(await sitemap()).toContain(`<loc>${origin}${germanPath}</loc>`)
  const withdrawn = await read(renamedPath)
  expect(withdrawn.status()).toBe(200)
  expect(withdrawn.headers()['x-robots-tag']).toContain('noindex')
  expect(await withdrawn.text()).not.toContain(publishedTitle)
  expect(alternate(await (await read(germanPath)).text(), 'en')).toBeUndefined()
})
