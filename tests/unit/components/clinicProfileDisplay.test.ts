import { describe, expect, it } from 'vitest'
import { formatTreatmentPrice } from '@/components/organisms/ClinicProfile/clinicProfileDisplay'

describe('clinic treatment price formatting', () => {
  it.each([
    { amount: 1200, english: 'Approx. €1,200', german: 'ca. 1.200 €' },
    { amount: 1200.5, english: 'Approx. €1,200.50', german: 'ca. 1.200,50 €' },
    { amount: 0, english: 'Approx. €0', german: 'ca. 0 €' },
  ])('formats the stored euro estimate of $amount in both locales', ({ amount, english, german }) => {
    expect(formatTreatmentPrice(amount)).toBe(english)
    expect(formatTreatmentPrice(amount, 'de').replace(/\s/gu, ' ')).toBe(german)
  })
})
