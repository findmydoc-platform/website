import { describe, expect, it } from 'vitest'
import { getClinicProfileCopy } from '@/stories/fixtures/clinicProfileCopy'

describe('clinic treatment price formatting', () => {
  it.each([
    { amount: 1200, english: '€1,200', german: '1.200 €' },
    { amount: 1200.5, english: '€1,200.50', german: '1.200,50 €' },
    { amount: 0, english: '€0', german: '0 €' },
  ])('formats the stored euro estimate of $amount in both locales', ({ amount, english, german }) => {
    expect(getClinicProfileCopy('en').treatmentsPrice(amount)).toContain(english)
    expect(getClinicProfileCopy('de').treatmentsPrice(amount).replace(/\s/gu, ' ')).toContain(german)
  })
})
