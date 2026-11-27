export const visibleSpecialty = (specialty: string) => (specialty === 'General Practice' ? '' : specialty)

export const verificationTone = {
  bronze: 'bg-verification-bronze text-verification-bronze-foreground',
  silver: 'bg-verification-silver text-verification-silver-foreground',
  gold: 'bg-verification-gold text-verification-gold-foreground',
}

export const formatTreatmentPrice = (value: number) =>
  new Intl.NumberFormat('en', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)
