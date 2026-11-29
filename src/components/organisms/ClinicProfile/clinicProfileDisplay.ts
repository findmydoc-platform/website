export const visibleSpecialty = (specialty?: string) => (specialty === 'General Practice' ? '' : (specialty ?? ''))

export const verificationTone = {
  bronze: 'bg-verification-bronze text-verification-bronze-foreground',
  silver: 'bg-verification-silver text-verification-silver-foreground',
  gold: 'bg-verification-gold text-verification-gold-foreground',
}

export const treatmentPriceCopy = {
  en: {
    qualifier: 'Approx.',
    note: 'The clinic estimated this amount. The cost may vary depending on the treatment you need.',
  },
  de: {
    qualifier: 'ca.',
    note: 'Die Klinik hat diesen Betrag geschätzt. Je nach Behandlungsumfang können die Kosten abweichen.',
  },
} as const

export function formatTreatmentPrice(value: number, locale: keyof typeof treatmentPriceCopy = 'en') {
  const amount = new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)

  return `${treatmentPriceCopy[locale].qualifier} ${amount}`
}
