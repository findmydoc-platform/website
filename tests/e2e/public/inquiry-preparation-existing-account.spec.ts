import { expect, test } from '@playwright/test'
import { setCookieConsent } from '../helpers/cookieConsent'
import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { confirmInquiryPreparationEmail } from '../helpers/confirmInquiryPreparationEmail'
import { expectInquiryCorrection } from '../helpers/inquiryPreparationNotices'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'

const origin = `http://localhost:${process.env.INQUIRY_BROWSER_PORT ?? '3000'}`
const artifacts = 'output/playwright/inquiry-existing-account'
const { clinics, fixtureCommand, confirmationLinks, existingUser } = registerInquiryPreparationRuntime({
  origin,
  artifacts,
})

async function prepare(page: import('@playwright/test').Page, email: string) {
  await page.goto(`/clinics/${clinics[0]!.slug}`)
  const form = page.getByRole('form', { name: 'Klinikanfrage' })
  await form.getByRole('textbox', { name: 'Vorname' }).fill('Entered')
  await form.getByRole('textbox', { name: 'Nachname' }).fill('Details')
  await form.getByRole('textbox', { name: 'Telefonnummer' }).fill('+493000000090')
  await form.getByRole('textbox', { name: 'E-Mail' }).fill(email)
  await form.getByRole('combobox', { name: 'Arzt', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Nach einer Ärztin oder einem Arzt suchen' })
    .getByRole('option')
    .first()
    .click()
  await form.getByRole('textbox', { name: 'Nachricht' }).fill('Synthetic existing-account browser inquiry.')
  await form.getByRole('checkbox', { name: /Kontaktdaten/ }).check()
  await form.getByRole('button', { name: 'Mit der Anfrage fortfahren' }).click()
  await expect(form.getByRole('status').getByRole('link', { name: 'Kontoerstellung fortsetzen' })).toBeVisible()
  await form.getByRole('link', { name: 'Kontoerstellung fortsetzen' }).click()
}

test('existing patient keeps inquiry details through sign-in and recovery navigation, then deliberately retries', async ({
  page,
  context,
}) => {
  existingUser('existing-browser@example.test')
  await setCookieConsent(context)
  const issues = createBrowserIssueCollector(page, { ignoredConsoleErrors: [/Failed to load resource.*40[0134]/] })
  await page.setViewportSize({ width: 375, height: 812 })
  await prepare(page, 'existing-browser@example.test')
  await page.getByRole('link', { name: 'Hier anmelden' }).click()
  await expect(page).toHaveURL(/\/login\/patient/)
  await expect(page.getByLabel('E-Mail', { exact: true })).toHaveValue('existing-browser@example.test')
  const savedInquiryNotice = page.getByRole('main').getByRole('status').filter({ hasText: /\S/ })
  await expect(savedInquiryNotice).toContainText(/\d{1,2}\.\d{1,2}\.\d{2}.*UTC/)
  await page.getByRole('link', { name: 'Passwort vergessen?' }).click()
  await expect(page).toHaveURL(/\/auth\/password\/reset/)
  await expect(page.getByLabel('E-Mail-Adresse', { exact: true })).toHaveValue('existing-browser@example.test')
  await expect(savedInquiryNotice).toBeVisible()
  for (const width of [320, 375, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifacts}/recovery-${width}.png`, fullPage: true })
  }
  await page.getByRole('link', { name: 'Anmeldung für Patienten' }).click()
  await expect(page).toHaveURL(/\/login\/patient/)
  await expect(page.getByLabel('E-Mail', { exact: true })).toHaveValue('existing-browser@example.test')
  for (const width of [320, 375, 640, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.screenshot({ path: `${artifacts}/login-${width}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 375, height: 400 })
  await page.getByLabel('Passwort', { exact: true }).fill('WrongSyntheticPassword')
  const rejectedLogin = page.waitForResponse((response) => response.url().endsWith('/api/auth/login'))
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  expect((await rejectedLogin).status()).toBe(401)
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible()
  await page.getByLabel('Passwort', { exact: true }).focus()
  await page.screenshot({ path: `${artifacts}/login-short-height.png`, fullPage: true })
  await page.setViewportSize({ width: 375, height: 812 })
  await fixtureCommand('pending', clinics[0]!.id)
  await page.getByLabel('Passwort', { exact: true }).fill('SyntheticPatient123')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/patient\/inquiries$/)
  await expect(page.getByRole('region', { name: 'Versandstatus der Anfragen' })).toContainText(clinics[0]!.name)
  await expectInquiryCorrection(page, clinics[0]!.name)
  await fixtureCommand('approved', clinics[0]!.id)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Erneut versuchen', exact: true })).toBeVisible()
  await page.screenshot({ path: `${artifacts}/retry-mobile.png`, fullPage: true })
  await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(
    page
      .getByRole('region', { name: 'Liste der Patientenanfragen' })
      .getByRole('link')
      .filter({ hasText: clinics[0]!.name }),
  ).toHaveAttribute('href', /^\/patient\/inquiries\//)
  await expect(page.getByText(clinics[0]!.name, { exact: true }).first()).toBeVisible()
  await page.setViewportSize({ width: 1024, height: 900 })
  await page.screenshot({ path: `${artifacts}/submitted-desktop.png`, fullPage: true })
  await page.reload()
  expect(((await fixtureCommand('count', clinics[0]!.id)) as { totalDocs: number }).totalDocs).toBe(1)
  await expectNoBrowserIssues(issues)
})

test('existing unverified patient confirms on another device and proves their unchanged password before handoff', async ({
  page,
  context,
  browser,
}) => {
  existingUser('unverified-browser@example.test', false)
  const before = ((await fixtureCommand('count', clinics[0]!.id)) as { totalDocs: number }).totalDocs
  await setCookieConsent(context)
  await prepare(page, 'unverified-browser@example.test')
  await page.getByLabel('Passwort', { exact: true }).fill('IgnoredRegistrationPassword')
  await page.getByLabel('Passwort bestätigen', { exact: true }).fill('IgnoredRegistrationPassword')
  await page.getByRole('button', { name: 'Patientenkonto erstellen' }).click()
  await expect(page).toHaveURL(/patient-check-email/)
  await fixtureCommand('worker')
  const link = confirmationLinks.get('unverified-browser@example.test')
  expect(link).toBeTruthy()
  const otherDevice = await browser.newContext({ baseURL: origin, viewport: { width: 375, height: 812 } })
  try {
    await setCookieConsent(otherDevice)
    const other = await otherDevice.newPage()
    const issues = createBrowserIssueCollector(other)
    await other.goto(link!)
    await confirmInquiryPreparationEmail(other)
    await expect(other).toHaveURL(/\/patient\/inquiries$/)
    await expect(other.getByRole('link', { name: 'Anmelden und Anfrage senden' })).toBeVisible()
    await expect(other.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0)
    for (const width of [320, 375, 640, 768, 1024]) {
      await other.setViewportSize({ width, height: 900 })
      expect(await other.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await other.screenshot({ path: `${artifacts}/password-proof-${width}.png`, fullPage: true })
    }
    await other.getByRole('link', { name: 'Anmelden und Anfrage senden' }).click()
    await expect(other).toHaveURL(/\/login\/patient/)
    await other.getByLabel('Passwort', { exact: true }).fill('SyntheticPatient123')
    await other.getByRole('button', { name: 'Anmelden', exact: true }).click()
    await expect(other).toHaveURL(/\/patient\/inquiries$/)
    const sentInquiry = other
      .getByRole('region', { name: 'Liste der Patientenanfragen' })
      .getByRole('link')
      .filter({ hasText: clinics[0]!.name })
    await expect(sentInquiry).toBeVisible()
    await expect(sentInquiry).toHaveAttribute('href', /^\/patient\/inquiries\//)
    await expect(other.getByRole('link', { name: 'Anmelden und Anfrage senden' })).toHaveCount(0)
    await expect(other.getByRole('button', { name: 'Erneut versuchen' })).toHaveCount(0)
    expect(((await fixtureCommand('count', clinics[0]!.id)) as { totalDocs: number }).totalDocs).toBe(before + 1)
    await expectNoBrowserIssues(issues)
  } finally {
    await otherDevice.close()
  }
})
