import { expect, test, type Page } from '@playwright/test'
import { setTimeout as delay } from 'node:timers/promises'
import { setCookieConsent } from '../helpers/cookieConsent'
import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { confirmInquiryPreparationEmail } from '../helpers/confirmInquiryPreparationEmail'
import { expectInquiryCorrection, simulateRecoverableRetry } from '../helpers/inquiryPreparationNotices'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'
import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'
type Clinic = { id: number; slug: string; name: string; doctorId: number | string }

const origin = resolvePlaywrightBaseURL()
const artifacts = 'output/playwright/inquiry-preparation-multiple'
const runtime = registerInquiryPreparationRuntime({ origin, artifacts, clinicCount: 3 })
const { fixtureCommand, confirmationLinks, providerRequests } = runtime

async function fillPreparation(page: Page, clinic: Clinic, email: string, message: string) {
  await page.goto(`/clinics/${clinic.slug}`)
  const form = page.getByRole('form', { name: 'Klinikanfrage' })
  await form.getByRole('combobox', { name: 'Arzt', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Nach einer Ärztin oder einem Arzt suchen' })
    .getByRole('option')
    .first()
    .click()
  await form.getByRole('textbox', { name: 'Vorname' }).fill('Synthetic')
  await form.getByRole('textbox', { name: 'Nachname' }).fill('Patient')
  await form.getByRole('textbox', { name: 'Telefonnummer' }).fill('+493000000081')
  await form.getByRole('textbox', { name: 'E-Mail' }).fill(email)
  await form.getByRole('textbox', { name: 'Nachricht' }).fill(message)
  return form
}

test('retains both first inquiries saved concurrently from separate tabs', async ({ page, context }) => {
  const [clinic, clinicB] = runtime.clinics as [Clinic, Clinic]
  const other = await context.newPage()
  const issues = [createBrowserIssueCollector(page), createBrowserIssueCollector(other)]
  const email = 'parallel-first-browser@example.test'
  await setCookieConsent(context)
  const forms = await Promise.all([
    fillPreparation(page, clinic, email, 'Synthetic first-tab inquiry.'),
    fillPreparation(other, clinicB, email, 'Synthetic second-tab inquiry.'),
  ])
  for (const form of forms) await form.getByRole('checkbox', { name: /Kontaktdaten/ }).check()
  let reached!: () => void
  let release!: () => void
  let secondReached!: () => void
  const firstRequest = new Promise<void>((resolve) => {
    reached = resolve
  })
  const firstReleased = new Promise<void>((resolve) => {
    release = resolve
  })
  const secondRequest = new Promise<void>((resolve) => {
    secondReached = resolve
  })
  let requests = 0
  await context.route('**/api/patient/inquiry-preparations', async (route) => {
    const headers = await route.request().allHeaders()
    if (++requests === 1) {
      reached()
      await firstReleased
    } else secondReached()
    const response = await route.fetch({ headers: { ...headers, cookie: headers.cookie ?? '' } })
    await route.fulfill({ response })
  })
  await forms[0]!.getByRole('button', { name: 'Mit der Anfrage fortfahren' }).click()
  await firstRequest
  try {
    await forms[1]!.getByRole('button', { name: 'Mit der Anfrage fortfahren' }).click()
    await Promise.race([secondRequest, delay(1500)])
  } finally {
    release()
  }
  for (const form of forms)
    await expect(form.getByRole('status').getByRole('link', { name: 'Kontoerstellung fortsetzen' })).toBeVisible()
  await context.unroute('**/api/patient/inquiry-preparations')
  for (const [index, tab] of [page, other].entries()) {
    await tab.setViewportSize({ width: 375, height: 812 })
    await tab.getByRole('link', { name: 'Kontoerstellung fortsetzen' }).click()
    await expect(tab).toHaveURL(/\/register\/patient\?inquiry=/)
    await tab.reload()
    await expect(tab.locator('html')).toHaveAttribute('lang', 'de')
    const main = tab.getByRole('main')
    await expect(main.getByText(/\d{1,2}\.\d{1,2}\.\d{2}.*UTC/)).toBeVisible()
    const registration = main.getByRole('form')
    await expect(registration.locator('input[name="email"]')).toHaveValue(email)
    await expect(registration.locator('input[name="firstName"]')).toHaveValue('Synthetic')
    await tab.screenshot({ path: `${artifacts}/parallel-first-${index + 1}-375.png`, fullPage: true })
  }
  for (const collector of issues) await expectNoBrowserIssues(collector)
})

test('keeps the form available without sending when safe browser coordination is unavailable', async ({
  page,
  context,
}) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }))
  await setCookieConsent(context)
  const issues = createBrowserIssueCollector(page)
  const form = await fillPreparation(
    page,
    runtime.clinics[0]!,
    'unsupported-browser@example.test',
    'Synthetic unsaved inquiry.',
  )
  await form.getByRole('checkbox', { name: /Kontaktdaten/ }).check()
  let requests = 0
  context.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/patient/inquiry-preparations') requests++
  })
  await form.getByRole('button', { name: 'Mit der Anfrage fortfahren' }).click()
  const error = form.getByRole('alert')
  await expect(error).toBeVisible()
  expect(requests).toBe(0)
  await expect(form.getByRole('textbox', { name: 'Nachricht' })).toHaveValue('Synthetic unsaved inquiry.')
  for (const width of [320, 375, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: width < 640 ? 812 : 900 })
    await error.scrollIntoViewIfNeeded()
    await expect(error).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifacts}/unsupported-browser-${width}.png`, fullPage: true })
    if (width === 375) await form.screenshot({ path: `${artifacts}/unsupported-browser-form-375.png` })
  }
  await page.setViewportSize({ width: 375, height: 400 })
  await error.scrollIntoViewIfNeeded()
  await expect(error).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('keeps multiple clinic outcomes separate and retries only the selected failure with a keyboard', async ({
  page,
  browser,
  context,
}) => {
  const [clinic, clinicB, clinicC] = runtime.clinics as [Clinic, Clinic, Clinic]
  const issues = createBrowserIssueCollector(page)
  await setCookieConsent(context)
  await page.setViewportSize({ width: 375, height: 812 })
  const email = 'multiple-browser@example.test'
  async function prepare(destination: typeof clinic, message: string) {
    const form = await fillPreparation(page, destination, email, message)
    await form.getByRole('button', { name: 'Mit der Anfrage fortfahren' }).click()
    await expect(form.getByRole('checkbox', { name: /Kontaktdaten/ })).toHaveAttribute('aria-invalid', 'true')
    await form.getByRole('checkbox', { name: /Kontaktdaten/ }).focus()
    await page.keyboard.press('Space')
    await form.getByRole('button', { name: 'Mit der Anfrage fortfahren' }).click()
    await expect(form.getByRole('status').getByRole('link', { name: 'Kontoerstellung fortsetzen' })).toBeVisible()
  }
  await prepare(clinic, 'Synthetic separately authorized inquiry for clinic A.')
  await prepare(clinicB, 'Synthetic separately authorized inquiry for clinic B.')
  await prepare(clinicC, 'Synthetic separately authorized inquiry for clinic C.')
  await page.getByRole('link', { name: 'Kontoerstellung fortsetzen' }).click()
  await page.getByLabel('Passwort', { exact: true }).fill('SyntheticPatient123')
  await page.getByLabel('Passwort bestätigen', { exact: true }).fill('SyntheticPatient123')
  await page.getByRole('button', { name: 'Patientenkonto erstellen' }).click()
  await expect(page).toHaveURL(/patient-check-email/)
  await fixtureCommand('worker')
  const link = confirmationLinks.get(email)
  expect(link, JSON.stringify(providerRequests)).toBeTruthy()
  await fixtureCommand('pending', clinicB.id)
  await fixtureCommand('pending', clinicC.id)
  const otherDevice = await browser.newContext({ baseURL: origin, viewport: { width: 375, height: 812 } })
  try {
    await setCookieConsent(otherDevice)
    const other = await otherDevice.newPage()
    const otherIssues = createBrowserIssueCollector(other, {
      ignoredConsoleErrors: [/Failed to load resource.*40[034]/],
    })
    await other.goto(link!)
    const held = other.waitForResponse(
      async (response) =>
        response.url().endsWith('/api/patient/inquiry-preparations/submit') &&
        (await response.json()).clinicName === clinicB.name,
    )
    await confirmInquiryPreparationEmail(other)
    await expect(other).toHaveURL(/\/patient\/inquiries$/)
    const notices = other.getByRole('region', { name: 'Versandstatus der Anfragen' })
    const noticeB = notices.getByRole('listitem').filter({ hasText: clinicB.name })
    const noticeC = notices.getByRole('listitem').filter({ hasText: clinicC.name })
    const receipt = await (await held).json()
    expect(receipt).toMatchObject({ status: 'selection-invalid', field: 'doctor' })
    await expectInquiryCorrection(other, clinicB.name, receipt.expiresAt)
    await expectInquiryCorrection(other, clinicC.name)
    await fixtureCommand('approved', clinicB.id)
    await fixtureCommand('approved', clinicC.id)
    await other.reload()
    await expect(notices.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(2)
    await simulateRecoverableRetry(other, receipt)
    await expect(other.getByText(clinic.name, { exact: true }).first()).toBeVisible()
    await noticeB.getByRole('button', { name: 'Erneut versuchen', exact: true }).focus()
    await other.keyboard.press('Enter')
    await expect(noticeB.getByRole('alert')).toBeVisible()
    await expect(noticeC.getByRole('alert')).toHaveCount(0)
    for (const width of [320, 375, 640, 768, 1024]) {
      await other.setViewportSize({ width, height: width < 640 ? 812 : 900 })
      expect(await other.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await noticeC.getByRole('button', { name: 'Erneut versuchen', exact: true }).scrollIntoViewIfNeeded()
      await expect(noticeC.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
      await other.screenshot({ path: `${artifacts}/mixed-${width}.png`, fullPage: true })
    }
    await other.setViewportSize({ width: 375, height: 400 })
    await noticeB.getByRole('button', { name: 'Erneut versuchen', exact: true }).scrollIntoViewIfNeeded()
    await expect(noticeB.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
    await other.screenshot({ path: `${artifacts}/mixed-short-height.png`, fullPage: true })
    await noticeB.getByRole('button', { name: 'Erneut versuchen', exact: true }).focus()
    await other.keyboard.press('Enter')
    await expect(other.getByRole('status').filter({ hasText: clinicB.name })).toBeVisible()
    await expect(noticeB.getByRole('button')).toHaveCount(0)
    await expect(noticeC.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
    await expect(other.getByText(clinicB.name, { exact: true }).first()).toBeVisible()
    await other.reload()
    await expect(notices.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(1)
    await other.setViewportSize({ width: 1024, height: 900 })
    await other.screenshot({ path: `${artifacts}/independent-retry-desktop.png`, fullPage: true })
    for (const destination of [clinic, clinicB])
      expect(((await fixtureCommand('count', destination.id)) as { totalDocs: number }).totalDocs).toBe(1)
    expect(((await fixtureCommand('count', clinicC.id)) as { totalDocs: number }).totalDocs).toBe(0)

    const queueLinkFor = (name: string) =>
      other.locator('a[data-inquiry-id]').filter({ has: other.getByText(name, { exact: true }) })
    const affectedPath = (await queueLinkFor(clinic.name).getAttribute('href'))!
    const healthyPath = (await queueLinkFor(clinicB.name).getAttribute('href'))!
    await fixtureCommand('trash-clinic', clinic.id)
    try {
      await other.setViewportSize({ width: 375, height: 812 })
      const inquiryLink = (path: string) => other.locator(`a[data-inquiry-id][href="${path}"]`)
      await other.evaluate(() => window.dispatchEvent(new Event('focus')))
      await queueLinkFor('Klinik nicht verfügbar').and(inquiryLink(affectedPath)).click()
      await expect(other).toHaveURL(new URL(affectedPath, origin).href)
      await expect(other.locator('[data-messaging-unavailable]')).toHaveAttribute('role', 'status')
      const conversation = other.getByRole('region', { name: 'Klinik nicht verfügbar' })
      await conversation.getByText('Ursprüngliche Anfrage', { exact: true }).click()
      await expect(
        conversation.getByText('Synthetic separately authorized inquiry for clinic A.', { exact: true }),
      ).toBeVisible()
      await other.screenshot({ path: `${artifacts}/retained-inquiry-375.png`, fullPage: true })

      const report = conversation.getByRole('button', { name: 'Konversation melden' })
      for (const [width, height] of [
        [320, 568],
        [375, 420],
        [640, 760],
        [768, 840],
        [1024, 800],
      ] as const) {
        await other.setViewportSize({ width, height })
        await report.focus()
        await other.keyboard.press('Enter')
        await expect(other.getByRole('dialog')).toBeVisible()
        await other.keyboard.press('Escape')
        await expect(report).toBeFocused()
        expect(await other.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      }

      await other.goto('/patient/inquiries')
      await inquiryLink(healthyPath).click()
      await expect(other).toHaveURL(new URL(healthyPath, origin).href)
      await expect(other.getByRole('heading', { name: clinicB.name })).toBeVisible()
      await other.goto(affectedPath)
      await expect(other.locator('[data-messaging-unavailable]')).toBeVisible()
    } finally {
      await fixtureCommand('restore-clinic', clinic.id)
    }
    await expectNoBrowserIssues(otherIssues)
  } finally {
    await otherDevice.close()
  }
  await expectNoBrowserIssues(issues)
})
