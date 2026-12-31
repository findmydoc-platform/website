import { expect, type Page } from '@playwright/test'
import type { PreparationReceipt } from '../../../src/features/inquiryPreparations/contracts'

export async function expectInquiryCorrection(page: Page, clinicName: string, expiresAt?: string) {
  const heldInquiry = page
    .getByRole('region', { name: 'Versandstatus der Anfragen' })
    .getByRole('listitem')
    .filter({ hasText: clinicName })
  const statuses = heldInquiry.getByRole('status')
  await expect(statuses).toHaveCount(2)
  await expect(statuses.last()).toBeVisible()
  await expect(statuses.last()).toHaveText(/\S/)
  await expect(heldInquiry.locator('time')).toBeVisible()
  if (expiresAt) await expect(heldInquiry.locator('time')).toHaveAttribute('datetime', expiresAt)
  await expect(heldInquiry.getByRole('button', { name: 'Erneut versuchen', exact: true })).toHaveCount(0)
}

export async function simulateRecoverableRetry(page: Page, receipt: PreparationReceipt) {
  await page.route(
    '**/api/patient/inquiry-preparations/submit',
    (route) => {
      const { attemptKey, reference: requestedReference } = route.request().postDataJSON()
      const { reference, firstAttemptAt, authorizedAt, clinicName, expiresAt } = receipt
      expect(requestedReference).toBe(reference)
      return route.fulfill({
        json: { reference, firstAttemptAt, authorizedAt, clinicName, expiresAt, attemptKey, status: 'try-again' },
      })
    },
    { times: 1 },
  )
}
