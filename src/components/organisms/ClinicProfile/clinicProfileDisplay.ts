export const visibleSpecialty = (specialty: string) => (specialty === 'General Practice' ? '' : specialty)

export const formatTreatmentPrice = (value: number) =>
  new Intl.NumberFormat('en', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)
