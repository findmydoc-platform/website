'use client'

import * as React from 'react'

export type FavoriteClinicButtonChange = {
  isFavorite: boolean
  favoriteId: number | null
}

export type FavoriteClinicButtonApi = {
  createFavorite?: (clinicId: number) => Promise<number>
  deleteFavorite?: (favoriteId: number) => Promise<void>
  findExistingFavoriteId?: (clinicId: number) => Promise<number | null>
}

type FavoriteClinicApiDoc = {
  id?: unknown
  doc?: {
    id?: unknown
  }
}

type FavoriteClinicApiListResponse = {
  docs?: FavoriteClinicApiDoc[]
}

function toFavoriteId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  return null
}

function toFavoriteIdFromDoc(value: FavoriteClinicApiDoc | null | undefined): number | null {
  return toFavoriteId(value?.id) ?? toFavoriteId(value?.doc?.id)
}

class FavoriteRequestError extends Error {
  constructor(readonly status: number) {
    super('Favorite request failed')
  }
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

  const body = (await response.json().catch(() => null)) as FavoriteClinicApiListResponse | null
  const firstDoc = body?.docs?.[0]
  return toFavoriteIdFromDoc(firstDoc)
}

async function createFavorite(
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
    const body = (await response.json().catch(() => null)) as FavoriteClinicApiDoc | null
    const favoriteId = toFavoriteIdFromDoc(body)
    if (favoriteId) return favoriteId
  }

  if (response.status === 401 || response.status === 403) throw new FavoriteRequestError(response.status)

  const reconciledFavoriteId = await findFavoriteId(clinicId)
  if (reconciledFavoriteId) return reconciledFavoriteId

  throw new FavoriteRequestError(response.status)
}

async function deleteFavorite(favoriteId: number): Promise<void> {
  const response = await fetch(`/api/favoriteclinics/${encodeURIComponent(String(favoriteId))}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })

  if (!response.ok) {
    throw new FavoriteRequestError(response.status)
  }
}

export function useFavoriteClinic({
  clinicId,
  initialFavoriteId,
  isPatient,
  favoriteApi,
  onFavoriteChange,
}: {
  clinicId: number
  initialFavoriteId: number | null
  isPatient: boolean
  favoriteApi?: FavoriteClinicButtonApi
  onFavoriteChange?: (change: FavoriteClinicButtonChange) => void
}) {
  const [favoriteId, setFavoriteId] = React.useState<number | null>(initialFavoriteId)
  const [lastInitialFavoriteId, setLastInitialFavoriteId] = React.useState(initialFavoriteId)
  const [isPending, setIsPending] = React.useState(false)
  const [feedbackState, setFeedbackState] = React.useState<'error' | 'saved' | 'removed' | null>(null)
  const [requiresLogin, setRequiresLogin] = React.useState(false)
  const isFavorite = favoriteId !== null
  const pending = React.useRef(false)

  if (lastInitialFavoriteId !== initialFavoriteId) {
    setLastInitialFavoriteId(initialFavoriteId)
    setFavoriteId(initialFavoriteId ?? null)
  }

  const emitChange = React.useCallback(
    (change: FavoriteClinicButtonChange) => {
      onFavoriteChange?.(change)
    },
    [onFavoriteChange],
  )

  const createFavoriteWithApi =
    favoriteApi?.createFavorite ?? ((id: number) => createFavorite(id, favoriteApi?.findExistingFavoriteId))
  const deleteFavoriteWithApi = favoriteApi?.deleteFavorite ?? deleteFavorite

  const handleToggle = () => {
    if (!isPatient || pending.current) return
    pending.current = true

    setFeedbackState(null)
    const previousFavoriteId = favoriteId
    const nextIsFavorite = !isFavorite

    setIsPending(true)
    void (async () => {
      try {
        if (nextIsFavorite) {
          const createdFavoriteId = await createFavoriteWithApi(clinicId)
          setFavoriteId(createdFavoriteId)
          setFeedbackState('saved')
          emitChange({ isFavorite: true, favoriteId: createdFavoriteId })
          return
        }

        if (previousFavoriteId) {
          await deleteFavoriteWithApi(previousFavoriteId)
        }

        setFavoriteId(null)
        setFeedbackState('removed')
        emitChange({ isFavorite: false, favoriteId: null })
      } catch (error: unknown) {
        setFavoriteId(previousFavoriteId)
        if (error instanceof FavoriteRequestError && (error.status === 401 || error.status === 403)) {
          setRequiresLogin(true)
        } else {
          setFeedbackState('error')
        }
      } finally {
        pending.current = false
        setIsPending(false)
      }
    })()
  }

  return { isFavorite, isPending, feedbackState, requiresLogin, handleToggle }
}
