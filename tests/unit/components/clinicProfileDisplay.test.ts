import { describe, expect, it } from 'vitest'
import { getClinicProfileCopy } from '@/features/clinicDetail/profileCopy'

describe('clinic treatment price formatting', () => {
  it.each([
    { amount: 1200, english: 'Approx. €1,200', german: 'Ca. 1.200 €' },
    { amount: 1200.5, english: 'Approx. €1,200.50', german: 'Ca. 1.200,50 €' },
    { amount: 0, english: 'Approx. €0', german: 'Ca. 0 €' },
  ])('formats the stored euro estimate of $amount in both locales', ({ amount, english, german }) => {
    expect(getClinicProfileCopy('en').treatmentsPrice(amount)).toBe(english)
    expect(getClinicProfileCopy('de').treatmentsPrice(amount).replace(/\s/gu, ' ')).toBe(german)
  })
})
