import { expect, test, type Locator, type Page } from '@playwright/test'

import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { setCookieConsent } from '../helpers/cookieConsent'

const scenario = process.env.E2E_FULL_HOME_SCENARIO
const germanHome = '/'
const englishHome = '/en'

const variants = [
  {
    locale: 'de',
    href: germanHome,
    destination: '/listing-comparison',
    specialty: 'Fachgebiet',
    implantOption: 'Zahnimplantate',
    location: 'Ort',
    submit: 'Kliniken finden',
    languageSwitcher: /Sprache/,
    alternateName: 'English',
    alternate: englishHome,
    categoryTabs: 'Nach Fachgebiet filtern',
  },
  {
    locale: 'en',
    href: englishHome,
    destination: '/en/listing-comparison',
    specialty: 'Specialty',
    implantOption: 'Dental Implants',
    location: 'Location',
    submit: 'Find clinics',
    languageSwitcher: /Language/,
    alternateName: 'Deutsch',
    alternate: germanHome,
    categoryTabs: 'Filter by specialty',
  },
] as const

async function expectHeadingFits(heading: Locator, maxLines: number) {
  const { lines, overflowX, clipped, width } = await heading.evaluate(async (element) => {
    await document.fonts.ready
    const style = getComputedStyle(element)
    return {
      lines: Math.round(element.scrollHeight / Number.parseFloat(style.lineHeight)),
      overflowX: element.scrollWidth - element.clientWidth,
      clipped: element.scrollHeight > element.clientHeight && style.overflowY !== 'visible',
      width: window.innerWidth,
    }
  })
  const lineCount = expect(lines, `Heading lines at ${width}px`)
  if (width >= 1024) lineCount.toBe(maxLines)
  else lineCount.toBeLessThanOrEqual(maxLines)
  expect(overflowX, `Horizontal heading overflow at ${width}px`).toBeLessThanOrEqual(1)
  expect(clipped, `Clipped heading at ${width}px`).toBe(false)
}

async function expectHeadingCanDouble(page: Page, heading: Locator) {
  const fontSize = async (width: number) => {
    await page.setViewportSize({ width, height: 800 })
    return heading.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))
  }
  const desktopWidth = 1600
  const maximumZoom = 5
  const desktopSize = await fontSize(desktopWidth)
  const zoomedSize = await fontSize(desktopWidth / maximumZoom)
  expect(zoomedSize * maximumZoom).toBeGreaterThanOrEqual(desktopSize * 2)
}

test('the German Holding home keeps contact visible and reachable by keyboard @smoke', async ({ context, page }) => {
  test.skip(process.env.PUBLIC_SITE_FALLBACK_MODE !== 'holding', 'Requires the Holding home')
  await setCookieConsent(context)
  await page.goto(germanHome)
  const heading = page.getByRole('heading', { level: 1 })
  const contact = page.getByRole('link').and(page.locator('[href="#contact"]'))
  await expect(heading).toBeVisible()
  await expectHeadingCanDouble(page, heading)

  for (const [width, height, maxLines] of [
    [320, 568, 3],
    [375, 700, 2],
    [1280, 800, 2],
  ] as const) {
    await page.setViewportSize({ width, height })
    await expectHeadingFits(heading, maxLines)
    await expect(contact).toBeInViewport({ ratio: 1 })
  }

  await contact.press('Enter')
  await expect(page).toHaveURL(/#contact$/)
  await page.keyboard.press('Tab')
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeFocused()
})

test('the Holding home plays one silent consultation clip at its original speed @smoke', async ({ context, page }) => {
  test.skip(process.env.PUBLIC_SITE_FALLBACK_MODE !== 'holding', 'Requires the Holding home')
  await setCookieConsent(context)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const requestedVideos = new Set<string>()
  page.on('request', (request) => {
    if (request.resourceType() === 'media') requestedVideos.add(request.url())
  })
  await page.goto(germanHome)

  const video = page.getByTestId('immersive-video-hero').locator('video')
  await expect(video).toHaveCount(1)
  await expect.poll(() => video.evaluate((clip: HTMLVideoElement) => clip.currentTime)).toBeGreaterThan(0)
  const playback = await video.evaluate((clip: HTMLVideoElement) => ({
    duration: clip.duration,
    loop: clip.loop,
    muted: clip.muted,
    rate: clip.playbackRate,
    source: clip.currentSrc,
    supportsAv1: Boolean(clip.canPlayType('video/mp4; codecs="av01.0.05M.08"')),
  }))
  expect(playback).toMatchObject({ duration: 15, loop: true, muted: true, rate: 1 })
  expect(playback.source).toMatch(playback.supportsAv1 ? /consultation-av1\.mp4$/ : /consultation\.mp4$/)
  await video.evaluate((clip: HTMLVideoElement) => {
    clip.currentTime = clip.duration - 1
  })
  await expect
    .poll(
      () =>
        video.evaluate((clip: HTMLVideoElement) => {
          const opacity = Number(getComputedStyle(clip).opacity)
          return clip.currentTime > clip.duration - 1 && opacity > 0 && opacity < 1
        }),
      { intervals: [40], message: 'Video blends into the still before the loop restarts' },
    )
    .toBe(true)
  await expect
    .poll(() =>
      video.evaluate((clip: HTMLVideoElement) =>
        clip.currentTime < 3 && !clip.paused ? Number(getComputedStyle(clip).opacity) : 0,
      ),
    )
    .toBe(1)
  expect([...requestedVideos]).toEqual([playback.source])
})

test('the Holding home plays H.264 when AV1 cannot load @smoke', async ({ context, page }) => {
  test.skip(process.env.PUBLIC_SITE_FALLBACK_MODE !== 'holding', 'Requires the Holding home')
  const supportsH264 = await page.evaluate(() =>
    document.createElement('video').canPlayType('video/mp4; codecs="avc1.640032"'),
  )
  test.skip(!supportsH264, 'Requires H.264 playback')
  await setCookieConsent(context)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.route('**/consultation-av1.mp4', (route) => route.abort('failed'))
  await page.goto(germanHome)

  const video = page.getByTestId('immersive-video-hero').locator('video')
  await expect(video).toHaveCount(1)
  await expect.poll(() => video.evaluate((clip: HTMLVideoElement) => clip.currentTime)).toBeGreaterThan(0)
  await expect(video).toHaveJSProperty('currentSrc', new URL('/images/holding-page/consultation.mp4', page.url()).href)
})

test('the Holding home loads only the still for reduced motion @smoke', async ({ context, page }) => {
  test.skip(process.env.PUBLIC_SITE_FALLBACK_MODE !== 'holding', 'Requires the Holding home')
  await setCookieConsent(context)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const media: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'media') media.push(request.url())
  })
  await page.goto(germanHome)

  const hero = page.getByTestId('immersive-video-hero')
  const still = hero.locator('img[alt=""]')
  await expect(still).toBeVisible()
  await still.evaluate((image: HTMLImageElement) => image.decode())
  await expect(hero.locator('video')).toHaveCount(0)
  expect(media).toEqual([])

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const video = hero.locator('video')
  await expect.poll(() => video.evaluate((clip: HTMLVideoElement) => clip.currentTime)).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(video).toHaveCount(0)
  await expect(still).toBeVisible()
})

test('the Holding home shows a decorative image when video playback is blocked @smoke', async ({ context, page }) => {
  test.skip(process.env.PUBLIC_SITE_FALLBACK_MODE !== 'holding', 'Requires the Holding home')
  await setCookieConsent(context)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => {
      performance.mark('blocked-playback')
      return Promise.reject(new DOMException('Playback blocked', 'NotAllowedError'))
    }
  })
  await page.goto(germanHome)
  await page.waitForFunction(() => performance.getEntriesByName('blocked-playback').length > 0)

  const hero = page.getByTestId('immersive-video-hero')
  const background = hero.locator('img[alt=""]')
  await expect(background).toBeVisible()
  await background.evaluate((image: HTMLImageElement) => image.decode())
  await expect(hero.locator('video')).toHaveCount(0)
  await expect(hero.getByRole('heading', { level: 1 })).toBeVisible()
})

test('the baseline English home is reachable from the German home @smoke', async ({ context, page, request }) => {
  test.skip(
    scenario === 'german-only' ||
      process.env.PUBLIC_SITE_FALLBACK_MODE === 'holding' ||
      process.env.E2E_RUNTIME_POLICY === 'temporary-landing',
    'Requires the bilingual Full baseline',
  )
  await setCookieConsent(context)
  const response = await page.goto(germanHome)
  expect(response?.status()).toBe(200)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')

  const languageSwitch = page.getByRole('banner').getByRole('button', { name: variants[0].languageSwitcher })
  await languageSwitch.press('Enter')
  const english = page.getByRole('link').and(page.locator('a[hreflang="en"][href="/en"]'))
  await expect(english).toBeVisible()
  const destination = new URL(englishHome, page.url()).href
  await Promise.all([page.waitForURL(destination, { waitUntil: 'commit' }), english.press('Enter')])

  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', destination)
  for (const [alias, canonical] of [
    ['/home', germanHome],
    ['/en/home', englishHome],
  ] as const) {
    const redirect = await request.get(alias, { maxRedirects: 0 })
    expect(redirect.status()).toBe(308)
    const location = redirect.headers().location
    expect(location).toBeDefined()
    expect(new URL(location!, destination).pathname).toBe(canonical)
  }

  const content = page.locator('main > article[lang="en"]')
  await expect(content.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(content.getByRole('combobox', { name: variants[1].specialty, exact: true })).toBeVisible()
  await expect(content.getByRole('button', { name: variants[1].submit, exact: true })).toBeVisible()
})

test('an unpublished English home stays out of search and links back to German @full-home', async ({
  context,
  page,
  request,
}, testInfo) => {
  test.skip(scenario !== 'german-only', 'Requires a Full site with an unpublished English home')
  await setCookieConsent(context)
  await page.setViewportSize({ width: 375, height: 420 })

  const response = await page.goto(englishHome)
  expect(response?.status()).toBe(200)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/)
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveCount(0)
  const source = page.getByRole('main').getByRole('link').and(page.locator('a[href="/"][hreflang="de"]'))
  await expect(source).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('full-home-english-unavailable.png') })
  await source.click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveCount(0)
  const sitemap = await request.get('/pages-sitemap.xml')
  expect(sitemap.status()).toBe(200)
  expect(await sitemap.text()).not.toMatch(/\/en<\/loc>/)
})

test('cookie settings leave the location selector usable on a narrow Full home @full-home', async ({
  context,
  page,
}) => {
  test.skip(scenario !== 'bilingual', 'Requires the Full home with clinic search')
  await setCookieConsent(context)
  await page.setViewportSize({ width: 320, height: 600 })
  await page.goto(germanHome)

  const settings = page.getByRole('button', { name: 'Cookie-Einstellungen', exact: true })
  const location = page.getByRole('combobox', { name: 'Ort', exact: true })
  await expect(settings).toBeEnabled()
  await expect(location).toBeInViewport()
  const point = await location.evaluate(async (field) => {
    await document.fonts.ready
    const { right, top, height } = field.getBoundingClientRect()
    return { x: right - 8, y: top + height / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await expect(page.getByRole('dialog').getByRole('combobox')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(location).toBeFocused()

  await settings.click()
  await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(settings).toBeFocused()
})

for (const variant of variants) {
  test(`${variant.locale} Full home keeps filters when starting a comparison @full-home`, async ({
    context,
    page,
    request,
  }, testInfo) => {
    test.skip(scenario !== 'bilingual', 'Requires both Full home renditions and the bilingual taxonomy baseline')
    test.setTimeout(120_000)
    await setCookieConsent(context)
    const issues = createBrowserIssueCollector(page)

    const response = await page.goto(variant.href, { waitUntil: 'domcontentloaded' })
    expect(response?.status()).toBe(200)
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale)
    const url = new URL(page.url())
    await expect
      .poll(() => page.locator('link[rel="canonical"]').evaluate((link: HTMLLinkElement) => link.href))
      .toBe(url.href)
    for (const [locale, path] of [
      ['de', germanHome],
      ['en', englishHome],
      ['x-default', germanHome],
    ] as const) {
      await expect
        .poll(() =>
          page.locator(`link[rel="alternate"][hreflang="${locale}"]`).evaluate((link: HTMLLinkElement) => link.href),
        )
        .toBe(new URL(path, url).href)
    }

    const content = page.locator(`main > article[lang="${variant.locale}"]`)
    const specialty = content.getByRole('combobox', { name: variant.specialty, exact: true })
    const location = content.getByRole('combobox', { name: variant.location, exact: true })
    const submit = content.getByRole('button', { name: variant.submit, exact: true })
    const heading = content.getByRole('heading', { level: 1 })
    await expectHeadingCanDouble(page, heading)

    for (const width of [320, 375, 640, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: width < 640 ? 600 : 840 })
      await expectHeadingFits(heading, width < 1024 ? 3 : 2)
      await expect(specialty).toBeVisible()
      await expect(submit).toBeVisible()
      await expect
        .poll(async () => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width)
      await page.screenshot({ path: testInfo.outputPath(`full-home-${variant.locale}-${width}.png`) })
    }

    await page.setViewportSize({ width: 375, height: 420 })
    const language = page.getByRole('banner').getByRole('button', { name: variant.languageSwitcher })
    await language.focus()
    await language.press('Enter')
    const alternate = page.getByRole('link', { name: variant.alternateName, exact: true })
    await expect(alternate).toHaveAttribute('href', variant.alternate)
    await alternate.press('Enter')
    await expect.poll(() => new URL(page.url()).pathname).toBe(variant.alternate)
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale === 'de' ? 'en' : 'de')
    await page.goBack()
    await expect(specialty).toBeVisible()

    const tabs = content.getByRole('tablist', { name: variant.categoryTabs })
    const tab = tabs.getByRole('tab', { selected: true })
    await tab.focus()
    await tab.press('ArrowRight')
    await expect(tabs.getByRole('tab', { selected: true })).toBeFocused()

    await specialty.focus()
    await specialty.press('Enter')
    const specialtySearch = page.getByRole('dialog').getByRole('combobox')
    await expect(specialtySearch).toBeFocused()
    await specialtySearch.press('Escape')
    await expect(specialty).toBeFocused()
    await specialty.press('Enter')

    const choices = page.getByRole('listbox')
    await expect
      .poll(() =>
        choices.evaluate((list) => {
          const { top, bottom } = list.getBoundingClientRect()
          return top >= 0 && bottom <= window.innerHeight
        }),
      )
      .toBe(true)
    await page.screenshot({ path: testInfo.outputPath(`full-home-${variant.locale}-375x420-specialty.png`) })
    const implant = page.getByRole('option', { name: variant.implantOption, exact: true })
    await expect(implant).toBeVisible()
    const specialtyId = await implant.getAttribute('data-value')
    expect(specialtyId).toMatch(/^\d+$/)
    await implant.click({ timeout: 10_000 })
    await expect(specialty).toContainText(variant.implantOption)

    await location.click()
    const city = page.getByRole('option', { name: 'Istanbul', exact: true })
    const cityId = await city.getAttribute('data-value')
    expect(cityId).toMatch(/^\d+$/)
    await city.click()
    await content.getByRole('spinbutton', { name: 'Budget (EUR)' }).fill('3000')
    await submit.click()

    await expect.poll(() => new URL(page.url()).pathname).toBe(variant.destination)
    await expect
      .poll(() => Object.fromEntries(new URL(page.url()).searchParams))
      .toMatchObject({
        specialty: specialtyId,
        location: cityId,
        budget: '3000',
      })
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale)
    expect(await (await request.get('/pages-sitemap.xml')).text()).toContain(`${url.href}</loc>`)
    await expectNoBrowserIssues(issues)
  })
}

test('German Full home keeps the long category destination reachable at narrow widths @full-home', async ({
  page,
  context,
}, testInfo) => {
  test.skip(
    scenario !== 'bilingual' && scenario !== 'german-only',
    'Requires the German Full home and taxonomy baseline',
  )
  await setCookieConsent(context)
  await page.goto(germanHome)
  const tab = page.getByRole('tab', { name: 'Haarwiederherstellung', exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  const category = (await tab.getAttribute('id'))?.split('-').at(-1)
  expect(category).toMatch(/^\d+$/)
  const cta = page.locator(`a[href="/listing-comparison?specialty=${category}"]`)
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 600 })
    await cta.scrollIntoViewIfNeeded()
    await expect(cta).toBeInViewport()
    expect(
      await cta.evaluate((link) => {
        const outer = link.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(link)
        return (
          outer.height >= 44 &&
          outer.left >= 0 &&
          outer.right <= window.innerWidth &&
          Array.from(range.getClientRects()).every(
            (part) => part.left >= outer.left - 1 && part.right <= outer.right + 1 && part.bottom <= outer.bottom + 1,
          )
        )
      }),
    ).toBe(true)
    await cta.screenshot({ path: testInfo.outputPath(`full-home-category-cta-${width}.png`) })
  }
  await cta.click()
  await expect(page).toHaveURL(`/listing-comparison?specialty=${category}`)
})
