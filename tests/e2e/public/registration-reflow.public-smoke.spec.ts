import { expect, test, type Page } from '@playwright/test'

const locales = [
  { path: '/register/patient', settings: 'Cookie-Einstellungen' },
  { path: '/en/register/patient', settings: 'Cookie settings' },
] as const

async function expectNoHorizontalOverflow(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth))
    .toBe(0)
}

for (const locale of locales) {
  test(`${locale.path} remains usable at 200% text size on a narrow screen @smoke`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 400 })
    await page.goto(locale.path, { waitUntil: 'domcontentloaded' })
    await page.evaluate(() => document.fonts.ready)
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' })

    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expectNoHorizontalOverflow(page)

    const main = page.getByRole('main')
    const heading = main.getByRole('heading', { level: 1 })
    await expect(heading).toBeVisible()
    await expect.poll(() => heading.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    const form = main.getByRole('form').first()
    const firstInput = form.locator('input').first()
    await firstInput.focus()
    await expect(firstInput).toBeFocused()
    await firstInput.fill('Test')
    const nextInput = form.locator('input').nth(1)
    const unfocusedShadow = await nextInput.evaluate((element) => getComputedStyle(element).boxShadow)
    await page.keyboard.press('Tab')
    await expect(nextInput).toBeFocused()
    await expect(nextInput).toBeInViewport()
    await expect(nextInput).toHaveJSProperty('disabled', false)
    expect(await nextInput.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
    expect(await nextInput.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe(unfocusedShadow)
    const submits = main.locator('form button[type=submit]')
    await expect(submits).toHaveCount(2)
    for (const submit of await submits.all()) {
      await expect(submit).toBeVisible()
      await expect.poll(() => submit.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
      await expect.poll(() => submit.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0)
    }

    const settings = page.getByRole('button', { name: locale.settings, exact: true })
    await settings.click()
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(settings).toBeFocused()
    await expectNoHorizontalOverflow(page)

    const footer = page.getByRole('contentinfo')
    const accordionButtons = footer.locator('button[aria-expanded]')
    for (const button of await accordionButtons.all()) {
      await expect.poll(() => button.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    }
    const accordion = accordionButtons.first()
    await accordion.click()
    await expect(accordion).toHaveAttribute('aria-expanded', 'true')
    await expectNoHorizontalOverflow(page)
  })
}
