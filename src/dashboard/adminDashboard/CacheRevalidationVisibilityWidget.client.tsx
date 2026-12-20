'use client'

import React from 'react'

import { CacheRevalidationVisibilityCardView } from '@/components/organisms/CacheRevalidationVisibility/CacheRevalidationVisibilityCardView'
import type { CacheRevalidationVisibilityViewModel } from '@/features/adminDashboard/cacheRevalidationViewModel'
import { loadCacheRevalidationVisibility } from './browser/load-cache-revalidation-visibility'

const CacheRevalidationVisibilityWidget: React.FC = () => {
  const activeRequest = React.useRef<AbortController | null>(null)
  const [snapshot, setSnapshot] = React.useState<CacheRevalidationVisibilityViewModel | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [accessDenied, setAccessDenied] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const loadVisibility = React.useCallback(async () => {
    activeRequest.current?.abort()
    const request = new AbortController()
    activeRequest.current = request
    setLoading(true)
    setError(null)

    const result = await loadCacheRevalidationVisibility(request.signal)
    if (activeRequest.current === request) activeRequest.current = null
    if (request.signal.aborted || result.kind === 'aborted') return

    setSnapshot(result.kind === 'loaded' ? result.snapshot : null)
    setAccessDenied(result.kind === 'access-denied')
    if ('message' in result) setError(result.message)
    setLoading(false)
  }, [])

  const loadVisibleAuditCard = React.useCallback(
    (card: HTMLElement | null) => {
      if (!card) return
      void loadVisibility()
      return () => activeRequest.current?.abort()
    },
    [loadVisibility],
  )

  return (
    <CacheRevalidationVisibilityCardView
      cardRef={loadVisibleAuditCard}
      accessDenied={accessDenied}
      error={error}
      loading={loading}
      snapshot={snapshot}
      onRefresh={() => {
        void loadVisibility()
      }}
    />
  )
}

export default CacheRevalidationVisibilityWidget
