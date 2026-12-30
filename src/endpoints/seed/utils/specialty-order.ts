import type { SeedRecord } from './load-json'

export const specialtyParentSource = 'parentSpecialtyStableId'

export function orderSpecialtiesForTranslation(
  records: SeedRecord[],
  existing: ReadonlyMap<string, Record<string, unknown>>,
) {
  const rank = (record: SeedRecord) => {
    const parent = record[specialtyParentSource]
    if (typeof parent !== 'string') return 1
    const saved = existing.get(parent)
    return saved && !saved.deletedAt ? 0 : 2
  }
  return [...records].sort((a, b) => rank(a) - rank(b))
}
