export const visibleSpecialty = (specialty: string) => (specialty === 'General Practice' ? '' : specialty)

export const formatTreatmentPrice = (value: number) =>
  new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 }).format(value)
