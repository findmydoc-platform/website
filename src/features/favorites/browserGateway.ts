import { isObject } from '@/utilities/deepMerge'

function toFavoriteId(value: unknown): number | null {
  const id = typeof value === 'string' && /^[1-9]\d*$/u.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? id : null
}

function toFavoriteIdFromDoc(value: unknown): number | null {
  if (!isObject(value)) return null
  return toFavoriteId(value.id) ?? (isObject(value.doc) ? toFavoriteId(value.doc.id) : null)
}

class FavoriteRequestError extends Error {
  constructor(readonly status: number) {
    super('Favorite request failed')
  }
}

function requiresLogin(status: number): boolean {
  return status === 401 || status === 403
}

export function isFavoriteSessionError(error: unknown): boolean {
  return error instanceof FavoriteRequestError && requiresLogin(error.status)
}

async function findExistingFavoriteId(clinicId: number): Promise<number | null> {
  const params = new URLSearchParams({
    depth: '0',
    limit: '1',
  })
  params.set('where[clinic][equals]', String(clinicId))

  const response = await fetch(`/api/favoriteclinics?${params.toString()}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  })

  if (!response.ok) return null

  const body: unknown = await response.json().catch(() => null)
  if (!isObject(body) || !Array.isArray(body.docs)) return null
  return toFavoriteIdFromDoc(body.docs[0])
}

export async function createFavorite(
  clinicId: number,
  findFavoriteId: (clinicId: number) => Promise<number | null> = findExistingFavoriteId,
): Promise<number> {
  const response = await fetch('/api/favoriteclinics', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    credentials: 'same-origin',
    body: JSON.stringify({ clinic: clinicId }),
  })

  if (response.ok) {
    const body: unknown = await response.json().catch(() => null)
    const favoriteId = toFavoriteIdFromDoc(body)
    if (favoriteId) return favoriteId
  }

  if (requiresLogin(response.status)) throw new FavoriteRequestError(response.status)

  const reconciledFavoriteId = await findFavoriteId(clinicId)
  if (reconciledFavoriteId) return reconciledFavoriteId

  throw new FavoriteRequestError(response.status)
}

export async function deleteFavorite(favoriteId: number): Promise<void> {
  const response = await fetch(`/api/favoriteclinics/${encodeURIComponent(String(favoriteId))}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })

  if (!response.ok) {
    throw new FavoriteRequestError(response.status)
  }
}
