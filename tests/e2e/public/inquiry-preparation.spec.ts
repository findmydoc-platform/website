import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { setCookieConsent } from '../helpers/cookieConsent'
import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { confirmInquiryPreparationEmail } from '../helpers/confirmInquiryPreparationEmail'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'
import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'

const origin = resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env })
const artifacts = 'output/playwright/inquiry-preparation'
const runtime = registerInquiryPreparationRuntime({ origin, artifacts, clinicCount: 1 })
const { fixtureCommand, confirmationLinks, providerRequests } = runtime

test('offers inquiry preparation on the clinic profile with a stale session cookie', async ({ page, context }) => {
  const clinic = runtime.clinics[0]!
  await setCookieConsent(context)
  await context.addCookies([{ name: 'sb-synthetic-auth-token.0', value: 'stale', url: origin }])

  await page.goto(`/clinics/${clinic.slug}`)

  const form = page.getByRole('form', { name: 'Klinikanfrage' })
  await expect(form.getByRole('textbox', { name: 'Vorname' })).toBeEditable()
  await expect(form.getByRole('button', { name: 'Mit der Anfrage fortfahren' })).toBeEnabled()
})

test('prepares, registers, confirms on another device and deliberately retries through My inquiries', async ({
  page,
  browser,
  context,
}) => {
  const clinic = runtime.clinics[0]!
  const issues = createBrowserIssueCollector(page)
  await setCookieConsent(context)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(`/clinics/${clinic.slug}`)
  const form = page.getByRole('form', { name: 'Klinikanfrage' })
  await form.getByRole('textbox', { name: 'Vorname' }).fill('Synthetic')
  await form.getByRole('textbox', { name: 'Nachname' }).fill('Patient')
  await form.getByRole('textbox', { name: 'Telefonnummer' }).fill('+493000000090')
  await form.getByRole('textbox', { name: 'E-Mail' }).fill('preparation-browser@example.test')
  await form.getByRole('combobox', { name: 'Arzt', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Nach einer Ärztin oder einem Arzt suchen' })
    .getByRole('option')
    .first()
    .click()
  await form.getByRole('textbox', { name: 'Nachricht' }).fill('Synthetic inquiry for browser verification.')
  const save = form.getByRole('button', { name: 'Mit der Anfrage fortfahren' })
  await save.click()
  const authorization = form.getByRole('checkbox', { name: /Kontaktdaten/ })
  await expect(authorization).toHaveAttribute('aria-invalid', 'true')
  await expect(authorization).toBeFocused()
  await page.keyboard.press('Space')
  const savedInquiry = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/patient/inquiry-preparations') && response.request().method() === 'POST',
  )
  await save.click()
  const saved = await (await savedInquiry).json()
  expect(saved).toMatchObject({ status: 'saved-not-sent', expiresAt: expect.any(String) })
  expect(saved).not.toHaveProperty('inquiryId')
  const { expiresAt } = saved as { expiresAt: string }
  await expect(form.getByRole('status').getByRole('link', { name: 'Kontoerstellung fortsetzen' })).toBeVisible()
  for (const width of [320, 375, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: width < 640 ? 812 : 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await form.getByRole('status').screenshot({ path: `${artifacts}/saved-${width}.png` })
  }
  await form.getByRole('link', { name: 'Kontoerstellung fortsetzen' }).click()
  await expect(page).toHaveURL(/\/register\/patient\?inquiry=/)
  const germanRegistration = new URL(page.url())
  const expirationDate = new Date(expiresAt)
  const dateOptions = { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC' } as const
  await expect(page.getByText(new Intl.DateTimeFormat('de', dateOptions).format(expirationDate))).toBeVisible()
  await expect(page.getByLabel('Vorname', { exact: true })).toHaveValue('Synthetic')

  const englishRegistration = new URL(germanRegistration)
  englishRegistration.pathname = `/en${englishRegistration.pathname}`
  await page.goto(englishRegistration.href)
  await expect(page.getByText(new Intl.DateTimeFormat('en', dateOptions).format(expirationDate))).toBeVisible()
  await expect(page.getByLabel('First Name', { exact: true })).toHaveValue('Synthetic')

  await page.goto(germanRegistration.href)
  await expect(page.getByPlaceholder('patient@example.com')).toHaveValue('preparation-browser@example.test')
  await page.getByLabel('Passwort', { exact: true }).fill('SyntheticPatient123')
  await page.getByLabel('Passwort bestätigen', { exact: true }).fill('SyntheticPatient123')
  const registration = page.waitForResponse((response) => response.url().endsWith('/api/auth/register/patient'))
  await page.getByRole('button', { name: 'Patientenkonto erstellen' }).click()
  expect((await registration).status(), JSON.stringify(providerRequests)).toBe(200)
  await expect(page).toHaveURL(/patient-check-email/)
  await fixtureCommand('worker')
  const link = confirmationLinks.get('preparation-browser@example.test')
  expect(link, JSON.stringify(providerRequests)).toBeTruthy()
  expect(((await fixtureCommand('count', clinic.id)) as { totalDocs: number }).totalDocs).toBe(0)
  await fixtureCommand('pending', clinic.id)
  const otherDevice = await browser.newContext({ baseURL: origin, viewport: { width: 1024, height: 900 } })
  try {
    await setCookieConsent(otherDevice)
    const other = await otherDevice.newPage()
    const otherIssues = createBrowserIssueCollector(other, {
      ignoredConsoleErrors: [/Failed to load resource.*40[034]/, /net::ERR_FAILED/],
    })
    await other.goto(link!)
    const held = other.waitForResponse((response) =>
      response.url().endsWith('/api/patient/inquiry-preparations/submit'),
    )
    await confirmInquiryPreparationEmail(other)
    await expect(other).toHaveURL(/\/patient\/inquiries$/)
    const receipt = await (await held).json()
    expect(receipt).toMatchObject({ status: 'selection-invalid', field: 'doctor', expiresAt })
    const heldInquiry = other
      .getByRole('region', { name: 'Versandstatus der Anfragen' })
      .getByRole('listitem')
      .filter({ hasText: clinic.name })
    const statuses = heldInquiry.getByRole('status')
    await expect(statuses).toHaveCount(2)
    await expect(statuses.last()).toBeVisible()
    await expect(statuses.last()).toHaveText(/\S/)
    await expect(heldInquiry.locator('time')).toBeVisible()
    await expect(heldInquiry.locator('time')).toHaveAttribute('datetime', expiresAt)
    await expect(heldInquiry.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(0)
    expect(((await fixtureCommand('count', clinic.id)) as { totalDocs: number }).totalDocs).toBe(0)
    await fixtureCommand('approved', clinic.id)
    await other.reload()
    await expect(other.getByRole('region', { name: 'Versandstatus der Anfragen' }).locator('time')).toHaveAttribute(
      'datetime',
      expiresAt,
    )
    for (const width of [320, 375, 640, 768, 1024]) {
      await other.setViewportSize({ width, height: width < 640 ? 812 : 900 })
      await expect(other.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
      expect(await other.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await other.screenshot({ path: `${artifacts}/retry-${width}.png`, fullPage: true })
    }
    await other.setViewportSize({ width: 375, height: 400 })
    await other.getByRole('button', { name: 'Erneut versuchen', exact: true }).scrollIntoViewIfNeeded()
    await expect(other.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
    await other.screenshot({ path: `${artifacts}/retry-short-height.png`, fullPage: true })
    await other.setViewportSize({ width: 1024, height: 900 })
    await other.reload()
    await expect(other.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
    await other.route(
      '**/api/patient/inquiry-preparations/submit',
      (route) => {
        const { attemptKey } = route.request().postDataJSON()
        const { reference, firstAttemptAt, authorizedAt, clinicName } = receipt
        return route.fulfill({
          json: { reference, firstAttemptAt, authorizedAt, clinicName, expiresAt, attemptKey, status: 'try-again' },
        })
      },
      { times: 1 },
    )
    await other.getByRole('button', { name: 'Erneut versuchen', exact: true }).click()
    await expect(other.getByRole('region', { name: 'Versandstatus der Anfragen' }).getByRole('alert')).toBeVisible()
    let readsUnavailable = true
    await other.route('**/api/patient/inquiry-preparations', async (route) => {
      if (readsUnavailable) await route.abort('failed')
      else await route.continue()
    })
    await other.route(
      '**/api/patient/inquiry-preparations/submit',
      async (route) => {
        const response = await route.fetch()
        expect(response.status()).toBe(200)
        await route.abort('failed')
      },
      { times: 1 },
    )
    await other.getByRole('button', { name: 'Erneut versuchen', exact: true }).focus()
    await other.keyboard.press('Enter')
    const notices = other.getByRole('region', { name: 'Versandstatus der Anfragen' })
    await expect(notices.getByRole('button', { name: 'Status prüfen' })).toBeEnabled()
    await expect(other.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(0)
    expect(((await fixtureCommand('count', clinic.id)) as { totalDocs: number }).totalDocs).toBe(1)
    for (const width of [320, 375, 640, 768, 1024]) {
      await other.setViewportSize({ width, height: width < 640 ? 640 : 900 })
      expect(await other.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await other.screenshot({ path: `${artifacts}/unknown-outcome-${width}.png`, fullPage: true })
    }
    readsUnavailable = false
    await other.getByRole('button', { name: 'Status prüfen', exact: true }).focus()
    await other.keyboard.press('Enter')
    await expect(other.getByRole('status').filter({ hasText: clinic.name })).toBeVisible()
    await expect(other.getByRole('button', { name: 'Status prüfen', exact: true })).toHaveCount(0)
    await expect(other.getByText(clinic.name, { exact: true }).first()).toBeVisible()
    await other.screenshot({ path: `${artifacts}/submitted-desktop.png`, fullPage: true })
    await other.reload()
    expect(((await fixtureCommand('count', clinic.id)) as { totalDocs: number }).totalDocs).toBe(1)
    await expectNoBrowserIssues(otherIssues)
  } finally {
    await otherDevice.close()
  }
  await expectNoBrowserIssues(issues)
})

test('keeps an English saved inquiry through sign-in and submits directly as a patient in either language', async ({
  page,
  browser,
  context,
}) => {
  const clinic = runtime.clinics[0]!
  const email = `english-preparation-browser-${randomUUID()}@example.test`
  const treatment = (await fixtureCommand('treatment', clinic.id)) as {
    id: number
    labels: Record<'de' | 'en', string>
  }
  const count = async () => ((await fixtureCommand('count', clinic.id)) as { totalDocs: number }).totalDocs
  const before = await count()
  runtime.existingUser(email)
  await setCookieConsent(context)
  const issues = createBrowserIssueCollector(page)
  await page.setViewportSize({ width: 320, height: 812 })
  await page.goto(`/en/clinics/${clinic.slug}`)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  const form = page.getByRole('form', { name: 'Clinic appointment request' })
  const save = form.getByRole('button', { name: 'Continue with inquiry' })
  await form.getByRole('textbox', { name: 'Message' }).fill('Synthetic English preparation.')
  await save.click()
  const firstName = form.getByRole('textbox', { name: 'First Name' })
  await expect(firstName).toBeFocused()
  await expect(firstName).toHaveAttribute('aria-invalid', 'true')
  await firstName.fill('English')
  await form.getByRole('textbox', { name: 'Last Name' }).fill('Patient')
  await form.getByRole('textbox', { name: 'Phone Number' }).fill('+493000000081')
  await form.getByRole('textbox', { name: 'Email' }).fill(email)
  await form.getByRole('combobox', { name: 'Doctor', exact: true }).click()
  await page.getByRole('dialog', { name: 'Search doctor options' }).getByRole('option').first().click()
  await form.getByRole('checkbox', { name: /process my contact details/ }).check()
  await save.click()
  const continueRegistration = form.getByRole('status').getByRole('link', { name: 'Continue account creation' })
  await expect(continueRegistration).toHaveAttribute('href', /^\/en\/register\/patient\?inquiry=/)
  await expect(form.getByRole('button', { name: 'Inquiry saved, not sent' })).toBeDisabled()
  expect(await count()).toBe(before)
  await form.getByRole('status').screenshot({ path: `${artifacts}/saved-en-320.png` })
  await continueRegistration.click()
  await expect(page.getByRole('textbox', { name: 'First Name' })).toHaveValue('English')
  await page.getByRole('link', { name: 'Sign in here' }).click()
  await expect(page).toHaveURL(/\/en\/login\/patient\?inquiry=/)
  await expect(page.getByRole('textbox', { name: 'Email', exact: true })).toHaveValue(email)
  await page.getByLabel('Password', { exact: true }).fill('SyntheticPatient123')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/en\/patient\/inquiries$/)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect.poll(count).toBe(before + 1)

  for (const [locale, formName, treatmentLabel, messageLabel, sendLabel, detailLabel, consent] of [
    [
      'en',
      'Clinic appointment request',
      'Treatment',
      'Message',
      'Send inquiry',
      'View in My inquiries',
      /process my contact details/,
    ],
    [
      'de',
      'Klinikanfrage',
      'Behandlung',
      'Nachricht',
      'Anfrage senden',
      'Unter „Meine Anfragen“ ansehen',
      /Kontaktdaten/,
    ],
  ] as const) {
    const prefix = locale === 'en' ? '/en' : ''
    await page.goto(`${prefix}/clinics/${clinic.slug}`)
    const form = page.getByRole('form', { name: formName })
    await form.getByRole('combobox', { name: treatmentLabel, exact: true }).click()
    await page.getByRole('dialog').getByRole('option', { name: treatment.labels[locale], exact: true }).click()
    const message = form.getByRole('textbox', { name: messageLabel })
    await form.getByRole('checkbox', { name: consent }).check()
    const send = form.getByRole('button', { name: sendLabel })
    await send.click()
    await expect(message).toHaveAttribute('aria-invalid', 'true')
    await expect(message).toBeFocused()
    await message.fill(`Synthetic ${locale} patient inquiry.`)
    const submission = page.waitForResponse(
      (response) => response.url().endsWith('/api/patient/inquiries') && response.request().method() === 'POST',
    )
    await send.click()
    const response = await submission
    expect(response.status()).toBe(201)
    const { inquiry } = (await response.json()) as { inquiry: { id: string } }
    const detailLink = form.getByRole('status').getByRole('link', { name: detailLabel })
    await expect(detailLink).toHaveAttribute('href', `${prefix}/patient/inquiries/${inquiry.id}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await form.getByRole('status').screenshot({ path: `${artifacts}/submitted-${locale}-320.png` })

    await detailLink.click()
    await expect(page).toHaveURL(new URL(`${prefix}/patient/inquiries/${inquiry.id}`, origin).href)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await expect(
      page
        .getByRole('region')
        .filter({ has: page.getByRole('heading', { name: clinic.name }) })
        .getByText(treatment.labels[locale], { exact: true }),
    ).toBeVisible()
    const request = page.getByText(locale === 'de' ? 'Ursprüngliche Anfrage' : 'Original request', { exact: true })
    await request.click()
    await expect(page.getByText(`Synthetic ${locale} patient inquiry.`, { exact: true }).last()).toBeVisible()
    for (const width of [320, 375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 812 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await page.screenshot({ path: `${artifacts}/conversation-${locale}-${width}.png`, fullPage: true })
    }
    await page.setViewportSize({ width: 375, height: 400 })
    await page.getByRole('button', { name: new RegExp(`, ${locale.toUpperCase()}$`) }).click()
    const otherLocale = locale === 'de' ? 'en' : 'de'
    const otherPrefix = otherLocale === 'en' ? '/en' : ''
    await page.getByRole('link', { name: otherLocale === 'en' ? 'English' : 'Deutsch', exact: true }).click()
    await expect(page).toHaveURL(new URL(`${otherPrefix}/patient/inquiries/${inquiry.id}`, origin).href)
    await expect(page.locator('html')).toHaveAttribute('lang', otherLocale)
    await expect(
      page
        .getByRole('region')
        .filter({ has: page.getByRole('heading', { name: clinic.name }) })
        .getByText(treatment.labels[otherLocale], { exact: true }),
    ).toBeVisible()
    await page.getByText(otherLocale === 'de' ? 'Ursprüngliche Anfrage' : 'Original request', { exact: true }).click()
    await expect(page.getByText(`Synthetic ${locale} patient inquiry.`, { exact: true }).last()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifacts}/conversation-${otherLocale}-short-height.png`, fullPage: true })

    await page.goto(`${prefix}/patient/inquiries`)
    const queueEntry = page.locator(`a[href="${prefix}/patient/inquiries/${inquiry.id}"]`)
    await expect(queueEntry.getByText(treatment.labels[locale], { exact: true })).toBeVisible()
    await queueEntry.click()
    await expect(page).toHaveURL(new URL(`${prefix}/patient/inquiries/${inquiry.id}`, origin).href)

    const reportTrigger = page.getByRole('button', {
      name: locale === 'de' ? 'Konversation melden' : 'Report conversation',
    })
    const dialog = page.getByRole('dialog')
    const heading = dialog.getByRole('heading', { level: 2 })
    const close = dialog.getByRole('button', { name: locale === 'de' ? 'Schließen' : 'Close', exact: true })
    const expectShortDialog = async () => {
      await expect(dialog).toHaveAttribute('aria-modal', 'true')
      await expect(heading).toBeVisible()
      const title = (await heading.boundingBox())!
      const button = (await close.boundingBox())!
      expect(title.x + title.width).toBeLessThanOrEqual(button.x)
    }
    await reportTrigger.focus()
    await page.keyboard.press('Enter')
    await expectShortDialog()
    await page.keyboard.press('Escape')
    await expect(reportTrigger).toBeFocused()
    await reportTrigger.click()
    await dialog.locator('select').selectOption('privacy-concern')
    const reportReceipt = page.waitForResponse(
      (result) => new URL(result.url()).pathname === '/api/patient/inquiries/report',
    )
    await dialog.locator('button[type=submit]').click()
    expect((await reportReceipt).status()).toBe(201)
    await expect(heading).toBeFocused()
    await expectShortDialog()
    await dialog.screenshot({ path: `${artifacts}/report-${locale}-375x400.png` })
    await close.click()

    const clinicMessage = (await fixtureCommand('clinic-message', inquiry.id)) as { id: string; text: string }
    await page.reload()
    const messageItem = page.getByRole('article').filter({ hasText: clinicMessage.text })
    await messageItem.getByRole('button').click()
    await page.getByRole('menuitem', { name: locale === 'de' ? 'Nachricht melden' : 'Report message' }).click()
    await expect(dialog.getByText(clinicMessage.text, { exact: true })).toBeVisible()
    await dialog.locator('select').selectOption('privacy-concern')
    const messageReceipt = page.waitForResponse(
      (result) =>
        new URL(result.url()).pathname === '/api/patient/inquiries/report' && result.request().method() === 'POST',
    )
    await dialog.locator('button[type=submit]').click()
    const acceptedMessage = await messageReceipt
    expect(acceptedMessage.status()).toBe(201)
    expect(acceptedMessage.request().postDataJSON()).toMatchObject({
      inquiryId: String(inquiry.id),
      targetId: clinicMessage.id,
      targetType: 'message',
    })
    expect(await acceptedMessage.json()).toMatchObject({ received: true, reportId: expect.any(String) })
    await expect(heading).toBeFocused()
    await expect(dialog.locator('button[type=submit]')).toHaveCount(0)
    await dialog.screenshot({ path: `${artifacts}/report-message-${locale}-375x400.png` })
    await close.click()
    await page.reload()
    await expect(messageItem.getByText(clinicMessage.text, { exact: true })).toBeVisible()

    await fixtureCommand('restrict', inquiry.id)
    await page.reload()
    await page.getByRole('button', { name: locale === 'de' ? 'Einspruch einlegen' : 'Appeal decision' }).click()
    await expectShortDialog()
    await expect(dialog.getByRole('textbox')).toBeFocused()
    await dialog.getByRole('textbox').fill(`Synthetic appeal ${locale}`)
    const appealReceipt = page.waitForResponse(
      (result) => new URL(result.url()).pathname === '/api/patient/inquiries/appeal',
    )
    await dialog.locator('button[type=submit]').click()
    const result = await appealReceipt
    expect(result.ok()).toBe(true)
    expect(await result.json()).toMatchObject({ submitted: true })
    await expect(heading).toBeFocused()
    await expectShortDialog()
    await dialog.screenshot({ path: `${artifacts}/appeal-${locale}-375x400.png` })
    await close.click()
    await expect(dialog).toHaveCount(0)

    const signedOut = await browser.newContext({ baseURL: origin })
    try {
      const privateDetail = await signedOut.newPage()
      await privateDetail.goto(`${prefix}/patient/inquiries/${inquiry.id}`)
      const loginUrl = new URL(privateDetail.url())
      expect(loginUrl.pathname).toBe(`${prefix}/login/patient`)
      expect(loginUrl.searchParams.get('next')).toBe(`${prefix}/patient/inquiries/${inquiry.id}`)
    } finally {
      await signedOut.close()
    }
  }

  expect(await count()).toBe(before + 3)
  await expectNoBrowserIssues(issues)
})
