import { expect, test } from '@playwright/test'

import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { setCookieConsent } from '../helpers/cookieConsent'
import { runPublicClinicFixture } from '../helpers/publicClinicFixture'

type InquiryLookup = {
  found: boolean
  clinic?: number | string | null
  doctor?: number | string | null
  treatment?: number | string | null
  status?: string
  email?: string
  createdAt?: string
  count: number
  totalClinicCount: number
}

function readInquiry(prefix: string, email: string): InquiryLookup {
  const output = runPublicClinicFixture(['read-inquiry', '--prefix', prefix, '--email', email])
  const lines = output.trim().split('\n').filter(Boolean)
  const lastLine = lines.at(-1)

  if (!lastLine) {
    throw new Error('Inquiry lookup did not return output.')
  }

  return JSON.parse(lastLine) as InquiryLookup
}

test.describe('public clinic interactions', () => {
  test.describe.configure({ mode: 'serial' })

  const slugPrefix = `e2e-clinic-map-${Date.now()}`
  let clinicSlug = ''

  test.beforeAll(async () => {
    const output = runPublicClinicFixture(['create', '--prefix', slugPrefix])
    const lines = output.trim().split('\n').filter(Boolean)
    const lastLine = lines.at(-1)

    if (!lastLine) {
      throw new Error('Fixture creation did not return a clinic slug.')
    }

    clinicSlug = (JSON.parse(lastLine) as { slug?: string }).slug ?? ''

    if (!clinicSlug) {
      throw new Error('Fixture creation returned an empty clinic slug.')
    }
  })

  test.afterAll(async () => {
    runPublicClinicFixture(['cleanup', '--prefix', slugPrefix])
  })

  test('opens the expanded map as an accessible dialog and restores focus on close @smoke', async ({
    page,
    context,
  }, testInfo) => {
    const issues = createBrowserIssueCollector(page, {
      ignoredConsoleErrors: [
        /Failed to load resource: the server responded with a status of 404 .*openstreetmap\.org\//,
      ],
    })

    await context.clearCookies()
    await setCookieConsent(context, { functional: true })

    await page.goto(`/en/clinics/${clinicSlug}`, { waitUntil: 'domcontentloaded' })
    await page.waitForLoadState('networkidle')
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' })
    await expect(breadcrumb.getByRole('link', { name: 'Home' })).toBeVisible()
    await expect(breadcrumb.getByRole('link', { name: 'Clinics' })).toBeVisible()
    await expect(breadcrumb.locator('[aria-current="page"]')).toBeVisible()

    const previewMap = page.getByTitle(/Map preview of/)
    await expect(previewMap).toBeVisible()
    await expect(previewMap).toHaveAttribute('src', /^https:\/\/www\.openstreetmap\.org\//)
    await expect(previewMap).toHaveCSS('pointer-events', 'none')
    await expect(page.getByRole('link', { name: 'View map in OpenStreetMap' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Directions' })).toHaveCount(0)
    await page.getByRole('region', { name: 'Clinic Location' }).screenshot({
      path: testInfo.outputPath('clinic-location-overview-en.png'),
    })

    const expandMapButton = page.getByRole('region', { name: /^Map of/ }).getByRole('button', { name: 'View location' })
    await expandMapButton.click()

    const dialog = page.getByRole('dialog', { name: /^Location of/ })
    const interactiveMap = dialog.getByTitle(/Interactive map of/)

    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('link', { name: 'View map in OpenStreetMap' })).toBeVisible()
    await expect(dialog.getByRole('link', { name: 'Directions' })).toBeVisible()
    await expect(interactiveMap).toBeVisible()
    await expect(interactiveMap).toHaveAttribute('tabindex', '-1')
    await expect(interactiveMap).toHaveCSS('pointer-events', 'auto')
    await page.keyboard.press('Escape')

    await expect(page.getByRole('dialog', { name: /^Location of/ })).not.toBeVisible()
    await expect(expandMapButton).toBeFocused()
    await expectNoBrowserIssues(issues)
  })

  test('hides OpenStreetMap controls when functional consent is rejected @smoke', async ({ page, context }) => {
    const issues = createBrowserIssueCollector(page)

    await context.clearCookies()
    await setCookieConsent(context)

    await page.goto(`/en/clinics/${clinicSlug}`, { waitUntil: 'domcontentloaded' })
    await page.waitForLoadState('networkidle')

    await expect(page.locator('iframe[src*="openstreetmap.org"]')).toHaveCount(0)
    await expect(page.getByRole('region', { name: /^Map of/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Directions' })).not.toBeVisible()
    await expectNoBrowserIssues(issues)
  })

  test('keeps the mobile inquiry and cookie settings controls separately reachable @smoke', async ({
    page,
    context,
  }) => {
    await setCookieConsent(context)

    for (const width of [320, 375, 640]) {
      await page.setViewportSize({ width, height: width === 640 ? 390 : 640 })
      await page.goto(`/en/clinics/${clinicSlug}`)

      const rail = page.getByRole('region', { name: 'Inquiry summary' })
      const inquiry = rail.getByRole('button', { name: 'Make an inquiry' })
      const cookieSettings = page.getByRole('button', { name: 'Cookie settings', exact: true })
      await cookieSettings.focus()
      await expect
        .poll(async () => {
          const [inquiryBounds, cookieBounds] = await Promise.all([inquiry.boundingBox(), cookieSettings.boundingBox()])
          return Boolean(inquiryBounds && cookieBounds && inquiryBounds.x + inquiryBounds.width <= cookieBounds.x)
        })
        .toBe(true)

      await cookieSettings.click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(cookieSettings).toBeFocused()

      await inquiry.click()
      await expect(rail).toHaveCount(0)
      await expect(page.locator('#clinic-inquiry').getByRole('heading')).toBeFocused()
      await expect(cookieSettings).toBeVisible()
    }
  })

  test('saves authorized clinic inquiries without delivering them before account completion @smoke', async ({
    page,
    context,
  }) => {
    const issues = createBrowserIssueCollector(page, {
      ignoredConsoleErrors: [
        /Failed to load resource: the server responded with a status of 404 .*openstreetmap\.org\//,
      ],
    })
    const email = `${slugPrefix}-contact@example.com`
    const secondEmail = `${slugPrefix}-contact-second@example.com`

    await context.clearCookies()
    await setCookieConsent(context, { functional: true })

    await page.goto(`/en/clinics/${clinicSlug}`, { waitUntil: 'domcontentloaded' })
    await page.waitForLoadState('networkidle')

    await page.getByRole('combobox', { name: 'Doctor', exact: true }).click()
    await page.getByRole('listbox').getByRole('option').first().click()
    await expect(page.getByRole('combobox', { name: 'Doctor', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await page.getByLabel('First Name').fill(slugPrefix)
    await page.getByLabel('Last Name').fill('Patient')
    await page.getByLabel('Phone Number').fill('+49 30 123456')
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
    await page.getByLabel('How soon are you considering treatment?').selectOption('within_two_weeks')
    await page.getByLabel('When should we contact you?').selectOption('morning')
    await page.getByLabel('Message').fill('Please contact me about this clinic.')
    await page.getByLabel(/I agree that findmydoc may process/i).check()

    await page.getByRole('button', { name: 'Continue with inquiry' }).click()

    await expect(page.getByRole('status').getByRole('link', { name: 'Continue account creation' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Inquiry saved, not sent' })).toBeDisabled()

    expect(readInquiry(slugPrefix, email)).toMatchObject({ found: false, count: 0, totalClinicCount: 0 })

    const requestCounts = new Map([
      [email, 0],
      [secondEmail, 0],
    ])
    page.on('request', (request) => {
      const pathname = new URL(request.url()).pathname
      if (
        request.method() !== 'POST' ||
        (pathname !== '/api/patient/inquiry-preparations' && pathname !== '/api/patient/inquiries')
      )
        return

      const address = request.postDataJSON().email
      const count = requestCounts.get(address)
      if (count !== undefined) requestCounts.set(address, count + 1)
    })

    await page.locator('form[aria-label="Clinic appointment request"]').evaluate((form: HTMLFormElement) => {
      form.requestSubmit()
    })

    await expect
      .poll(() => readInquiry(slugPrefix, email))
      .toMatchObject({
        found: false,
        count: 0,
        totalClinicCount: 0,
      })

    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(secondEmail)
    await expect(page.getByRole('button', { name: 'Continue with inquiry' })).toBeEnabled()
    const secondSubmission = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/patient/inquiry-preparations' &&
        response.request().method() === 'POST' &&
        response.request().postDataJSON().email === secondEmail,
    )
    await page.getByRole('button', { name: 'Continue with inquiry' }).click()
    expect((await secondSubmission).ok()).toBe(true)

    await expect(page.getByRole('status').getByRole('link', { name: 'Continue account creation' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Inquiry saved, not sent' })).toBeDisabled()

    expect(Object.fromEntries(requestCounts)).toEqual({ [email]: 0, [secondEmail]: 1 })
    expect(readInquiry(slugPrefix, email)).toMatchObject({ found: false, count: 0, totalClinicCount: 0 })
    expect(readInquiry(slugPrefix, secondEmail)).toMatchObject({ found: false, count: 0, totalClinicCount: 0 })

    await expectNoBrowserIssues(issues)
  })
})

test('previews four specialties and opens every public offer in the directory @smoke', async ({
  page,
  context,
}, testInfo) => {
  test.setTimeout(120_000)
  const issues = createBrowserIssueCollector(page)
  const prefix = `e2e-clinic-overview-${Date.now()}-shortlist`
  await setCookieConsent(context)
  try {
    const output = runPublicClinicFixture(['create', '--prefix', prefix, '--overview', 'shortlist'])
    const { slug } = JSON.parse(output.trim().split('\n').at(-1) ?? '{}') as { slug?: string }
    if (!slug) throw new Error('Missing clinic fixture slug for the treatment preview')
    for (const locale of ['de', 'en'] as const) {
      const german = locale === 'de'
      const browse = german ? 'Alle 5 Behandlungen ansehen' : 'View all 5 treatments'
      const extra = german ? 'Bisskorrektur' : 'Braces adjustment'
      const expected = german
        ? ['Alignerberatung', 'Computergestützte Kronenanpassung', 'Erweiterte Augenuntersuchung', 'Hautkrebsvorsorge']
        : ['Aligner consultation', 'Crown fitting', 'Eye examination', 'Skin assessment']
      await page.goto(`${german ? '' : '/en'}/clinics/${slug}`)
      const preview = page
        .getByRole('tabpanel')
        .locator('section')
        .filter({ has: page.getByRole('button', { name: browse }) })
      const viewAll = preview.getByRole('button', { name: browse })
      for (const [width, height] of [
        [320, 568],
        [375, 812],
        [640, 390],
        [768, 1024],
        [1024, 768],
        [1280, 900],
      ] as const) {
        await page.setViewportSize({ width, height })
        await expect(preview.getByRole('article')).toHaveCount(4)
        await expect(preview.getByRole('article')).toContainText(expected)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await preview.evaluate((section) => section.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await page.screenshot({
          caret: 'initial',
          path: testInfo.outputPath(`clinic-shortlist-${locale}-${width}.png`),
          style: 'nextjs-portal { visibility: hidden }',
        })
        await viewAll.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }))
        await expect(viewAll).toBeInViewport({ ratio: 1 })
        if (width < 768) await viewAll.click()
        else await viewAll.press('Enter')
        const directory = page.getByRole('dialog')
        await expect(directory.getByRole('article')).toHaveCount(5)
        for (const name of [...expected, extra]) {
          await expect(directory.getByRole('button', { name, exact: true })).toBeVisible()
        }
        const extraOffer = directory.getByRole('button', { name: extra, exact: true })
        await extraOffer.press('Enter')
        await expect(page.getByRole('dialog', { name: extra })).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(viewAll).toBeFocused()
      }
    }
    await expectNoBrowserIssues(issues)
  } finally {
    runPublicClinicFixture(['cleanup', '--prefix', prefix])
  }
})

test.describe('published clinic overview languages', () => {
  const prefix = `e2e-clinic-overview-${Date.now()}`
  const fixtureSlugs = new Map<string, string>()

  test.beforeAll(() => {
    for (const variant of ['complete', 'sparse', 'unpublished']) {
      const output = runPublicClinicFixture(['create', '--prefix', `${prefix}-${variant}`, '--overview', variant])
      const result = JSON.parse(output.trim().split('\n').at(-1) ?? '{}') as { slug?: string }
      if (!result.slug) throw new Error(`Missing clinic fixture slug for ${variant}`)
      fixtureSlugs.set(variant, result.slug)
    }
  })

  test.afterAll(() => {
    runPublicClinicFixture(['cleanup', '--prefix', prefix])
  })

  test('keeps published arrival and language support separate without map consent @smoke', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000)
    const issues = createBrowserIssueCollector(page)
    await setCookieConsent(context)
    const dialog = page.getByRole('dialog')
    for (const [locale, prefix, location, languages] of [
      ['de', '', 'Standort ansehen', /^Sprachen /],
      ['en', '/en', 'View location', /^Languages /],
    ] as const) {
      const travel = page
        .getByRole('region', { name: locale === 'de' ? 'Standort der Klinik' : 'Clinic Location' })
        .getByRole('button', { name: location })
      await page.goto(`${prefix}/clinics/${fixtureSlugs.get('sparse')}`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(travel).toHaveCount(0)
      await page.goto(`${prefix}/clinics/${fixtureSlugs.get('complete')}`)
      for (const width of [320, 375, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: width === 640 ? 375 : 812 })
        const support = page.getByRole('button', { name: languages }).last()
        for (const [panel, trigger] of [
          ['arrival', travel],
          ['support', support],
        ] as const) {
          await expect(trigger).toBeVisible()
          await trigger.press('Enter')
          await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused()
          const details = dialog.getByRole('definition')
          if (panel === 'arrival') {
            await expect(details).toHaveCount(3)
            await expect(details.nth(0)).toContainText('35')
            await expect(details.nth(1)).toHaveText('Book one day ahead')
            await expect(details.nth(2)).toHaveText('Use exit B')
            await expect(dialog.locator('iframe')).toHaveCount(0)
          } else {
            await expect(details).toHaveCount(5)
            await expect(details).toHaveText(
              locale === 'de'
                ? ['Englisch', 'Arabisch', 'Spanisch', 'Französisch', 'Ask at reception']
                : ['English', 'Arabic', 'Spanish', 'French', 'Ask at reception'],
            )
          }
          expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
          await page.screenshot({
            path: testInfo.outputPath(`clinic-${panel}-${locale}-${width}.png`),
            animations: 'disabled',
          })
          await details.last().scrollIntoViewIfNeeded()
          await expect(details.last()).toBeInViewport()
          await page.keyboard.press('Escape')
          await expect(trigger).toBeFocused()
        }
      }
    }
    await expectNoBrowserIssues(issues)
  })

  test('places published arrival below the mobile map and beside the desktop map @smoke', async ({
    page,
    context,
  }, testInfo) => {
    const issues = createBrowserIssueCollector(page)
    await page.route('https://www.openstreetmap.org/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<main>Map fixture</main>' }),
    )
    await setCookieConsent(context, { functional: true })
    await page.goto(`/en/clinics/${fixtureSlugs.get('complete')}`)
    const trigger = page.getByRole('region', { name: /^Map of/ }).getByRole('button', { name: 'View location' })
    const dialog = page.getByRole('dialog')
    const map = dialog.getByTitle(/Interactive map of/)
    const transfer = dialog.getByText('Book one day ahead')
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 812 })
      await trigger.press('Enter')
      await expect(map).toBeVisible()
      await expect(transfer).toBeVisible()
      const bounds = await map.boundingBox()
      const row = await transfer.boundingBox()
      if (!bounds || !row) throw new Error('Expected the map and transfer details in the location panel')
      if (width < 900) expect(row.y).toBeGreaterThanOrEqual(bounds.y + bounds.height)
      else expect(row.x).toBeGreaterThanOrEqual(bounds.x + bounds.width)
      await page.screenshot({ path: testInfo.outputPath(`clinic-arrival-map-${width}.png`), animations: 'disabled' })
      await page.keyboard.press('Escape')
      await expect(trigger).toBeFocused()
    }
    await expectNoBrowserIssues(issues)
  })

  test('shows published facilities in both languages and returns focus on close @smoke', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000)
    const issues = createBrowserIssueCollector(page)
    await setCookieConsent(context)
    for (const [locale, prefix, title] of [
      ['de', '', /^Ausstattung & Zugang/],
      ['en', '/en', /^Facilities & access/],
    ] as const) {
      const trigger = page.getByRole('button', { name: title })
      await page.goto(`${prefix}/clinics/${fixtureSlugs.get('sparse')}`)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(trigger).toHaveCount(0)
      await page.goto(`${prefix}/clinics/${fixtureSlugs.get('complete')}`)
      for (const width of [320, 375, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: width === 640 ? 375 : 812 })
        await trigger.scrollIntoViewIfNeeded({ timeout: 5000 })
        await trigger.press('Enter')
        const dialog = page.getByRole('dialog')
        await expect(dialog.getByRole('definition')).toHaveCount(4)
        await expect(dialog.getByRole('definition').filter({ hasText: '36' })).toBeVisible()
        await expect(dialog.getByRole('heading')).toBeFocused()
        expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
        await page.screenshot({
          path: testInfo.outputPath(`clinic-facilities-${locale}-${width}.png`),
          animations: 'disabled',
        })
        await page.keyboard.press('Escape')
        await expect(trigger).toBeFocused()
      }
    }
    await expectNoBrowserIssues(issues)
  })

  test('published clinic profiles reciprocate their canonical aliases and protect unpublished profiles @smoke', async ({
    page,
    request,
    context,
  }) => {
    await setCookieConsent(context)
    for (const variant of ['complete', 'sparse']) {
      const slug = fixtureSlugs.get(variant)
      const paths = { de: `/clinics/${slug}`, en: `/en/clinics/${slug}` }
      for (const locale of ['de', 'en'] as const) {
        const path = paths[locale]
        const response = await request.get(path, { headers: { 'user-agent': 'Googlebot' } })
        expect(response.status()).toBe(200)
        expect(response.headers()['x-robots-tag']).toBeUndefined()
        await page.goto(path)
        await expect(page.locator('html')).toHaveAttribute('lang', locale)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        if (variant === 'complete') {
          const city = locale === 'de' ? 'Profilteststadt' : 'Profile Test City'
          await expect(page.getByRole('heading', { level: 2, name: city })).toBeVisible()
        }
        const canonical = await page.locator('link[rel="canonical"]').getAttribute('href')
        expect(canonical && new URL(canonical, page.url()).pathname).toBe(path)
        for (const [language, target] of Object.entries({ ...paths, 'x-default': paths.de })) {
          const href = await page.locator(`link[rel="alternate"][hreflang="${language}"]`).getAttribute('href')
          expect(href && new URL(href, page.url()).pathname).toBe(target)
        }
        await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0)
      }
    }

    for (const prefix of ['', '/en']) {
      const response = await request.get(`${prefix}/clinics/${fixtureSlugs.get('unpublished')}`)
      expect(response.status()).toBe(404)
    }
  })

  test('keeps location actions reachable for an address-only clinic after consent @smoke', async ({
    page,
    context,
  }, testInfo) => {
    const issues = createBrowserIssueCollector(page)
    await page.setViewportSize({ width: 320, height: 480 })
    const path = `/en/clinics/${fixtureSlugs.get('sparse')}`
    const location = page.getByRole('region', { name: 'Clinic Location' })
    const viewLocation = location.getByRole('button', { name: 'View location' })

    await setCookieConsent(context)
    await page.goto(path)
    const heading = location.getByRole('heading', { level: 2 })
    await expect(heading).toContainText('Schmedeswurtherwesterdeich')
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    expect(await heading.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    expect(await location.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
    await expect(viewLocation).toHaveCount(0)
    await expect(location.getByRole('link', { name: 'Directions' })).toHaveCount(0)
    await expect(location.getByRole('link', { name: 'View map in OpenStreetMap' })).toHaveCount(0)

    await setCookieConsent(context, { functional: true })
    await page.reload()
    await expect(viewLocation).toBeVisible()
    await expect(location.getByRole('link', { name: 'Directions' })).toHaveCount(0)
    await expect(location.getByRole('link', { name: 'View map in OpenStreetMap' })).toHaveCount(0)
    await location.screenshot({
      caret: 'initial',
      path: testInfo.outputPath('clinic-location-address-only-en-mobile.png'),
    })
    await viewLocation.click()

    const dialog = page.getByRole('dialog', { name: /^Location of/ })
    await expect(dialog.getByRole('link', { name: 'Directions' })).toBeVisible()
    await expect(dialog.getByRole('link', { name: 'View map in OpenStreetMap' })).toBeVisible()
    await expect(dialog.locator('iframe')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).not.toBeVisible()
    await expect(viewLocation).toBeFocused()
    await expectNoBrowserIssues(issues)
  })

  test('cross-links localized treatment and doctor details without changing inquiry choices @smoke', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000)
    await setCookieConsent(context)
    const issues = createBrowserIssueCollector(page)
    const slug = fixtureSlugs.get('complete')
    const doctorName = 'Dr. Ada Example'
    const languages = {
      de: {
        pathname: `/clinics/${slug}`,
        treatment: 'Testbehandlung Zahnaufhellung',
        specialty: 'Testfachgebiet Zahnmedizin',
        biography: 'Profiltest Ärztin für Zahnmedizin.',
        portrait: 'Profiltest Ärztin im Flur',
        price: /1\.234,56\s*€/,
        choose: 'Behandlung auswählen und anfragen',
        chooseDoctor: 'Für Anfrage auswählen',
        browseDoctors: 'Alle Ärztinnen und Ärzte ansehen',
        doctorsDialog: 'Ärztinnen und Ärzte kennenlernen',
        viewDoctor: `Profil von ${doctorName} ansehen`,
        doctorField: 'Arzt',
        treatmentField: 'Behandlung',
        comparison: 'Kliniken für diese Behandlung vergleichen: Testbehandlung Zahnaufhellung',
        comparisonPath: '/listing-comparison',
      },
      en: {
        pathname: `/en/clinics/${slug}`,
        treatment: 'Teeth Whitening Test Treatment',
        specialty: 'Dental Care Test Specialty',
        biography: 'Dental specialist for the profile test.',
        portrait: 'Profile test doctor in the hallway',
        price: /€1,234\.56/,
        choose: 'Choose treatment & inquire',
        chooseDoctor: 'Choose for inquiry',
        browseDoctors: 'Meet all doctors',
        doctorsDialog: 'Meet our specialists',
        viewDoctor: `View profile for ${doctorName}`,
        doctorField: 'Doctor',
        treatmentField: 'Treatment',
        comparison: 'Compare clinics for this treatment: Teeth Whitening Test Treatment',
        comparisonPath: '/en/listing-comparison',
      },
    }
    const comparisonIds = new Set<string>()
    const appointment = page.locator('#clinic-inquiry')

    for (const locale of ['de', 'en'] as const) {
      const labels = languages[locale]
      for (const width of [320, 375, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: width === 640 ? 390 : 760 })
        await page.goto(labels.pathname)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        if (width === 320) {
          const chooseTreatment = page.getByRole('tabpanel').getByRole('button', {
            name: locale === 'de' ? 'Behandlung auswählen' : 'Choose a treatment',
            exact: true,
          })
          await chooseTreatment.press('Enter')
          await expect(
            page.getByRole('dialog').getByRole('button', { name: labels.treatment, exact: true }),
          ).toBeVisible()
          await expect(page.getByRole('dialog').getByRole('button', { name: /Fixture consultation/ })).toHaveCount(0)
          await page.keyboard.press('Escape')
          await expect(chooseTreatment).toBeFocused()

          const browseDoctors = page.getByRole('button', { name: labels.browseDoctors })
          await browseDoctors.scrollIntoViewIfNeeded()
          const bounds = (await browseDoctors.boundingBox())!
          expect(bounds.x).toBeGreaterThanOrEqual(0)
          expect(bounds.x + bounds.width).toBeLessThanOrEqual(width)
          await browseDoctors.press('Enter')
          const dialog = page.getByRole('dialog', { name: labels.doctorsDialog })
          await expect(dialog).toBeVisible()
          await page.setViewportSize({ width, height: 260 })
          const title = dialog.getByRole('heading', { name: labels.doctorsDialog })
          await expect(title).toBeInViewport({ ratio: 1 })
          expect(await title.evaluate((heading) => getComputedStyle(heading.parentElement!).overflowY)).not.toMatch(
            /^(auto|scroll)$/,
          )
          if (locale === 'de') await page.setViewportSize({ width, height: 500 })
          await expect(dialog.getByRole('button', { name: /Morgan Example|Jamie Example/ })).toHaveCount(0)
          const viewDoctor = dialog.getByRole('button', { name: labels.viewDoctor })
          await viewDoctor.scrollIntoViewIfNeeded()
          await expect(dialog.getByRole('button', { name: /^(Schließen|Close)$/i })).toBeInViewport({ ratio: 1 })
          await viewDoctor.click()
          const doctorDetails = page.getByRole('dialog', { name: doctorName })
          await page.setViewportSize({ width, height: locale === 'de' ? 260 : 500 })
          await doctorDetails.getByRole('button', { name: /^(Zurück|Back)$/i }).click()
          await expect(viewDoctor).toBeFocused()
          await expect(viewDoctor).toBeInViewport({ ratio: 1 })
          await page.keyboard.press('Escape')
          await expect(browseDoctors).toBeFocused()
          await page.setViewportSize({ width, height: 760 })
          await page.screenshot({
            path: testInfo.outputPath(`clinic-browse-doctors-${locale}-320.png`),
            caret: 'initial',
          })
        }

        const treatment = page.getByRole('button', { name: new RegExp(labels.treatment) }).first()
        if (width === 320 || width === 375 || width === 1280) {
          await treatment.evaluate((button) => button.scrollIntoView({ block: 'center', behavior: 'instant' }))
          await page.screenshot({
            caret: 'initial',
            path: testInfo.outputPath(`clinic-offer-card-${locale}-${width}.png`),
          })
        }
        await treatment.press('Enter')
        const treatmentDetails = page.getByRole('dialog', { name: labels.treatment })
        const treatmentTitle = treatmentDetails.getByRole('heading', { name: labels.treatment })
        const close = treatmentDetails.getByRole('button', { name: /^(Schließen|Close)$/i })
        await expect(treatmentTitle).toBeFocused()
        await page.keyboard.press('Tab')
        await expect(close).toBeFocused()
        if (width === 768 || width === 1024) {
          for (const action of [
            treatmentDetails.getByRole('button', { name: labels.choose }),
            treatmentDetails.getByRole('link', { name: labels.comparison }),
            treatmentDetails.getByRole('button', { name: new RegExp(doctorName) }),
            treatmentDetails.getByRole('button', { name: /^Robin Example/ }),
          ]) {
            await expect(action).toBeEnabled()
            await action.click({ trial: true })
          }
          await close.click()
          await expect(treatmentDetails).toHaveCount(0)
          await expect(treatment).toBeFocused()

          const doctor = page.getByRole('button', { name: doctorName, exact: true }).first()
          await doctor.press('Enter')
          const doctorDetails = page.getByRole('dialog', { name: doctorName })
          await expect(doctorDetails.getByRole('heading', { name: doctorName })).toBeFocused()
          await doctorDetails.getByRole('button', { name: labels.chooseDoctor }).click({ trial: true })
          await doctorDetails.getByRole('button', { name: new RegExp(labels.treatment) }).click({ trial: true })
          await doctorDetails.getByRole('button', { name: /^(Schließen|Close)$/i }).click()
          await expect(doctorDetails).toHaveCount(0)
          await expect(doctor).toBeFocused()

          await treatment.press('Enter')
          await expect(treatmentTitle).toBeFocused()
        }
        await expect(treatmentDetails.getByRole('group')).toContainText(labels.price)
        await expect(treatmentDetails.getByText('Our two-visit assessment')).toBeVisible()
        await expect(treatmentDetails.getByText('Fixture treatment description')).toHaveCount(0)
        const services = treatmentDetails.getByRole('list').filter({ hasText: 'Initial consultation' })
        await expect(services.getByRole('listitem')).toHaveText(['Initial consultation', 'Written plan'])
        const steps = treatmentDetails.getByRole('list').filter({ hasText: 'Send your reports' })
        await expect(steps.getByRole('listitem')).toContainText(['Send your reports', 'Meet the specialist'])
        for (const text of [
          'Two appointments over three days',
          'An English-speaking coordinator',
          'Follow-up call after one week',
          'Travel and accommodation',
        ]) {
          await expect(treatmentDetails.getByText(text, { exact: true })).toBeVisible()
        }
        if (width === 375 || width === 1280) {
          await page.screenshot({ caret: 'initial', path: testInfo.outputPath(`clinic-offer-${locale}-${width}.png`) })
          await steps.scrollIntoViewIfNeeded()
          await page.screenshot({
            caret: 'initial',
            path: testInfo.outputPath(`clinic-process-${locale}-${width}.png`),
          })
        }
        const team = treatmentDetails.getByRole('list').filter({ hasText: doctorName })
        await expect(team.getByRole('listitem')).toHaveCount(2)
        const adaTeamRow = team.getByRole('button', { name: new RegExp(doctorName) })
        await expect(adaTeamRow).toBeVisible()
        await expect(adaTeamRow).toContainText(labels.specialty)
        await expect(adaTeamRow).toContainText(/\b12\b/)
        const adaSelectionMarker = adaTeamRow.getByTestId('inquiry-selection-marker')
        const openRobin = team.getByRole('button', { name: /^Robin Example/ })
        const robinSelectionMarker = openRobin.getByTestId('inquiry-selection-marker')
        await expect(adaSelectionMarker).toHaveCount(0)
        await expect(robinSelectionMarker).toHaveCount(0)
        if (width === 640) {
          await openRobin.scrollIntoViewIfNeeded()
          await expect(treatmentTitle).toBeInViewport({ ratio: 1 })
        }
        await openRobin.press('Enter')
        const robin = page.getByRole('dialog', { name: 'Robin Example' })
        const offered = robin.getByRole('list')
        await expect(offered.getByRole('listitem')).toHaveCount(2)
        if (width === 375) {
          await page.screenshot({
            path: testInfo.outputPath(`clinic-offered-treatments-${locale}-375.png`),
            caret: 'initial',
          })
        }
        const openCheckup = offered.getByRole('button', { name: /^Fixture checkup/ })
        await openCheckup.click()
        const checkup = page.getByRole('dialog', { name: 'Fixture checkup' })
        await expect(checkup.getByRole('group')).toContainText(locale === 'de' ? /0\s*€/ : /€0/)
        await expect(checkup.getByText('Our two-visit assessment')).toBeHidden()
        await expect(checkup.getByRole('list').getByRole('listitem')).toHaveCount(1)
        await expect(checkup.getByRole('button', { name: 'Robin Example' })).toBeVisible()
        const back = { name: /^(Zurück|Back)$/i }
        await checkup.getByRole('button', back).click()
        await expect(openCheckup).toBeFocused()
        await expect(openCheckup).toBeInViewport()
        await robin.getByRole('button', back).click()
        await expect(openRobin).toBeFocused()
        await expect(openRobin).toBeInViewport()
        const compare = treatmentDetails.getByRole('link', { name: labels.comparison })
        await expect(compare).toHaveCSS('text-decoration-line', 'underline')
        const comparisonHref = new URL((await compare.getAttribute('href'))!, page.url())
        expect(comparisonHref.pathname).toBe(labels.comparisonPath)
        const comparisonId = comparisonHref.searchParams.get('treatment') ?? ''
        expect(comparisonId).toMatch(/^[1-9]\d*$/)
        comparisonIds.add(comparisonId)
        if (width === 375 || width === 640 || width === 1280) {
          await page.screenshot({
            path: testInfo.outputPath(`clinic-treatment-${locale}-${width}.png`),
            caret: 'initial',
          })
        }

        await treatmentDetails.getByRole('button', { name: labels.choose }).press('Enter')
        await expect(appointment.getByRole('heading')).toBeFocused()
        await expect(appointment.getByRole('combobox', { name: labels.treatmentField, exact: true })).toContainText(
          labels.treatment,
        )

        const doctor = page.getByRole('button', { name: doctorName, exact: true }).first()
        await doctor.press('Enter')
        const doctorDetails = page.getByRole('dialog', { name: doctorName })
        await expect(doctorDetails.getByText(labels.biography)).toBeVisible()
        await expect(doctorDetails.getByText(labels.specialty, { exact: true })).toBeVisible()
        await expect(doctorDetails.getByText('E2E Medical Board Certificate')).toBeVisible()
        await expect(doctorDetails.getByRole('img', { name: labels.portrait })).toBeVisible()
        const adaOffers = doctorDetails.getByRole('list')
        await expect(adaOffers.getByRole('listitem')).toHaveCount(1)
        const openWhitening = adaOffers.getByRole('button', { name: new RegExp(labels.treatment) })
        await openWhitening.press('Enter')
        if (width === 320) {
          await page.setViewportSize({ width, height: 260 })
          await treatmentTitle.evaluate((heading) => heading.style.setProperty('font-size', '2rem'))
          await expect
            .poll(() =>
              treatmentTitle.evaluate((heading) => {
                const titleArea = heading.parentElement!
                titleArea.scrollTop = titleArea.scrollHeight
                const text = document.createRange()
                text.selectNodeContents(heading)
                const lastLine = Array.from(text.getClientRects()).at(-1)
                const titleBounds = titleArea.getBoundingClientRect()
                return Boolean(lastLine && lastLine.top >= titleBounds.top && lastLine.bottom <= titleBounds.bottom + 3)
              }),
            )
            .toBe(true)
          await expect(close).toBeInViewport({ ratio: 1 })
          await expect(treatmentDetails.getByRole('button', back)).toBeInViewport({ ratio: 1 })
          await treatmentTitle.evaluate((heading) => heading.style.removeProperty('font-size'))
        }
        await treatmentDetails.getByRole('button', back).click()
        await expect(openWhitening).toBeFocused()
        if (width === 320) await page.setViewportSize({ width, height: 760 })
        if (width === 375 || width === 640 || width === 1280) {
          await page.screenshot({ path: testInfo.outputPath(`clinic-doctor-${locale}-${width}.png`), caret: 'initial' })
        }

        await doctorDetails.getByRole('button', { name: labels.chooseDoctor }).press('Enter')
        await expect(doctor).toBeFocused()
        await expect(appointment.getByRole('combobox', { name: labels.doctorField, exact: true })).toContainText(
          doctorName,
        )
        await expect(appointment.getByRole('combobox', { name: labels.treatmentField, exact: true })).toContainText(
          labels.treatment,
        )

        if (width === 375) {
          await expect(page.getByRole('button', { name: /Fixture consultation/ })).toHaveCount(0)
          await expect(page.getByRole('button', { name: 'Morgan Example', exact: true })).toHaveCount(0)
        }

        await treatment.press('Enter')
        await expect(adaSelectionMarker).toBeVisible()
        await expect(robinSelectionMarker).toHaveCount(0)
        if (width === 375) {
          await page.screenshot({
            path: testInfo.outputPath(`clinic-inquiry-selection-marker-${locale}-375.png`),
            caret: 'initial',
            animations: 'disabled',
          })
        }
        await openRobin.click()
        await expect(robin).toBeVisible()
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(treatment).toBeFocused()
        await expect(appointment.getByRole('combobox', { name: labels.doctorField, exact: true })).toContainText(
          doctorName,
        )
        await expect(appointment.getByRole('combobox', { name: labels.treatmentField, exact: true })).toContainText(
          labels.treatment,
        )
      }
    }

    expect(comparisonIds.size).toBe(1)
    await expectNoBrowserIssues(issues)
  })

  test('keeps locale, clinic facts and gallery navigation across both overview languages @smoke', async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(120_000)
    const issues = createBrowserIssueCollector(page)
    await setCookieConsent(context)
    const slug = fixtureSlugs.get('complete')
    const profile = {
      de: {
        prefix: '',
        description: 'Profiltest Klinikbeschreibung',
        city: 'Profilteststadt',
        alt: 'Eingang zur Profiltestklinik',
        caption: 'Profiltest Bildtitel',
        gallery: /^Fotogalerie öffnen/,
        language: 'Sprache',
      },
      en: {
        prefix: '/en',
        description: 'Profile test clinic description',
        city: 'Profile Test City',
        alt: 'Entrance to the profile test clinic',
        caption: 'Profile test caption',
        gallery: /^Open clinic photo gallery/,
        language: 'Language',
      },
    }
    await page.goto(`/clinics/${slug}`)
    const name = await page.getByRole('heading', { level: 1 }).textContent()
    for (const locale of ['de', 'en'] as const) {
      const copy = profile[locale]
      await page.setViewportSize({ width: 1280, height: 900 })
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name ?? '')
      await expect(page.getByText(copy.description, { exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: new RegExp(copy.city) })).toBeVisible()
      await expect(page.getByRole('img', { name: copy.alt })).toBeVisible()
      for (const width of [320, 375, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: width === 640 ? 390 : 760 })
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        const openGallery = page.getByRole('button', { name: copy.gallery })
        await openGallery.focus()
        await page.keyboard.press('Enter')
        const gallery = page.getByRole('dialog')
        await expect(gallery).toBeVisible()
        await expect(gallery.getByRole('paragraph').filter({ hasText: copy.caption })).toBeVisible()
        if (width === 640) {
          await page.screenshot({
            path: testInfo.outputPath(`clinic-gallery-${locale}-short.png`),
            animations: 'disabled',
            caret: 'initial',
          })
        }
        await page.keyboard.press('Escape')
        await expect(gallery).not.toBeVisible()
        await expect(openGallery).toBeFocused()
      }
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({
        path: testInfo.outputPath(`clinic-overview-${locale}.png`),
        animations: 'disabled',
        caret: 'initial',
      })
      const alternate = locale === 'de' ? 'en' : 'de'
      await page
        .getByRole('banner')
        .getByRole('button', { name: new RegExp(copy.language) })
        .click()
      const destination = `${profile[alternate].prefix}/clinics/${slug}`
      const languageLink = page
        .getByRole('dialog', { name: copy.language })
        .getByRole('link', { name: alternate === 'en' ? 'English' : 'Deutsch', exact: true })
      await expect(languageLink).toHaveAttribute('href', destination)
      await Promise.all([page.waitForURL((url) => url.pathname === destination), languageLink.click()])
      await expect(page.getByText(profile[alternate].description, { exact: true })).toBeVisible()
    }
    await expectNoBrowserIssues(issues)
  })
})
