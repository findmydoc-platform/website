import { expect, test } from '@playwright/test'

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
  const english = page.getByRole('banner').getByRole('link').and(page.locator('a[hreflang="en"][href="/en"]'))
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

    for (const width of [320, 375, 640, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: width < 640 ? 600 : 840 })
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
