import { expect, test, type Page } from '@playwright/test'

import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { setCookieConsent } from '../helpers/cookieConsent'
import { runPublicClinicFixture } from '../helpers/publicClinicFixture'

const getSearchParam = (page: Page, key: string) => new URL(page.url()).searchParams.get(key)
const missingListingMediaError =
  /Failed to load resource: the server responded with a status of 400 .*\/api\/clinicMedia\/file\//

async function waitForSearchParam(page: Page, key: string, value: string) {
  await expect.poll(() => getSearchParam(page, key)).toBe(value)
}

async function waitForMissingSearchParam(page: Page, key: string) {
  await expect.poll(() => new URL(page.url()).searchParams.has(key)).toBe(false)
}

async function openListingFilters(page: Page, path = '/listing-comparison') {
  await page.goto(path, { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('slider').first()).toBeVisible()
}

test.beforeEach(async ({ context }) => {
  await context.clearCookies()
  await setCookieConsent(context)
})

test('keyboard focus stays on the active filter when results update @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, { ignoredConsoleErrors: [missingListingMediaError] })
  const prefix = `e2e-clinic-listing-${Date.now()}`
  try {
    runPublicClinicFixture(['create', '--prefix', prefix])
    await page.setExtraHTTPHeaders({ 'Cache-Control': 'no-cache' })
    await openListingFilters(page, '/listing-comparison?sort=price-desc')
    const filters = page.locator('#listing-comparison-filters')
    const minimum = filters.getByRole('slider').first()
    await minimum.press('ArrowRight')
    await waitForSearchParam(page, 'priceMin', '500')
    await expect(minimum).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await waitForMissingSearchParam(page, 'priceMin')

    const city = filters.getByRole('checkbox', { name: `${prefix}-city` })
    await expect(city).toBeEnabled()
    await filters.getByText(`${prefix}-city (1)`, { exact: true }).click()
    await expect.poll(() => getSearchParam(page, 'city')).toBeTruthy()
    await expect(city).toBeChecked()
    await city.click()
    await waitForMissingSearchParam(page, 'city')
    await expect(city).not.toBeChecked()
    await city.press('Space')
    await expect.poll(() => getSearchParam(page, 'city')).toBeTruthy()
    await expect(city).toBeFocused()
    await expect(city).toBeChecked()
    await page.keyboard.press('Space')
    await waitForMissingSearchParam(page, 'city')

    const rating = filters.getByRole('button', { name: '4+ ★', exact: true })
    await rating.press('Space')
    await waitForSearchParam(page, 'ratingMin', '4')
    await expect(rating).toBeFocused()
    await filters.getByRole('button', { name: /^Medizinisches Fachgebiet/ }).press('Enter')
    const group = filters.getByRole('radiogroup', { name: 'Medizinisches Fachgebiet' })
    await group.getByRole('radio', { checked: true }).press('ArrowDown')
    await expect.poll(() => getSearchParam(page, 'specialty')).toBeTruthy()
    await expect(group.getByRole('radio', { checked: true })).toBeFocused()
    await expectNoBrowserIssues(issues)
  } finally {
    runPublicClinicFixture(['cleanup', '--prefix', prefix])
  }
})

test('listing filters preserve the selected specialty when rating changes @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [missingListingMediaError],
  })

  await openListingFilters(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  const breadcrumb = page.getByRole('navigation', { name: 'Brotkrümelnavigation' })
  await expect(breadcrumb.getByRole('link', { name: 'Startseite' })).toBeVisible()
  await expect(breadcrumb.locator('[aria-current=page]')).toHaveCount(1)

  const medicalSpecialtyToggle = page.getByRole('button', { name: /^Medizinisches Fachgebiet/ })
  await medicalSpecialtyToggle.click()
  await expect(medicalSpecialtyToggle).toHaveAttribute('aria-expanded', 'true')
  await page
    .getByRole('radiogroup', { name: 'Medizinisches Fachgebiet' })
    .getByText('Zahnmedizin', { exact: true })
    .click()
  await waitForSearchParam(page, 'specialty', '1')
  await expect(breadcrumb.getByRole('link', { name: 'Kliniken' })).toBeVisible()
  await expect(breadcrumb.getByText('Zahnmedizin')).toHaveAttribute('aria-current', 'page')

  const fourStarButton = page.getByRole('button', { name: '4+ ★' })
  await fourStarButton.click()

  await waitForSearchParam(page, 'ratingMin', '4')
  await waitForSearchParam(page, 'specialty', '1')
  await expect(fourStarButton).toHaveAttribute('aria-pressed', 'true')

  const allRatingsButton = page.getByRole('button', { name: 'Alle', exact: true })
  await allRatingsButton.click()

  await waitForMissingSearchParam(page, 'ratingMin')
  await waitForSearchParam(page, 'specialty', '1')
  await expect(allRatingsButton).toHaveAttribute('aria-pressed', 'true')
  await expectNoBrowserIssues(issues)
})

test('rating filter rehydrates from the URL across browser navigation @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [missingListingMediaError],
  })

  await page.goto('/listing-comparison?ratingMin=4.5', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  const ratingButton = page.getByRole('button', { name: '4,5+ ★' })
  const allRatingsButton = page.getByRole('button', { name: 'Alle', exact: true })

  await waitForSearchParam(page, 'ratingMin', '4.5')
  await expect(ratingButton).toHaveAttribute('aria-pressed', 'true')

  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForSearchParam(page, 'ratingMin', '4.5')
  await expect(ratingButton).toHaveAttribute('aria-pressed', 'true')

  await page.goto('/listing-comparison', { waitUntil: 'domcontentloaded' })
  await waitForMissingSearchParam(page, 'ratingMin')
  await expect(allRatingsButton).toHaveAttribute('aria-pressed', 'true')

  await page.goBack()

  await waitForSearchParam(page, 'ratingMin', '4.5')
  await expect(ratingButton).toHaveAttribute('aria-pressed', 'true')
  await expectNoBrowserIssues(issues)
})

test('clearing the specialty chip also clears any selected treatments from the URL @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [missingListingMediaError],
  })

  await openListingFilters(page, '/listing-comparison?specialty=2&treatment=101')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await waitForSearchParam(page, 'specialty', '2')
  await waitForSearchParam(page, 'treatment', '101')
  const chip = page.getByRole('region', { name: 'Klinikergebnisse' }).getByRole('button', { name: /entfernen/i })
  const label = (await chip.locator('span').first().innerText()).trim()
  await page.getByRole('button', { name: label }).click()

  await waitForMissingSearchParam(page, 'specialty')
  await waitForMissingSearchParam(page, 'treatment')
  await expectNoBrowserIssues(issues)
})

test('switching the listing language keeps the treatment search and result filters in both directions @smoke', async ({
  page,
}, testInfo) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [missingListingMediaError],
  })
  await openListingFilters(page)

  const header = page.getByRole('banner')
  const results = (locale: 'de' | 'en') =>
    page.getByRole('region', { name: locale === 'de' ? 'Klinikergebnisse' : 'Clinic results' })
  const rating = page.getByRole('button', { name: '4+ ★' })
  const locateSearch = (locale: 'de' | 'en') =>
    page.getByRole('textbox', { name: locale === 'de' ? 'Behandlungen suchen' : 'Search treatments' })
  const term = 'einzelzahn'

  await page.getByRole('button', { name: /^Medizinisches Fachgebiet/ }).click()
  await page
    .getByRole('radiogroup', { name: 'Medizinisches Fachgebiet' })
    .getByText('Zahnmedizin', { exact: true })
    .click()
  await waitForSearchParam(page, 'specialty', '1')
  await rating.click()
  await waitForSearchParam(page, 'ratingMin', '4')
  await page.getByRole('button', { name: /^Behandlungen/ }).click()
  await locateSearch('de').fill(term)
  await expect(page.getByRole('checkbox', { name: /Einzelzahnimplantat/ })).toBeVisible()
  await expect(locateSearch('de')).toHaveValue(term)
  const filteredClinics = await results('de').getByRole('heading', { level: 3 }).allTextContents()

  for (const [locale, fromLabel, targetLabel, pathname] of [
    ['en', 'Sprache', 'English', '/en/listing-comparison'],
    ['de', 'Language', 'Deutsch', '/listing-comparison'],
  ] as const) {
    const treatmentSearch = locateSearch(locale)
    await header.getByRole('button', { name: new RegExp(fromLabel) }).click()
    await page.getByRole('dialog', { name: fromLabel }).getByRole('link', { name: targetLabel }).click()
    await expect(page).toHaveURL((url) => url.pathname === pathname)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await waitForSearchParam(page, 'specialty', '1')
    await waitForSearchParam(page, 'ratingMin', '4')
    await expect(rating).toHaveAttribute('aria-pressed', 'true')
    await expect(treatmentSearch).toHaveValue(term)
    await expect(
      page.getByRole('checkbox', { name: locale === 'de' ? /Einzelzahnimplantat/ : /Single Dental Implant/ }),
    ).toBeVisible()
    if (filteredClinics.length > 0) {
      await expect(results(locale).getByRole('heading', { level: 3 })).toHaveText(filteredClinics)
    } else {
      await expect(results(locale).getByRole('heading', { level: 3 })).toHaveCount(0)
      await expect(results(locale).locator('[data-empty-results]')).toBeVisible()
    }
    await expect(results(locale).getByRole('status')).toBeVisible()
    await expect(page.getByRole('combobox', { name: locale === 'de' ? 'Sortieren' : 'Sort' })).toBeVisible()
    expect(page.url()).not.toContain(term)
    await expect(
      page
        .getByRole('navigation', { name: locale === 'de' ? 'Brotkrümelnavigation' : 'Breadcrumb' })
        .getByRole('link', { name: locale === 'de' ? 'Kliniken' : 'Clinics' }),
    ).toHaveAttribute('href', pathname)
    await treatmentSearch.scrollIntoViewIfNeeded()
    await page.screenshot({
      path: testInfo.outputPath(`listing-language-${locale}.png`),
      animations: 'disabled',
      style: 'nextjs-portal { display: none; }',
    })
  }

  await page.getByRole('button', { name: 'Behandlungssuche löschen' }).click()
  await expect(locateSearch('de')).toHaveValue('')
  await expect(locateSearch('de')).toBeFocused()

  await expectNoBrowserIssues(issues)
})

test('both comparison bases are discoverable and shared variants stay noindex @smoke', async ({ page, request }) => {
  const basePaths = { de: '/listing-comparison', en: '/en/listing-comparison' }
  for (const locale of ['de', 'en'] as const) {
    const base = basePaths[locale]
    const baseResponse = await page.goto(base)
    expect(baseResponse?.status()).toBe(200)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', new RegExp(`${base}$`))
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
      'content',
      locale === 'de' ? 'de_DE' : 'en_GB',
    )
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${base}$`))
    await expect(page.locator('link[rel="alternate"][hreflang="de"]')).toHaveAttribute('href', /\/listing-comparison$/)
    await expect(page.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
      'href',
      /\/en\/listing-comparison$/,
    )
    await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
      'href',
      /\/listing-comparison$/,
    )
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0)

    const variantResponse = await page.goto(`${base}?ratingMin=4&sort=rating-desc`)
    expect(variantResponse?.status()).toBe(200)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`${base}$`))
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await expect(page.getByRole('button', { name: '4+ ★' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('combobox', { name: locale === 'de' ? 'Sortieren' : 'Sort' }).click()
    await expect(
      page.getByRole('option', { name: locale === 'de' ? 'Beste Bewertung' : 'Highest rated' }),
    ).toHaveAttribute('data-state', 'checked')
    await page.keyboard.press('Escape')
  }

  const response = await request.get('/pages-sitemap.xml')
  expect(response.ok()).toBeTruthy()
  const sitemap = await response.text()
  for (const path of Object.values(basePaths)) {
    expect(sitemap).toContain(`${path}</loc>`)
    expect(sitemap).not.toContain(`${path}?`)
  }
})

test('comparison text and keyboard controls fit at 320 CSS pixels @smoke', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 760 })
  const issues = createBrowserIssueCollector(page, { ignoredConsoleErrors: [missingListingMediaError] })
  for (const [locale, path, specialty] of [
    ['de', '/listing-comparison', 'Medizinisches Fachgebiet'],
    ['en', '/en/listing-comparison', 'Medical Specialty'],
  ] as const) {
    await openListingFilters(page, `${path}?specialty=14&treatment=31`)
    const filters = page.locator('#listing-comparison-filters')
    const treatment = filters.getByRole('button', { name: /^(Behandlungen|Treatment)/ })
    await expect(treatment).toHaveAttribute('aria-expanded', 'false')
    await page.evaluate(() => document.fonts.ready)
    expect(await treatment.evaluate((button) => button.scrollWidth - button.clientWidth)).toBe(0)
    const clippedText = await treatment
      .locator('span:not([aria-hidden])')
      .evaluateAll((spans) =>
        spans.filter((span) => span.scrollWidth > span.clientWidth).map((span) => span.textContent),
      )
    expect(clippedText).toEqual([])
    await treatment.click()
    await expect(filters.getByRole('checkbox', { checked: true })).toBeVisible()
    await treatment.click()
    const buttons = filters.getByRole('button')
    const heights = await buttons.evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height))
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)
    const filter = page.getByRole('button', { name: new RegExp(`^${specialty}`) })
    await filter.focus()
    await expect(filter).toBeFocused()
    await filter.press('Enter')
    await expect(filter).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByRole('radiogroup', { name: specialty })).toBeVisible()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
    ).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath(`comparison-320-${locale}.png`),
      animations: 'disabled',
      style: 'nextjs-portal { display: none; }',
    })
  }
  await expectNoBrowserIssues(issues)
})

test('returning to the top with the filter jump focused keeps the home link clickable @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 420 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openListingFilters(page, '/en/listing-comparison')
  const home = page.getByRole('banner').locator('[data-site-home]')
  const jump = page.getByRole('button', { name: 'Jump to Filter' })
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await jump.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(jump).toBeFocused()
  await page.keyboard.press('Home')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await expect(home).toBeInViewport({ ratio: 1 })
  await expect(jump).toBeFocused()
  await expect(jump).toBeInViewport({ ratio: 1 })
  await home.click({ trial: true, timeout: 3000 })
  const maximum = page.getByRole('slider').last()
  await maximum.evaluate((slider) =>
    window.scrollBy({ top: slider.getBoundingClientRect().top - 32, behavior: 'instant' }),
  )
  await expect(jump).toBeFocused()
  await expect(jump).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() =>
      maximum.evaluate((slider) => {
        const rect = slider.getBoundingClientRect()
        return slider.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
      }),
    )
    .toBe(true)
  await page.mouse.wheel(0, await page.evaluate(() => -window.scrollY))
  await expect(home).toBeInViewport({ ratio: 1 })
  await expect(jump).toBeFocused()
  await expect(jump).toBeInViewport({ ratio: 1 })
  const destination = await home.evaluate((link: HTMLAnchorElement) => link.href)
  await home.click({ timeout: 3000 })
  await expect(page).toHaveURL(destination)
})

test('the desktop filter jump places keyboard focus before the filter controls @smoke', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 420 })
  await openListingFilters(page, '/en/listing-comparison')
  const filters = page.locator('#listing-comparison-filters')
  await expect(filters).toBeVisible()
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(filters).not.toBeInViewport()
  const jump = page.getByRole('button', { name: 'Jump to Filter' })
  await expect(jump).toBeVisible()
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
  await page.getByRole('banner').getByRole('link').first().click({ trial: true, timeout: 3000 })
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await expect(jump).toBeVisible()
  const visibleOnFocus = await filters.evaluateHandle((target) => {
    const observation = { visible: false }
    target.addEventListener(
      'focus',
      () => {
        const bounds = target.getBoundingClientRect()
        observation.visible = bounds.top >= 0 && bounds.top < window.innerHeight
      },
      { once: true },
    )
    return observation
  })
  await jump.focus()
  await page.keyboard.press('Enter')
  expect(await visibleOnFocus.jsonValue()).toEqual({ visible: true })
  await expect(filters).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(filters.getByRole('slider').first()).toBeFocused()
  await expect(jump).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath('comparison-filter-focus-1280x420.png'),
    animations: 'disabled',
    style: 'nextjs-portal { display: none; }',
  })
})

test('large text keeps the home specialty list and selection readable at 320px @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await page.addStyleTag({ content: 'html {font-size:200%!important}' })
  const specialty = page.getByRole('combobox', { name: 'Fachgebiet', exact: true })
  await specialty.press('Enter')
  const choices = page.getByRole('listbox')
  await expect(choices).toBeVisible()
  await expect
    .poll(() =>
      choices.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return rect.left >= 0 && rect.right <= window.innerWidth && el.scrollWidth <= el.clientWidth
      }),
    )
    .toBe(true)
  const value = 'Gesichtshaartransplantation'
  await choices.getByRole('option', { name: value }).click()
  const selected = specialty.getByText(value)
  await expect(selected).toBeVisible()
  expect(await selected.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
})

test('comparison headings and details fit at 320px with double text size @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await openListingFilters(page)
  await page.addStyleTag({ content: 'html {font-size:200%!important}' })
  const title = page.getByRole('heading', { level: 1 })
  const details = page.locator('section[aria-labelledby="trust-quality-title"]')
  const sectionHeading = details.getByRole('heading', { level: 2 })
  const items = details.getByRole('listitem')
  await page.evaluate(() => document.fonts.ready)
  await expect(title).toBeVisible()
  await expect(sectionHeading).toBeVisible()
  await expect(items.first()).toBeVisible()
  const content = title.or(sectionHeading).or(items)
  const overflow = await content.evaluateAll((elements) =>
    elements.map((element) => {
      const bounds = element.getBoundingClientRect()
      return Math.max(-bounds.left, bounds.right - window.innerWidth, element.scrollWidth - element.clientWidth)
    }),
  )
  expect(Math.max(...overflow)).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('End reveals the final sort option at double text size @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await openListingFilters(page)
  await page.addStyleTag({ content: 'html {font-size:200%!important}' })
  const sort = page.getByRole('combobox', { name: 'Sortieren' })
  await sort.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await sort.press('Enter')
  const last = page.getByRole('option').last()
  await page.keyboard.press('End')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(sort).toBeFocused()
})

test('cookie settings follow the listing and return focus when closed @smoke', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 })
  await openListingFilters(page)
  const settings = page.getByRole('button', { name: 'Cookie-Einstellungen' })
  await settings.scrollIntoViewIfNeeded()
  const filters = page.locator('#listing-comparison-filters')
  const [panel, button] = await Promise.all([filters.boundingBox(), settings.boundingBox()])
  expect(button!.y).toBeGreaterThan(panel!.y + panel!.height)
  await settings.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(settings).toBeFocused()
})

test('the initial sort label and specialty removal work before hydration @smoke', async ({ page, browser }) => {
  await openListingFilters(page, '/en/listing-comparison?specialty=14&treatment=31&sort=price-desc')
  await page.getByRole('combobox', { name: 'Sort' }).press('Enter')
  const selected = page.getByRole('option', { selected: true })
  await expect(selected).toBeVisible()
  const sortLabel = await selected.innerText()
  const initialPage = await browser.newPage({
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  })
  try {
    await initialPage.goto(page.url())
    const results = initialPage.getByRole('region', { name: 'Clinic results' })
    await expect(results.getByRole('combobox', { name: 'Sort' })).toHaveText(sortLabel)
    await results.getByRole('button', { name: /remove/i }).click()
    await expect(initialPage).toHaveURL(new URL('/en/listing-comparison?sort=price-desc', page.url()).href)
  } finally {
    await initialPage.close()
  }
})
