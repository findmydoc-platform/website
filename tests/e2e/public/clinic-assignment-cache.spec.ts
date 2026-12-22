import { expect, test } from '@playwright/test'
import sharp from 'sharp'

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

function createCompleteClinic() {
  const prefix = `e2e-clinic-overview-${Date.now()}-complete`
  fixturePrefix = prefix
  const output = runPublicClinicFixture(['create', '--prefix', prefix, '--overview', 'complete'])
  const clinic = JSON.parse(output.trim().split('\n').at(-1)!) as { id: number; slug: string }
  return { ...clinic, prefix }
}

test.afterEach(() => {
  if (fixturePrefix) {
    runPublicClinicFixture(['cleanup', '--prefix', fixturePrefix])
    fixturePrefix = undefined
  }
})

test('a warmed clinic profile shows the first gallery image after a same-name replacement', async ({
  page,
  request,
}) => {
  await setCookieConsent(page.context())
  const { id, slug, prefix } = createCompleteClinic()
  const headers = { ...(await runtime.platformHeaders()), Origin: origin }
  const clinicPath = `/api/clinics/${id}?depth=0`
  const readGallery = async () => {
    const response = await request.get(clinicPath, { headers })
    expect(response.status(), 'Read the synthetic clinic gallery').toBe(200)
    const { profileGallery, thumbnail } = (await response.json()) as { profileGallery: number[]; thumbnail: number }
    return { profileGallery, thumbnail }
  }
  const gallery = await readGallery()
  expect(gallery.profileGallery[0]).toBe(gallery.thumbnail)
  const mediaPath = `/api/clinicMedia/${gallery.thumbnail}`

  async function replaceImage(background: string) {
    const buffer = await sharp({ create: { width: 1200, height: 800, channels: 3, background } })
      .png()
      .toBuffer()
    const patched = await request.patch(mediaPath, {
      headers,
      multipart: {
        _payload: '{}',
        file: { name: `${prefix}.png`, mimeType: 'image/png', buffer },
      },
    })
    expect(patched.status(), 'Replace the synthetic clinic image').toBe(200)
    expect((await patched.json()).doc.id).toBe(gallery.thumbnail)
  }

  const profilePath = `/clinics/${slug}`
  const primaryImage = page.getByRole('img', { name: 'Eingang zur Profiltestklinik', exact: true })
  async function expectRenderedColor(expected: [number, number, number]) {
    await expect
      .poll(async () => {
        const profile = await page.goto(profilePath)
        expect(profile?.status(), 'Read the public clinic profile').toBe(200)
        await expect(primaryImage).toBeVisible()
        const color = await primaryImage.evaluate(async (image: HTMLImageElement) => {
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 1
          const context = canvas.getContext('2d')
          if (!context) throw new Error('Could not inspect the decoded clinic image')
          context.drawImage(image, 0, 0, 1, 1)
          return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
        })
        return Math.max(...expected.map((channel, index) => Math.abs(color[index]! - channel)))
      })
      .toBeLessThan(3)
  }

  await replaceImage('#ff0000')
  await expectRenderedColor([255, 0, 0])
  await expectRenderedColor([255, 0, 0])

  await replaceImage('#0000ff')
  await expectRenderedColor([0, 0, 255])
  expect(await readGallery()).toEqual(gallery)
})

test('warmed clinic profiles reflect reassigned and deleted doctor treatments in both languages', async ({
  page,
  request,
}) => {
  await setCookieConsent(page.context())
  const { slug, prefix } = createCompleteClinic()
  const headers = await runtime.platformHeaders()

  const findId = async (collection: string, where: Record<string, string>) => {
    const response = await request.get(`/api/${collection}`, { headers, params: { depth: 0, ...where } })
    expect(response.ok()).toBeTruthy()
    const { docs } = (await response.json()) as { docs: { id: number }[] }
    expect(docs).toHaveLength(1)
    return docs[0]!.id
  }
  const [adaId, primaryTreatmentId, robinId, morganId, treatmentId] = await Promise.all([
    findId('doctors', { 'where[slug][equals]': `${prefix}-doctor` }),
    findId('treatments', { 'where[name][equals]': `${prefix}-treatment` }),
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
  const doctors = ['Robin Example', 'Morgan Example', 'Dr. Ada Example']

  async function expectAssignment(path: string, assignedDoctor: string, updatedAt?: string) {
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
    await expect(treatment.getByRole('listitem')).toHaveCount(1)
    await expect(treatment.getByRole('button', { name: assignedDoctor })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(treatment).toBeHidden()

    for (const name of doctors) {
      const trigger = page.getByRole('button', { name, exact: true })
      if (name === 'Morgan Example' && assignedDoctor === 'Robin Example') {
        await expect(trigger).toHaveCount(0)
        continue
      }
      await trigger.first().click()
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

  for (const [doctor, treatment] of [
    [morganId, primaryTreatmentId],
    [adaId, treatmentId],
  ]) {
    const replacement = await request.post('/api/doctortreatments', {
      headers,
      data: { doctor, treatment, specializationLevel: 'specialist' },
    })
    expect(replacement.ok(), 'Keep both endpoints public through a second eligible assignment').toBeTruthy()
  }

  const deletion = await request.delete(relationPath, { headers })
  expect(deletion.ok()).toBeTruthy()
  for (const path of paths) await expectAssignment(path, 'Dr. Ada Example')
})
