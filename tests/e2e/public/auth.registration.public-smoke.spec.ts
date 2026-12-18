import { execFileSync } from 'node:child_process'

import { expect, test, type Route } from '@playwright/test'

import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { setCookieConsent } from '../helpers/cookieConsent'

test.beforeEach(async ({ context }) => {
  await setCookieConsent(context)
})

const patientTestPassword = 'PatientPass123' // pragma: allowlist secret

async function fulfillJson(route: Route, status: number, body: unknown, headers?: Record<string, string>) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers,
    body: JSON.stringify(body),
  })
}

function runClinicRegistrationFixtureCommand(args: string[]) {
  return execFileSync('pnpm', ['dlx', 'tsx', 'scripts/public-e2e-clinic-registration-fixture.ts', ...args], {
    cwd: process.cwd(),
    env: process.env,
    encoding: 'utf8',
  })
}

type ClinicApplicationLookup = {
  found: boolean
  clinicName?: string
  clinicWebsite?: string
  contactFirstName?: string
  contactLastName?: string
  contactEmail?: string
  contactRole?: string
  medicalSpecialties: Array<number | string>
  status?: string
  createdAt?: string
  privacyNotice?: {
    acknowledgedAt?: string
    url?: string
  }
  hasAdditionalNotes: boolean
  count: number
}

function readClinicApplication(prefix: string, email: string): ClinicApplicationLookup {
  const output = runClinicRegistrationFixtureCommand(['read-application', '--prefix', prefix, '--email', email])
  const lines = output.trim().split('\n').filter(Boolean)
  const lastLine = lines.at(-1)

  if (!lastLine) {
    throw new Error('Clinic application lookup did not return output.')
  }

  return JSON.parse(lastLine) as ClinicApplicationLookup
}

function expectValidIsoDate(value: string | undefined) {
  expect(value).toEqual(expect.any(String))
  expect(Number.isNaN(Date.parse(value ?? ''))).toBe(false)
}

const clinicRegistrationPrefixes = new Set<string>()

test.afterEach(() => {
  for (const prefix of [...clinicRegistrationPrefixes]) {
    runClinicRegistrationFixtureCommand(['cleanup', '--prefix', prefix])
    clinicRegistrationPrefixes.delete(prefix)
  }
})

const clinicApplicationLocales = [
  {
    locale: 'de',
    path: '/register/clinic',
    clinicName: 'Name der Klinik',
    website: 'Website',
    next: 'Weiter',
    dental: 'Zahnmedizin',
    firstName: 'Vorname',
    lastName: 'Nachname',
    email: 'E-Mail-Adresse',
    role: 'Funktion',
    management: 'Klinikleitung',
    submit: 'Bewerbung absenden',
    confirmation: 'Bewerbung eingegangen',
  },
  {
    locale: 'en',
    path: '/en/register/clinic',
    clinicName: 'Clinic name',
    website: 'Website',
    next: 'Continue',
    dental: 'Dental',
    firstName: 'First name',
    lastName: 'Last name',
    email: 'Email address',
    role: 'Role',
    management: 'Clinic Management',
    submit: 'Submit application',
    confirmation: 'Application received',
  },
] as const

for (const variant of clinicApplicationLocales) {
  test(`clinic application corrects a server validation error and persists the application in ${variant.locale} @smoke`, async ({
    page,
  }) => {
    const issues = createBrowserIssueCollector(page, {
      ignoredConsoleErrors: [
        /Failed to load resource: the server responded with a status of 400 .*\/api\/auth\/register\/clinic/,
      ],
    })
    const prefix = `e2e-clinic-registration-${variant.locale}-${Date.now()}`
    const clinicName = `${prefix} Clinic`
    const clinicWebsite = `https://${prefix}.example.com`
    const contactEmail = `${prefix}@example.com`

    clinicRegistrationPrefixes.add(prefix)

    const response = await page.goto(variant.path, { waitUntil: 'domcontentloaded' })
    expect(response?.ok()).toBe(true)
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale)
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new URL(variant.path, page.url()).href)
    await expect(page.locator('[data-clinic-registration-funnel-ready="true"]')).toBeVisible()

    const website = page.getByLabel(variant.website, { exact: true })
    await page.getByLabel(variant.clinicName).fill(clinicName)
    await website.fill('https://invalid')
    await page.getByRole('button', { name: variant.next }).click()

    const dentalCategory = page.getByRole('button', { name: variant.dental, exact: true })
    if ((await dentalCategory.getAttribute('aria-pressed')) === 'true') {
      await dentalCategory.press('Enter')
    }
    await expect(dentalCategory).toHaveAttribute('aria-pressed', 'false')
    await dentalCategory.press('Enter')
    await expect(dentalCategory).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: variant.next }).click()

    const firstName = page.getByLabel(variant.firstName, { exact: true })
    const submit = page.getByRole('button', { name: variant.submit })
    await submit.click()
    await expect(firstName).toBeFocused()
    await expect(firstName).toHaveAttribute('aria-invalid', 'true')
    await expect(firstName).toHaveAccessibleDescription(/\S/)
    await firstName.fill('Ada')
    await page.getByLabel(variant.lastName, { exact: true }).fill('Lovelace')
    await page.getByLabel(variant.email, { exact: true }).fill(contactEmail)
    await page.getByLabel(variant.role, { exact: true }).selectOption({ label: variant.management })

    const waitForSubmission = (status: number) =>
      page.waitForResponse(
        (response) => response.url().endsWith('/api/auth/register/clinic') && response.status() === status,
      )
    await Promise.all([waitForSubmission(400), submit.click()])
    await expect(website).toBeFocused()
    await expect(website).toHaveAttribute('aria-invalid', 'true')
    await expect(website).toHaveAccessibleDescription(/\S/)
    await expect(page.getByLabel(variant.clinicName)).toHaveValue(clinicName)
    for (const width of [320, 375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: width === 375 ? 568 : 812 })
      await expect(website).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: test.info().outputPath(`clinic-application-${variant.locale}-${width}.png`),
        fullPage: true,
        style: 'nextjs-portal { visibility: hidden }',
      })
    }

    await website.fill(clinicWebsite)
    await expect(website).not.toHaveAttribute('aria-invalid', 'true')
    await page.getByRole('button', { name: variant.next }).click()
    await expect(dentalCategory).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: variant.next }).click()
    await expect(firstName).toHaveValue('Ada')
    await expect(page.getByLabel(variant.email, { exact: true })).toHaveValue(contactEmail)
    await Promise.all([waitForSubmission(202), submit.click()])

    const confirmation = page.getByRole('heading', { name: variant.confirmation, exact: true })
    await expect(confirmation).toBeVisible()
    await expect(confirmation).toBeFocused()
    await expect(page.getByText(clinicName)).toBeVisible()
    await expect(page.getByText(contactEmail)).toBeVisible()
    await page.setViewportSize({ width: 375, height: 568 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
    await page.screenshot({
      path: test.info().outputPath(`clinic-application-${variant.locale}-confirmation.png`),
      fullPage: true,
      style: 'nextjs-portal { visibility: hidden }',
    })

    const application = readClinicApplication(prefix, contactEmail)
    expect(application).toMatchObject({
      found: true,
      clinicName,
      clinicWebsite: new URL(clinicWebsite).toString(),
      contactFirstName: 'Ada',
      contactLastName: 'Lovelace',
      contactEmail,
      contactRole: 'Clinic Management',
      status: 'submitted',
      count: 1,
      hasAdditionalNotes: false,
    })
    expect(application.medicalSpecialties.length).toBeGreaterThan(0)
    expectValidIsoDate(application.createdAt)
    expectValidIsoDate(application.privacyNotice?.acknowledgedAt)
    expect(application.privacyNotice?.url).toBe('/privacy-policy')
    await expectNoBrowserIssues(issues)
  })
}

const patientRegistrationLocales = [
  {
    locale: 'de',
    prefix: '',
    otherLocale: 'en',
    submit: 'Patientenkonto erstellen',
    firstName: 'Vorname',
    lastName: 'Nachname',
    email: 'E-Mail',
    password: 'Passwort', // pragma: allowlist secret
    confirmation: 'Passwort bestätigen',
  },
  {
    locale: 'en',
    prefix: '/en',
    otherLocale: 'de',
    submit: 'Create Patient Account',
    firstName: 'First Name',
    lastName: 'Last Name',
    email: 'Email',
    password: 'Password', // pragma: allowlist secret
    confirmation: 'Confirm Password',
  },
] as const

for (const variant of patientRegistrationLocales) {
  test(`patient registration validates, retries and preserves the login destination in ${variant.locale} @smoke`, async ({
    baseURL,
    page,
  }) => {
    const issues = createBrowserIssueCollector(page, {
      ignoredConsoleErrors: [
        /Failed to load resource: the server responded with a status of 503 .*\/api\/auth\/register\/patient/,
      ],
    })
    const providerError = 'Synthetic provider detail for this test'
    const submissions: Array<{ method: string; body: unknown }> = []
    let finishFailure!: () => void
    const releaseFailure = new Promise<void>((resolve) => {
      finishFailure = resolve
    })

    await page.route('**/api/auth/register/patient', async (route) => {
      const request = route.request()
      submissions.push({ method: request.method(), body: request.postDataJSON() })
      if (submissions.length === 1) {
        await releaseFailure
        await fulfillJson(route, 503, { error: providerError })
      } else {
        await fulfillJson(route, 200, { success: true })
      }
    })

    await page.setExtraHTTPHeaders({
      'accept-language': variant.otherLocale,
      'x-findmydoc-ui-copy-locale': variant.otherLocale,
    })
    await page
      .context()
      .addCookies([{ name: 'NEXT_LOCALE', value: variant.otherLocale, url: new URL('/', baseURL).href }])

    const destination = `${variant.prefix}/register/patient?locale=${variant.otherLocale}&lang=${variant.otherLocale}`
    const response = await page.goto(destination, { waitUntil: 'domcontentloaded' })
    expect(response?.ok()).toBe(true)
    expect((await response?.text())?.match(/<html\b[^>]*\blang="([^"]+)"/)?.[1]).toBe(variant.locale)
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale)
    await expect(page).toHaveURL(new URL(destination, baseURL).href)

    const form = page.getByRole('form', { name: variant.submit })
    const submit = form.getByRole('button', { name: variant.submit, exact: true })
    const firstName = form.getByLabel(variant.firstName, { exact: true })
    const confirmPassword = form.getByLabel(variant.confirmation, { exact: true })

    await submit.click()
    await expect(firstName).toBeFocused()
    await expect(firstName).toHaveAttribute('aria-invalid', 'true')
    await expect(firstName).toHaveAccessibleDescription(/\S/)
    await expect(form.getByRole('alert').first()).toBeVisible()

    for (const width of [320, 375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: width < 640 ? 812 : 900 })
      await expect(firstName).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({
        path: test.info().outputPath(`patient-registration-${variant.locale}-${width}.png`),
        fullPage: true,
      })
    }

    await firstName.fill('John')
    await expect(firstName).not.toHaveAttribute('aria-invalid', 'true')
    await form.getByLabel(variant.lastName, { exact: true }).fill('Doe')
    await form.getByLabel(variant.email, { exact: true }).fill('patient@example.com')
    await form.getByLabel(variant.password, { exact: true }).fill(patientTestPassword)
    await confirmPassword.fill('Mismatch123')
    await submit.click()
    await expect(confirmPassword).toBeFocused()
    await expect(confirmPassword).toHaveAttribute('aria-invalid', 'true')
    await expect(confirmPassword).toHaveAccessibleDescription(/\S/)
    expect(submissions).toHaveLength(0)

    await confirmPassword.fill(patientTestPassword)
    await expect(confirmPassword).not.toHaveAttribute('aria-invalid', 'true')
    try {
      await submit.click()
      await expect(form.getByRole('button')).toBeDisabled()
      await expect(form.getByRole('status')).toContainText(/\S/)
    } finally {
      finishFailure()
    }

    const failure = page.getByRole('alert').filter({ hasText: /\S/ })
    await expect(failure).toContainText(/\S/)
    await expect(failure).not.toContainText(providerError)
    await expect(page).toHaveURL(new URL(destination, baseURL).href)
    await expect(submit).toBeEnabled()
    await page.setViewportSize({ width: 375, height: 812 })
    await page.screenshot({
      path: test.info().outputPath(`patient-registration-${variant.locale}-retry.png`),
      fullPage: true,
    })
    await expect(firstName).toHaveValue('John')
    await submit.click()

    const loginDestination = `${variant.prefix}/login/patient?message=patient-check-email`
    await expect(page).toHaveURL(new URL(loginDestination, baseURL).href)
    await expect(page.locator('html')).toHaveAttribute('lang', variant.locale)
    await expect(page.getByRole('main').getByRole('status').filter({ hasText: /\S/ })).toBeVisible()

    const submission = {
      method: 'POST',
      body: {
        email: 'patient@example.com',
        firstName: 'John',
        lastName: 'Doe',
        password: patientTestPassword,
        locale: variant.locale,
      },
    }
    expect(submissions).toEqual([submission, submission])
    await expectNoBrowserIssues(issues)
  })
}

test('patient login follows the language in each public URL @smoke', async ({ baseURL, page }) => {
  const issues = createBrowserIssueCollector(page)
  const cookieUrl = new URL('/', baseURL).href
  const main = page.getByRole('main')
  const form = main.locator('form')
  const email = form.getByRole('textbox').and(form.locator('input[type="email"]'))

  for (const { locale, prefix, conflictingLocale } of [
    { locale: 'de', prefix: '', conflictingLocale: 'en' },
    { locale: 'en', prefix: '/en', conflictingLocale: 'de' },
  ]) {
    await page.setExtraHTTPHeaders({
      'accept-language': conflictingLocale,
      'x-findmydoc-ui-copy-locale': conflictingLocale,
    })
    await page.context().addCookies([{ name: 'NEXT_LOCALE', value: conflictingLocale, url: cookieUrl }])
    const destination = `${prefix}/login/patient?locale=${conflictingLocale}&lang=${conflictingLocale}`
    const response = await page.goto(destination, { waitUntil: 'domcontentloaded' })
    expect((await response?.text())?.match(/<html\b[^>]*\blang="([^"]+)"/)?.[1]).toBe(locale)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(page).toHaveURL(new URL(destination, baseURL).href)

    for (const width of [320, 375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 800 })
      await expect(main.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      await page.screenshot({ path: test.info().outputPath(`patient-login-${locale}-${width}.png`), fullPage: true })
    }

    for (const href of [`${prefix}/register/patient`, `${prefix}/auth/password/reset`]) {
      const link = main.getByRole('link').and(main.locator(`[href="${href}"]`))
      await expect(link).toBeVisible()
      await expect(link).toHaveAccessibleName(/\S/)
    }
    await form.getByRole('button').click()
    await expect(email).toHaveAttribute('aria-invalid', 'true')
    await expect(email).toHaveAccessibleDescription(/\S/)
  }

  const home = main.getByRole('link').and(main.locator('[href="/"]'))
  await page.goto('/login/patient', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await home.click()
  await expect(page).toHaveURL(new URL('/', baseURL).href)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expectNoBrowserIssues(issues)
})

test('patient registration carries both forms across languages and asks before losing passwords @smoke', async ({
  page,
}, testInfo) => {
  const issues = createBrowserIssueCollector(page)
  const [de, en] = patientRegistrationLocales
  const main = page.getByRole('main')
  const header = page.getByRole('banner')
  const germanLanguage = header.getByRole('button', { name: /Sprache/ })
  const englishLanguage = header.getByRole('button', { name: /Language/ })
  const englishOption = page.getByRole('link', { name: 'English', exact: true })
  const resend = main.locator('form[action="/api/auth/register/patient/resend"]').getByRole('textbox')
  const resendStep = '#patient-verification-resend'
  const registration = '/register/patient'
  const firstName = 'Ada'
  const lastName = 'Lovelace'
  const registrationEmail = 'ada.incomplete@'
  const resendEmail = 'another.incomplete@'
  const confirmationPassword = 'IncompleteFixture' // pragma: allowlist secret

  await page.setViewportSize({ width: 320, height: 345 })
  const startingUrl = `${registration}?lang=en&inquiry=unverified-fixture${resendStep}`
  await page.goto(startingUrl)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  const germanForm = main.getByRole('form', { name: de.submit })
  await germanForm.getByLabel(de.firstName, { exact: true }).fill(firstName)
  await germanForm.getByLabel(de.lastName, { exact: true }).fill(lastName)
  await germanForm.getByLabel(de.email, { exact: true }).fill(registrationEmail)
  await germanForm.getByLabel(de.confirmation, { exact: true }).fill(confirmationPassword)
  await resend.fill(resendEmail)

  const confirmation = page.getByRole('dialog', { name: /Sprache wechseln/ })
  for (const dismissal of ['Escape', 'Schließen', 'Enter']) {
    await germanLanguage.click()
    await expect(englishOption).toBeVisible()
    await englishOption.click()
    await expect(confirmation).toHaveAccessibleDescription(/\S/)
    await expect(confirmation.getByRole('button', { name: 'Im Formular bleiben' })).toBeFocused()
    if (dismissal === 'Escape') {
      await page.screenshot({ path: testInfo.outputPath('patient-registration-switch-confirm-320x345.png') })
    }
    if (dismissal === 'Schließen') {
      await confirmation.getByRole('button', { name: dismissal, exact: true }).click()
    } else {
      await page.keyboard.press(dismissal)
    }
    await expect(germanLanguage).toBeFocused()
    await expect(page).toHaveURL(startingUrl)
    await expect(germanForm.getByLabel(de.email, { exact: true })).toHaveValue(registrationEmail)
    await expect(germanForm.getByLabel(de.confirmation, { exact: true })).toHaveValue(confirmationPassword)
    await expect(resend).toHaveValue(resendEmail)
  }

  await germanLanguage.click()
  await englishOption.click()
  await confirmation.getByRole('button', { name: 'Trotzdem zu Englisch wechseln' }).click()
  await expect(page).toHaveURL(`/en${registration}${resendStep}`)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  const englishForm = main.getByRole('form', { name: en.submit })
  await expect(englishForm.getByLabel(en.firstName, { exact: true })).toHaveValue(firstName)
  await expect(englishForm.getByLabel(en.lastName, { exact: true })).toHaveValue(lastName)
  await expect(englishForm.getByLabel(en.email, { exact: true })).toHaveValue(registrationEmail)
  await expect(englishForm.getByLabel(en.password, { exact: true })).toBeEmpty()
  await expect(englishForm.getByLabel(en.confirmation, { exact: true })).toBeEmpty()
  await expect(resend).toHaveValue(resendEmail)

  for (const width of [320, 375, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({
      path: testInfo.outputPath(`patient-registration-switch-preserved-${width}.png`),
      fullPage: true,
    })
  }

  await englishLanguage.click()
  await page.getByRole('link', { name: 'Deutsch', exact: true }).click()
  await expect(page).toHaveURL(`${registration}${resendStep}`)
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expect(germanForm.getByLabel(de.firstName, { exact: true })).toHaveValue(firstName)
  await expect(germanForm.getByLabel(de.email, { exact: true })).toHaveValue(registrationEmail)
  await expect(resend).toHaveValue(resendEmail)

  await page.reload()
  await expect(germanForm.getByLabel(de.email, { exact: true })).toBeEmpty()
  await expect(resend).toBeEmpty()
  await expectNoBrowserIssues(issues)
})
