import { expect, test } from '@playwright/test'
import { getAdminJourneyDefinition, executeAdminJourney } from '../helpers/adminJourneys'
import { CANONICAL_NAME_FIELD_LABEL, MEDICAL_SPECIALTY_DESCRIPTION_LABEL } from '../helpers/adminJourneys/steps'
import { createBrowserIssueCollector, expectNoBrowserIssues, openAdminCollectionPage } from '../helpers/adminUI'

test.describe.configure({ mode: 'serial' })

test('medical specialties collection screen is reachable for platform staff @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page)

  await openAdminCollectionPage(page, 'medical-specialties')

  await expect(page).toHaveURL(/\/admin\/collections\/medical-specialties(?:\/)?$/)
  await expect(page.locator('a[href="/admin/collections/medical-specialties/create"]')).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('treatments collection screen is reachable for platform staff @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page)

  await openAdminCollectionPage(page, 'treatments')

  await expect(page).toHaveURL(/\/admin\/collections\/treatments(?:\/)?$/)
  await expect(page.locator('a[href="/admin/collections/treatments/create"]')).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('platform staff can create a medical specialty from the admin UI @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page)
  const result = await executeAdminJourney(getAdminJourneyDefinition('admin.medical-specialties.create'), {
    mode: 'smoke',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expect(page.getByLabel(CANONICAL_NAME_FIELD_LABEL)).toHaveValue(result.state.specialtyName)
  await expect(page.getByLabel(MEDICAL_SPECIALTY_DESCRIPTION_LABEL)).toHaveValue(
    'Created during Playwright admin journey',
  )
  await expect(page.getByRole('textbox', { name: 'Localized Description' })).toHaveValue('')
  await expectNoBrowserIssues(issues)
})

test('platform staff can create a treatment from the admin UI @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page)
  const result = await executeAdminJourney(getAdminJourneyDefinition('admin.treatments.create'), {
    mode: 'smoke',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expect(page.getByLabel(CANONICAL_NAME_FIELD_LABEL)).toHaveValue(result.state.treatmentName)
  await expect(
    page.getByText(`${result.state.treatmentName} created during Playwright admin journey`, { exact: true }),
  ).toBeVisible()
  await expectNoBrowserIssues(issues)
})

test('platform staff can create a doctor specialty relation from the admin UI @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page, {
    ignoredConsoleErrors: [/TypeError: Failed to fetch/, /TypeError: network error/],
  })
  const result = await executeAdminJourney(getAdminJourneyDefinition('admin.doctorspecialties.create-link'), {
    mode: 'smoke',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expect(result.state.doctorSpecialtyId).toBeTruthy()
  await expectNoBrowserIssues(issues)
})

test('platform staff can create a tag from the admin UI @smoke', async ({ page }) => {
  const issues = createBrowserIssueCollector(page)
  const result = await executeAdminJourney(getAdminJourneyDefinition('admin.tags.create'), {
    mode: 'smoke',
    page,
    persona: 'admin',
    request: page.request,
  })

  await expect(page.getByLabel(CANONICAL_NAME_FIELD_LABEL)).toHaveValue(result.state.tagName)
  await expect(page.getByRole('textbox', { name: 'Display Name', exact: true })).toHaveValue('')
  await expectNoBrowserIssues(issues)
})
