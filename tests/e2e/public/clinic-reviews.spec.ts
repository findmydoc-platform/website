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
    secretField: 'Passwort',
    write: 'Bewertung schreiben',
    doctor: 'Ärztin oder Arzt',
    treatment: 'Behandlung',
    rating: 'Bewertung (1 bis 5 Sterne)',
    comment: 'Bewertungstext',
    submit: 'Bewertung absenden',
    reviewsTab: 'Bewertungen',
    overview: 'Übersicht',
    read: 'Bewertungen lesen',
    back: 'Zurück',
    toggleFilters: 'Filter',
    byDoctor: 'Nach Ärztin oder Arzt filtern',
    byTreatment: 'Nach Behandlung filtern',
    byRating: 'Nach Sternen filtern',
    sort: 'Bewertungen sortieren',
    clear: 'Filter zurücksetzen',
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
    secretField: 'Password',
    write: 'Write a review',
    doctor: 'Doctor',
    treatment: 'Treatment',
    rating: 'Rating (1 to 5 stars)',
    comment: 'Review text',
    submit: 'Submit review',
    reviewsTab: 'Reviews',
    overview: 'Overview',
    read: 'Read reviews',
    back: 'Back',
    toggleFilters: 'Filters',
    byDoctor: 'Filter reviews by doctor',
    byTreatment: 'Filter reviews by treatment',
    byRating: 'Filter reviews by rating',
    sort: 'Sort reviews',
    clear: 'Clear filters',
    readResponse: 'Read the clinic’s response',
    report: 'Report content',
    reportReason: 'Reason',
    sendReport: 'Submit report',
  },
] as const

for (const labels of locales) {
  test(`browses the complete review directory in ${labels.locale}`, async ({ page }) => {
    const errors = createBrowserIssueCollector(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(`${labels.prefix}/clinics/${fixture.slug}`)
    await page.getByRole('tab', { name: new RegExp(`^${labels.reviewsTab}`) }).click()
    const reviews = page.getByRole('tabpanel', { name: labels.reviewsTab })
    await expect(reviews.getByRole('article')).toHaveCount(6)
    const pageFour = reviews.getByRole('button', { name: /^(Seite|Page) 4$/ })
    await pageFour.press('Enter')
    await expect(reviews.getByText(fixture.olderReview)).toBeVisible()
    await expect(reviews.getByRole('article')).toHaveCount(1)
    await expect(reviews.getByRole('status').and(page.locator(':focus'))).toBeVisible()
    const capture = async (state: string) => {
      await reviews.evaluate((element) => window.scrollBy(0, element.getBoundingClientRect().top - 88))
      await page.screenshot({
        path: `${artifacts}/${labels.locale}-${state}.png`,
        animations: 'disabled',
        style: 'nextjs-portal { display: none; }',
      })
    }
    await capture('page-four')
    const sort = reviews.getByRole('combobox', { name: labels.sort })
    const older = reviews.getByText(fixture.olderReview)
    const toggle = reviews.getByRole('button', { name: new RegExp('^' + labels.toggleFilters) })
    const doctor = reviews.getByRole('combobox', { name: labels.byDoctor })
    const treatment = reviews.getByRole('combobox', { name: labels.byTreatment })
    const rating = reviews.getByRole('combobox', { name: labels.byRating })
    const search = reviews.getByRole('searchbox')
    await toggle.press('Enter')
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(treatment).toBeFocused()
    await doctor.selectOption(String(fixture.earlierDoctor))
    await expect(older).toBeVisible()
    await expect(reviews.getByRole('article')).toHaveCount(1)
    await doctor.selectOption('all')
    await expect(reviews.getByRole('article')).toHaveCount(6)
    await treatment.selectOption(String(fixture.earlierTreatment))
    await expect(older).toBeVisible()
    await expect(reviews.getByRole('article')).toHaveCount(1)
    await expect(doctor.getByRole('option')).toHaveCount(2)
    await doctor.selectOption(String(fixture.earlierDoctor))
    await expect(older).toBeVisible()
    await capture('expanded')
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(doctor).toBeHidden()
    await expect(reviews.getByRole('list').filter({ hasText: 'Fraser' }).first()).toBeVisible()
    await capture('collapsed')
    for (const width of [320, 375, 640, 667, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 812 })
      await expect(older).toBeVisible()
      expect(await reviews.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
      await capture(`filtered-${width}`)
    }
    await page.setViewportSize({ width: 375, height: 812 })
    await toggle.press('Enter')
    await doctor.selectOption('all')
    await treatment.selectOption('all')
    await sort.selectOption('lowest')
    await expect(reviews.getByRole('article').first()).toContainText(fixture.olderReview)
    await rating.selectOption('3')
    await expect(reviews.getByRole('article')).toHaveCount(1)
    await search.fill('follow-up')
    await expect(older).toBeVisible()
    await search.fill('private')
    await reviews.getByRole('button', { name: labels.clear }).click()
    await expect(search).toBeFocused()
    await expect(sort).toHaveValue('lowest')
    await expect(reviews.getByRole('article').first()).toContainText(fixture.olderReview)
    const directoryPath = `${labels.prefix}/clinics/${fixture.slug}/reviews`
    let release!: () => void
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      (url) => url.pathname === directoryPath,
      async (route) => {
        await delayed
        await route.continue()
      },
      { times: 1 },
    )
    const intercepted = page.waitForRequest(
      (request) => new URL(request.url()).pathname === directoryPath && request.postDataJSON().query === 'Routine',
    )
    await search.fill('Routine')
    const firstSearch = await intercepted
    try {
      await search.fill('Fraser')
      await expect(reviews.getByRole('article')).toHaveCount(1)
    } finally {
      release()
    }
    const completed = await firstSearch.response()
    expect(completed?.status()).toBe(200)
    await completed?.finished()
    await expect(search).toHaveValue('Fraser')
    await expect(older).toBeVisible()
    await page.getByRole('tab', { name: labels.overview }).click()
    const read = page.getByRole('button', { name: labels.read, exact: true })
    await read.click()
    const panel = page.getByRole('dialog')
    await expect(panel.getByRole('searchbox')).toHaveValue('')
    await expect(panel.getByRole('article')).toHaveCount(6)
    await expect(panel.getByRole('button', { name: /^(Seite|Page) 4$/ })).toHaveCount(0)
    for (const count of [12, 18, 19]) {
      await panel.getByRole('article').last().scrollIntoViewIfNeeded()
      await expect(panel.getByRole('article')).toHaveCount(count)
    }
    await expect(panel.getByText(fixture.olderReview)).toBeVisible()
    const profile = panel.getByRole('button', { name: /Fraser/ })
    await profile.press('Enter')
    await panel.getByRole('button', { name: labels.back, exact: true }).press('Enter')
    await expect(profile).toBeFocused()
    await expect(panel.getByRole('article')).toHaveCount(19)
    await page.setViewportSize({ width: 667, height: 375 })
    await panel.getByRole('searchbox').fill('follow-up')
    await expect(panel.getByRole('article')).toHaveCount(1)
    await expect(panel.getByText(fixture.olderReview)).toBeVisible()
    await panel.screenshot({
      path: `${artifacts}/${labels.locale}-panel-short.png`,
      animations: 'disabled',
      style: 'nextjs-portal { display: none; }',
    })
    await page.keyboard.press('Escape')
    await expect(read).toBeFocused()
    await page.getByRole('tab', { name: new RegExp(`^${labels.reviewsTab}`) }).click()
    await expect(search).toHaveValue('Fraser')
    await search.fill('%')
    await expect(reviews.getByRole('button', { name: labels.clear })).toBeVisible()
    await expectNoBrowserIssues(errors)
  })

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
    await login.getByLabel(labels.secretField, { exact: true }).fill('SyntheticPatient123')
    await login.getByRole('button', { name: labels.signIn, exact: true }).click()
    await expect(page).toHaveURL(profilePath)
    await expect(page.locator('html')).toHaveAttribute('lang', locale)

    const reviewsTab = page.getByRole('tab', { name: new RegExp(`^${labels.reviewsTab}`) })
    await reviewsTab.click()
    const reviews = page.getByRole('tabpanel', { name: labels.reviewsTab })
    const entry = reviews.getByRole('article').filter({ hasText: fixture.originalReview })
    await expect(entry.getByRole('button', { name: labels.report, exact: true })).toHaveCount(1)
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
    await login.getByLabel(labels.secretField, { exact: true }).fill('SyntheticPatient123')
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
