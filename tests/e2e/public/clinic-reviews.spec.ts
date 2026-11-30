import { expect, test } from '@playwright/test'

import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'
import { createBrowserIssueCollector, expectNoBrowserIssues } from '../helpers/browserIssues'
import { setCookieConsent } from '../helpers/cookieConsent'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'
import type { createClinicReviewBrowserFixture } from '../../fixtures/createClinicReviewBrowserFixture'

const origin = resolvePlaywrightBaseURL()
const artifacts = 'output/playwright/clinic-reviews'
const runtime = registerInquiryPreparationRuntime({
  origin,
  artifacts,
  clinicCount: 0,
  templateKind: 'empty',
  setupTimeoutMs: 360_000,
})
let fixture: Awaited<ReturnType<typeof createClinicReviewBrowserFixture>>

test.beforeAll(async () => {
  fixture = (await runtime.fixtureCommand('review-profile')) as typeof fixture
})

test.beforeEach(async ({ context }) => {
  await setCookieConsent(context)
})

const locales = [
  {
    locale: 'de',
    prefix: '',
    signIn: 'Anmelden',
    email: 'E-Mail',
    secretField: 'Passwort', // pragma: allowlist secret
    write: 'Bewertung schreiben',
    doctor: 'Ärztin oder Arzt',
    treatment: 'Behandlung',
    rating: 'Bewertung (1 bis 5 Sterne)',
    comment: 'Bewertungstext',
    submit: 'Bewertung absenden',
    reviewsTab: 'Bewertungen',
    readResponse: 'Antwort der Klinik lesen',
    report: 'Inhalt melden',
    reportReason: 'Grund',
    sendReport: 'Meldung absenden',
  },
  {
    locale: 'en',
    prefix: '/en',
    signIn: 'Sign in',
    email: 'Email',
    secretField: 'Password', // pragma: allowlist secret
    write: 'Write a review',
    doctor: 'Doctor',
    treatment: 'Treatment',
    rating: 'Rating (1 to 5 stars)',
    comment: 'Review text',
    submit: 'Submit review',
    reviewsTab: 'Reviews',
    readResponse: 'Read the clinic’s response',
    report: 'Report content',
    reportReason: 'Reason',
    sendReport: 'Submit report',
  },
] as const

for (const labels of locales) {
  test(`reports a published review for moderation in ${labels.locale}`, async ({ page, request }) => {
    const { locale, prefix } = labels
    const profilePath = `${prefix}/clinics/${fixture.slug}`
    const { email, supabaseUserId } = fixture.reporters[locale]
    const reportPath = `/api/reviews/${fixture.originalReviewId}/report`
    const reportReason = `Synthetic report for ${locale}.`
    const errors = createBrowserIssueCollector(page, {
      ignoredConsoleErrors: [new RegExp('status of 500 .*' + reportPath + '$')],
    })

    const anonymous = await request.post(reportPath, { data: { reason: reportReason } })
    expect(anonymous.status()).toBe(401)

    runtime.existingUser(email, true, supabaseUserId)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`${prefix}/login/patient?next=${encodeURIComponent(profilePath)}`)
    const login = page.getByRole('main')
    await login.getByLabel(labels.email, { exact: true }).fill(email)
    await login.getByLabel(labels.secretField, { exact: true }).fill('SyntheticPatient123') // pragma: allowlist secret
    await login.getByRole('button', { name: labels.signIn, exact: true }).click()
    await expect(page).toHaveURL(profilePath)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)

    const reviewsTab = page.getByRole('tab', { name: new RegExp(`^${labels.reviewsTab}`) })
    await reviewsTab.click()
    const reviews = page.getByRole('tabpanel', { name: labels.reviewsTab })
    const entry = reviews.getByRole('article').filter({ hasText: fixture.originalReview })
    await expect(reviews.getByRole('button', { name: labels.report, exact: true })).toHaveCount(1)
    await entry.getByRole('button', { name: labels.report, exact: true }).click()
    const form = entry.getByRole('form', { name: labels.report })
    const reason = form.getByRole('textbox', { name: labels.reportReason })
    const submit = form.getByRole('button', { name: labels.sendReport })
    await submit.click()
    await expect(reason).toBeFocused()
    await expect(reason).toHaveAttribute('aria-invalid', 'true')
    await expect(form.getByRole('alert')).toBeVisible()
    await form.screenshot({ path: `${artifacts}/${locale}-report-validation.png` })
    await reason.fill(reportReason)

    for (const width of [320, 375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 812 })
      await expect(submit).toBeVisible()
      expect(await form.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
      await form.screenshot({ path: `${artifacts}/${locale}-report-form-${width}.png` })
    }

    await page.setViewportSize({ width: 375, height: 400 })
    await page.route(
      (url) => url.pathname === reportPath,
      (route) => route.fulfill({ status: 500, json: { error: { code: 'UNAVAILABLE' } } }),
      { times: 1 },
    )
    await submit.focus()
    await submit.press('Enter')
    await expect(form.getByRole('alert')).toBeVisible()
    await expect(submit).toBeFocused()
    await expect(reason).toHaveValue(reportReason)

    const status = entry.getByRole('status')
    let releaseReport: (() => void) | undefined
    if (locale === 'en') {
      const pendingReport = new Promise<void>((resolve) => {
        releaseReport = resolve
      })
      await page.route(
        (url) => url.pathname === reportPath,
        async (route) => {
          await pendingReport
          await route.continue()
        },
        { times: 1 },
      )
    }
    const posted = page.waitForResponse(
      (response) => new URL(response.url()).pathname === reportPath && response.request().method() === 'POST',
    )
    await submit.press('Enter')
    if (releaseReport) {
      await expect(status).not.toBeEmpty()
      await reviewsTab.focus()
      releaseReport()
    }
    const receipt = await posted
    expect(receipt.status()).toBe(201)
    expect(receipt.headers()['cache-control']).toContain('no-store')
    await expect(status).toBeVisible()
    await expect(status).not.toBeEmpty()
    await expect(locale === 'en' ? reviewsTab : status).toBeFocused()
    await expect(form).toHaveCount(0)
    await page.setViewportSize({ width: 375, height: 812 })
    await entry.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    await entry.screenshot({ path: `${artifacts}/${locale}-reported.png` })

    const duplicate = await page.request.post(reportPath, { data: { reason: 'A retry with a different reason.' } })
    expect(duplicate.status()).toBe(200)
    const placeholder = await page.request.post(`/api/reviews/${fixture.hiddenReviewId}/report`, {
      data: { reason: reportReason },
    })
    expect(placeholder.status()).toBe(404)
    const patientRead = await page.request.get('/api/reviewReports')
    expect(patientRead.status()).toBe(403)

    const moderator = await request.get(
      `/api/reviewReports?depth=0&where[reason][equals]=${encodeURIComponent(reportReason)}`,
      {
        headers: await runtime.platformHeaders(),
      },
    )
    expect(moderator.ok()).toBe(true)
    const reports = (await moderator.json()) as { docs: unknown[] }
    expect(reports.docs).toEqual([
      expect.objectContaining({ review: fixture.originalReviewId, reason: reportReason, status: 'pending' }),
    ])

    await page.reload()
    if ((await reviewsTab.getAttribute('aria-selected')) !== 'true') await reviewsTab.click()
    await expect(entry.getByText(fixture.originalReview)).toBeVisible()
    await expect(reviews.getByText(fixture.hiddenReview)).toHaveCount(0)
    await expectNoBrowserIssues(errors)
  })

  test(`reads published reviews and submits a pending review in ${labels.locale} @smoke`, async ({ page, request }) => {
    const { locale, prefix } = labels
    const profilePath = `${prefix}/clinics/${fixture.slug}`
    const { email, supabaseUserId } = fixture.writers[locale]
    const comment = `Browser fixture for ${locale}.\n\nA second paragraph for moderation.`
    const errors = createBrowserIssueCollector(page)
    const reviewsTab = page.getByRole('tab', { name: new RegExp(`^${labels.reviewsTab}`) })
    const reviews = page.getByRole('tabpanel', { name: labels.reviewsTab })

    runtime.existingUser(email, true, supabaseUserId)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(profilePath)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)
    await reviewsTab.click()
    await expect(reviews.getByText(fixture.originalReview)).toBeVisible()
    await reviews.getByText(labels.readResponse, { exact: true }).click()
    await expect(reviews.getByText(fixture.originalResponse)).toBeVisible()
    await expect(reviews.getByRole('note')).toBeVisible()
    await expect(reviews.getByText(fixture.hiddenReview)).toHaveCount(0)
    await reviews.screenshot({ path: `${artifacts}/${locale}-published.png` })

    await reviews.getByRole('link', { name: labels.signIn }).click()
    await expect(page).toHaveURL(
      (url) => url.pathname === `${prefix}/login/patient` && url.searchParams.get('next') === profilePath,
    )
    const login = page.getByRole('main')
    await login.getByLabel(labels.email, { exact: true }).fill(email)
    await login.getByLabel(labels.secretField, { exact: true }).fill('SyntheticPatient123') // pragma: allowlist secret
    await login.getByRole('button', { name: labels.signIn, exact: true }).click()
    await expect(page).toHaveURL(profilePath)
    await reviewsTab.click()

    await reviews.getByRole('button', { name: labels.write }).click()
    const form = reviews.getByRole('form', { name: labels.write })
    const doctor = form.getByRole('combobox', { name: labels.doctor })
    await form.getByRole('button', { name: labels.submit }).click()
    await expect(doctor).toBeFocused()
    await expect(doctor).toHaveAttribute('aria-invalid', 'true')
    await expect(form.getByRole('alert')).toHaveCount(4)
    await form.screenshot({ path: `${artifacts}/${locale}-validation.png` })

    await doctor.selectOption(String(fixture.doctorId))
    await form.getByRole('combobox', { name: labels.treatment }).selectOption(String(fixture.treatmentId))
    await form.getByRole('combobox', { name: labels.rating }).selectOption('4')
    await form.getByRole('textbox', { name: labels.comment }).fill(comment)

    for (const width of [320, 375, 640, 768, 1024]) {
      await page.setViewportSize({ width, height: 812 })
      await expect(form.getByRole('button', { name: labels.submit })).toBeVisible()
      expect(await form.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
      await form.screenshot({ path: `${artifacts}/${locale}-form-${width}.png` })
    }

    await page.setViewportSize({ width: 375, height: 400 })
    const posted = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/api/reviews' && response.request().method() === 'POST',
    )
    await form.getByRole('button', { name: labels.submit }).click()
    const result = await posted
    expect(result.status()).toBe(201)
    const payload = (await result.json()) as { doc: { id: number; status: string } }
    expect(payload.doc.status).toBe('pending')
    const status = reviews.getByRole('status').and(page.locator(':focus'))
    await expect(status).toBeVisible()
    await expect(status).toBeFocused()
    await status.screenshot({ path: `${artifacts}/${locale}-submitted.png` })

    const publicRead = await request.get(`/api/reviews?where[id][equals]=${payload.doc.id}`)
    expect(publicRead.ok()).toBe(true)
    expect((await publicRead.json()).docs).toEqual([])
    await page.reload()
    if ((await reviewsTab.getAttribute('aria-selected')) !== 'true') await reviewsTab.click()
    await expect(reviews.getByText(comment)).toHaveCount(0)
    await expect(reviews.getByText(fixture.originalReview)).toBeVisible()
    await expectNoBrowserIssues(errors)
  })
}
