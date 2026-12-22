'use client'

import * as React from 'react'

import { createFavorite, deleteFavorite, isFavoriteSessionError } from './browserGateway'

export type FavoriteClinicButtonChange = {
  isFavorite: boolean
  favoriteId: number | null
}

export type FavoriteClinicButtonApi = {
  createFavorite?: (clinicId: number) => Promise<number>
  deleteFavorite?: (favoriteId: number) => Promise<void>
  findExistingFavoriteId?: (clinicId: number) => Promise<number | null>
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
        if (isFavoriteSessionError(error)) {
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
