import { isObject } from '@/utilities/deepMerge'

export type MovementGroup = { id: number; name: string }
export const unavailableGroups = 'Group choices are unavailable. Reload this clinic.'

function readMovementGroup(value: unknown): MovementGroup {
  if (!isObject(value)) throw new Error(unavailableGroups)
  const { id, name } = value
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) throw new Error(unavailableGroups)
  if (typeof name !== 'string' || name.length === 0 || name.length > 200) throw new Error(unavailableGroups)
  return { id, name: name.trim() ? name : `Unnamed group (ID ${id})` }
}

export async function loadGroupChoices(api: string, signal: AbortSignal): Promise<MovementGroup[]> {
  const groups: MovementGroup[] = []
  for (let page = 1; ; page += 1) {
    const response = await fetch(`${api}/clinicGroups?depth=0&limit=100&sort=name,id&page=${page}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    if (!response.ok) throw new Error(unavailableGroups)
    const result: unknown = await response.json()
    if (!isObject(result) || !Array.isArray(result.docs) || typeof result.hasNextPage !== 'boolean') {
      throw new Error(unavailableGroups)
    }
    groups.push(...result.docs.map(readMovementGroup))
    if (!result.hasNextPage) return groups
  }
}
