import { expect, test } from '@playwright/test'

import { resolvePlaywrightBaseURL } from '../../../scripts/test-env.mjs'
import { setCookieConsent } from '../helpers/cookieConsent'
import { registerInquiryPreparationRuntime } from '../helpers/inquiryPreparationRuntime'
import { runPublicClinicFixture } from '../helpers/publicClinicFixture'

const origin = resolvePlaywrightBaseURL({ E2E_PORT: '3000', ...process.env })
const runtime = registerInquiryPreparationRuntime({
  origin,
  artifacts: 'output/playwright/cms-publication/clinic-assignment-cache',
  clinicCount: 0,
  templateKind: 'empty',
  readinessPath: '/favicon.ico',
})
test.use({ actionTimeout: 10_000 })

let fixturePrefix: string | undefined

test.afterEach(() => {
  if (fixturePrefix) {
    runPublicClinicFixture(['cleanup', '--prefix', fixturePrefix])
    fixturePrefix = undefined
  }
})

test('warmed clinic profiles reflect reassigned and deleted doctor treatments in both languages', async ({
  page,
  request,
}) => {
  await setCookieConsent(page.context())
  const prefix = `e2e-clinic-overview-${Date.now()}-complete`
  fixturePrefix = prefix
  const output = runPublicClinicFixture(['create', '--prefix', prefix, '--overview', 'complete'])
  const { slug } = JSON.parse(output.trim().split('\n').at(-1)!) as { slug: string }
  const headers = await runtime.platformHeaders()

  const findId = async (collection: string, where: Record<string, string>) => {
    const response = await request.get(`/api/${collection}`, { headers, params: { depth: 0, ...where } })
    expect(response.ok()).toBeTruthy()
    const { docs } = (await response.json()) as { docs: { id: number }[] }
    expect(docs).toHaveLength(1)
    return docs[0]!.id
  }
  const [robinId, morganId, treatmentId] = await Promise.all([
    findId('doctors', { 'where[slug][equals]': `${prefix}-doctor-robin` }),
    findId('doctors', { 'where[slug][equals]': `${prefix}-doctor-morgan` }),
    findId('treatments', { 'where[name][equals]': `${prefix}-fixture checkup` }),
  ])
  const relationId = await findId('doctortreatments', {
    'where[doctor][equals]': String(robinId),
    'where[treatment][equals]': String(treatmentId),
  })
  const relationPath = `/api/doctortreatments/${relationId}`
  const paths = [`/clinics/${slug}`, `/en/clinics/${slug}`]
  const offer = 'Fixture checkup'
  const doctors = ['Robin Example', 'Morgan Example']

  async function expectAssignment(path: string, assignedDoctor?: string, updatedAt?: string) {
    const response = await page.goto(path)
    expect(response?.status()).toBe(200)
    if (updatedAt) {
      await expect(page.locator('meta[name="last-modified"]')).toHaveAttribute('content', updatedAt)
      await expect(page.locator('meta[name="findmydoc:freshness_sources"]')).toHaveAttribute(
        'content',
        /(?:^|,)doctortreatments(?:,|$)/,
      )
    }

    await page.getByRole('button', { name: offer }).click()
    const treatment = page.getByRole('dialog', { name: offer })
    await expect(treatment.getByRole('listitem')).toHaveCount(assignedDoctor ? 1 : 0)
    if (assignedDoctor) await expect(treatment.getByRole('button', { name: assignedDoctor })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(treatment).toBeHidden()

    for (const name of doctors) {
      await page.getByRole('button', { name, exact: true }).click()
      const doctor = page.getByRole('dialog', { name })
      await expect(doctor).toBeVisible()
      await expect(doctor.getByRole('button', { name: offer })).toHaveCount(assignedDoctor === name ? 1 : 0)
      await page.keyboard.press('Escape')
      await expect(doctor).toBeHidden()
    }
  }

  for (const path of [...paths, ...paths]) await expectAssignment(path, 'Robin Example')

  const update = await request.patch(relationPath, { headers, data: { doctor: morganId } })
  expect(update.ok()).toBeTruthy()
  const { doc } = (await update.json()) as { doc: { updatedAt: string } }
  expect(doc.updatedAt).toBeTruthy()
  for (const path of paths) await expectAssignment(path, 'Morgan Example', doc.updatedAt)

  const deletion = await request.delete(relationPath, { headers })
  expect(deletion.ok()).toBeTruthy()
  for (const path of paths) await expectAssignment(path)
})
