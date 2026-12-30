import { describe, expect, it } from 'vitest'

import accreditations from '@/endpoints/seed/data/baseline/accreditations.json'
import categories from '@/endpoints/seed/data/baseline/categories.json'
import specialties from '@/endpoints/seed/data/baseline/medicalSpecialties.json'
import platformMedia from '@/endpoints/seed/data/baseline/platformContentMedia.json'
import tags from '@/endpoints/seed/data/baseline/tags.json'
import treatments from '@/endpoints/seed/data/baseline/treatments.json'
import clinics from '@/endpoints/seed/data/demo/clinics.json'
import clinicMedia from '@/endpoints/seed/data/demo/clinicMedia.json'
import doctorMedia from '@/endpoints/seed/data/demo/doctorMedia.json'
import doctors from '@/endpoints/seed/data/demo/doctors.json'
import postMedia from '@/endpoints/seed/data/demo/platformContentMedia.json'
import { baselinePlan, demoPlan } from '@/endpoints/seed/utils/plan'

describe('public seed translations', () => {
  it.each([
    ['categories', 'title', baselinePlan, categories],
    ['tags', 'displayName', baselinePlan, tags],
    ['platform-content-media', 'localizedAlt', baselinePlan, platformMedia],
    ['platform-content-media', 'localizedAlt', demoPlan, postMedia],
    ['clinic-media', 'localizedAlt', demoPlan, clinicMedia],
    ['doctor-media', 'localizedAlt', demoPlan, doctorMedia],
  ] as const)('imports both languages for %s / %s', (step, field, plan, records) => {
    const source = plan.find(({ name }) => name === step)
    expect(source?.kind === 'collection' && source.localizedFields).toContain(field)
    for (const row of records) {
      expect(row).toMatchObject({ [field]: { de: expect.stringMatching(/\S/), en: expect.stringMatching(/\S/) } })
    }
  })

  it.each([
    ['medical-specialties', specialties],
    ['medical-specialties-feature-images', specialties],
    ['treatments', treatments],
    ['accreditations', accreditations],
  ] as const)('keeps the original and a German version of every description in %s', (step, rows) => {
    expect(baselinePlan.find(({ name }) => name === step)).toMatchObject({
      localizedFields: expect.arrayContaining(['localizedDescription']),
    })
    for (const { description, localizedDescription } of rows) {
      expect(localizedDescription.en).toEqual(description)
      const german = localizedDescription.de
      expect(german).not.toEqual(description)
      expect(typeof german === 'string' ? german : german.root.children[0]?.children[0]?.text).toMatch(/\S/)
    }
  })

  it('stores an introduction in both languages on every demo clinic', () => {
    expect(demoPlan.find(({ name }) => name === 'clinics')).toMatchObject({
      localizedFields: expect.arrayContaining(['localizedDescription']),
    })
    for (const clinic of clinics) {
      for (const locale of ['de', 'en']) {
        expect(clinic).toHaveProperty(['localizedDescription', locale, 'root', 'children', 0, 'children', 0, 'text'])
      }
    }
  })

  it('only links translated descriptions to qualifications listed for the same doctor', () => {
    expect(demoPlan.find(({ name }) => name === 'doctors')).toMatchObject({
      localizedFields: expect.arrayContaining(['qualificationTranslations']),
    })
    const translated = doctors.filter((doctor) => doctor.qualificationTranslations)
    expect(translated.length).toBeGreaterThan(0)
    for (const { qualifications, qualificationTranslations } of translated) {
      const { de = [], en = [] } = qualificationTranslations ?? {}
      expect(de.length).toBeGreaterThan(0)
      expect(de.map(({ original }) => original).sort()).toEqual(en.map(({ original }) => original).sort())
      for (const row of [...de, ...en]) {
        expect(qualifications).toContain(row.original)
        expect(row.label.trim()).not.toBe('')
      }
    }
  })
})
