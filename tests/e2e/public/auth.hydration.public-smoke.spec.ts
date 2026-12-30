import { expect, test } from '@playwright/test'
import { setCookieConsent } from '../helpers/cookieConsent'

for (const path of ['/admin/login', '/en/login/patient', '/en/register/patient']) {
  test(`password form at ${path} waits for validation before accepting input @smoke`, async ({ page, context }) => {
    await setCookieConsent(context)
    let resume!: () => void
    const scripts = new Promise<void>((resolve) => {
      resume = resolve
    })
    await page.route('**/_next/static/**', async (route) => {
      if (route.request().resourceType() === 'script') await scripts
      await route.continue()
    })

    const form = page.locator('form').filter({ has: page.locator('input[type="password"]') })
    const first = form.getByRole('textbox').first()
    const submit = form.locator('button[type="submit"]')
    try {
      await page.goto(path, { waitUntil: 'commit' })
      await expect(first).toBeVisible()
      await expect(submit).toBeDisabled()
      await expect(form).toHaveJSProperty('method', 'post')
      expect(await form.evaluate((node: HTMLFormElement) => Array.from(new FormData(node).keys()))).toEqual([])
    } finally {
      resume()
    }

    await expect(first).toBeEnabled()
    await submit.click()
    await expect(first).toBeFocused()
    await expect(first).toHaveAttribute('aria-invalid', 'true')
    await expect(page).toHaveURL(path)
  })
}
