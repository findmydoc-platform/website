import { expect, test } from '@playwright/test'
import { getAdminJourneyDefinition, executeAdminJourney } from '../helpers/adminJourneys'
import { createBrowserIssueCollector, expectNoBrowserIssues, getAdminFieldRoot, openAdminTab } from '../helpers/adminUI'
import { createClinicGalleryFixture, removeClinicGalleryFixture } from '../helpers/clinicGalleryFixture'

test.describe.configure({ mode: 'serial' })

test('platform staff can add an image to a clinic gallery @regression', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const fixture = await createClinicGalleryFixture(page.request)
  const issues = createBrowserIssueCollector(page)
  try {
    await executeAdminJourney(getAdminJourneyDefinition('admin.clinic-media.add-to-gallery'), {
      initialState: { mediaId: fixture.mediaId },
      mode: 'regression',
      page,
      persona: 'admin',
      request: page.request,
    })
    for (const width of [320, 375, 640, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 })
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await page.screenshot({ path: testInfo.outputPath(`clinic-gallery-${width}.png`) })
    }
    await expectNoBrowserIssues(issues)
  } finally {
    await removeClinicGalleryFixture(page.request, fixture)
  }
})

test('platform staff can publish and unpublish a complete article @regression @temporary-landing', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/admin')
  await executeAdminJourney(getAdminJourneyDefinition('admin.posts.publish-lifecycle'), {
    mode: 'regression',
    page,
    persona: 'admin',
    request: page.request,
  })
})

test('platform staff sees and completes clinic approval requirements @regression', async ({ page }, testInfo) => {
  test.setTimeout(180_000)
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [/status of 400.*\/api\/clinics\//, /server responded with a status of 400/i],
  })
  const result = await executeAdminJourney(getAdminJourneyDefinition('admin.clinics.approve-pending'), {
    mode: 'regression',
    page,
    persona: 'admin',
    request: page.request,
    captureHandler: async ({ step }) => {
      if (step.stepId !== 'assert-approval-validation' && step.stepId !== 'inspect-saved-approval-requirements') return
      const state = step.stepId === 'assert-approval-validation' ? 'missing' : 'approved'
      if (state === 'missing') {
        await openAdminTab(page, 'Details & Status')
        await expect(page.getByRole('button', { name: 'Close toast' })).toHaveCount(0, { timeout: 10_000 })
      }
      const checklist = page.getByRole('region', { name: 'Approval requirements' })
      for (const width of [320, 375, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
          .toBe(true)
        await checklist.evaluate((node) => node.scrollIntoView({ block: 'center' }))
        await checklist.screenshot({ path: testInfo.outputPath(`clinic-${state}-${width}.png`) })
      }
    },
  })
  const clinic = await page.request.get(`/api/clinics/${result.state.clinicId}?depth=0`)
  await expect(clinic.json()).resolves.toMatchObject({ status: 'approved' })
  await expect(page.locator('.requirements-checklist--success [aria-live=polite]')).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('platform staff sees valid clinic staff transitions and structured API validation @regression', async ({
  page,
}) => {
  const issues = createBrowserIssueCollector(page)
  const result = await executeAdminJourney(getAdminJourneyDefinition('admin.clinic-staff.lifecycle-guidance'), {
    mode: 'regression',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expect(result.state.clinicStaffId).toBeTruthy()
  await expect(page.locator('.lifecycle-status-panel--warning [aria-live=polite]')).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('platform staff sees clinic application provisioning guidance without starting provisioning @regression', async ({
  page,
}) => {
  const issues = createBrowserIssueCollector(page)
  const result = await executeAdminJourney(
    getAdminJourneyDefinition('admin.clinic-applications.provisioning-guidance'),
    {
      mode: 'regression',
      page,
      persona: 'admin',
      request: page.request,
    },
  )

  await expect(result.state.applicationId).toBeTruthy()
  await expect(page.locator('.lifecycle-status-panel--warning [aria-live=polite]')).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('platform staff sees the patient requirement while creating a review @regression', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [/status of 400.*\/api\/reviews(?:\?|$)/, /server responded with a status of 400/i],
  })
  await executeAdminJourney(getAdminJourneyDefinition('admin.reviews.validate-patient'), {
    mode: 'regression',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expect(page.locator('.conditional-requirement-field-error')).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('platform staff sees only eligible doctor and specialty relationships @regression', async ({ page }) => {
  const issues = createBrowserIssueCollector(page)
  await executeAdminJourney(getAdminJourneyDefinition('admin.relationships.validate-eligibility'), {
    mode: 'regression',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expectNoBrowserIssues(issues)
})

test('platform staff can run the medical-network dependency chain @regression', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [/TypeError: Failed to fetch/, /TypeError: network error/],
  })

  const result = await executeAdminJourney(
    getAdminJourneyDefinition('admin.medical-network.create-specialty-and-link-doctor'),
    {
      mode: 'regression',
      page,
      persona: 'admin',
      request: page.request,
    },
  )

  await expect(result.state.doctorSpecialtyId).toBeTruthy()
  await expectNoBrowserIssues(issues)
})

test('platform staff can create a treatment and link clinic and doctor relations @regression', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [/TypeError: Failed to fetch/, /TypeError: network error/],
  })

  const result = await executeAdminJourney(
    getAdminJourneyDefinition('admin.medical-network.create-treatment-and-link-clinic-and-doctor'),
    {
      mode: 'regression',
      page,
      persona: 'admin',
      request: page.request,
    },
  )

  await expect(result.state.treatmentId).toBeTruthy()
  await expect(result.state.clinicTreatmentId).toBeTruthy()
  await expect(result.state.doctorTreatmentId).toBeTruthy()
  const link = await page.request.get(`/api/doctortreatments/${result.state.doctorTreatmentId}?depth=0`)
  await expect(link.json()).resolves.toMatchObject({
    doctor: Number(result.state.doctorId),
    treatment: Number(result.state.treatmentId),
  })
  await openAdminTab(page, 'Treatment Details')
  await expect(getAdminFieldRoot(page, 'averagePrice').getByRole('spinbutton')).toHaveValue(result.state.price)
  await expectNoBrowserIssues(issues)
})
