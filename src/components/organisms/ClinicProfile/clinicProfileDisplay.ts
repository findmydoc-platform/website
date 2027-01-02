import type { ClinicDetailTreatment } from '@/features/clinicDetail/contracts'

export const visibleSpecialty = (specialty?: string) => (specialty === 'General Practice' ? '' : (specialty ?? ''))

export function matchesClinicSearch(terms: string[], query: string, locale: string) {
  return terms.join(' ').toLocaleLowerCase(locale).includes(query.trim().toLocaleLowerCase(locale))
}

export function selectTreatmentPreview(treatments: readonly ClinicDetailTreatment[], locale: string) {
  const limit = 4
  const sorted = [...treatments].sort((a, b) => a.name.localeCompare(b.name, locale))
  const preview: ClinicDetailTreatment[] = []
  const specialties = new Set<number | string>()
  for (const treatment of sorted) {
    const specialty = treatment.specialtyId ?? treatment.category
    if (specialty == null || specialties.has(specialty)) continue
    specialties.add(specialty)
    preview.push(treatment)
    if (preview.length === limit) return preview
  }
  for (const treatment of sorted) {
    if (preview.some((entry) => entry.id === treatment.id)) continue
    preview.push(treatment)
    if (preview.length === limit) break
  }
  return preview
}

export const verificationTone = {
  bronze: 'bg-verification-bronze text-verification-bronze-foreground',
  silver: 'bg-verification-silver text-verification-silver-foreground',
  gold: 'bg-verification-gold text-verification-gold-foreground',
}
