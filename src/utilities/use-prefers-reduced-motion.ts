import { useSyncExternalStore } from 'react'

const reducedMotionQuery = '(prefers-reduced-motion: reduce)'

function getReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(reducedMotionQuery).matches
    : false
}

function subscribeToReducedMotion(notify: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const mediaQuery = window.matchMedia(reducedMotionQuery)
  mediaQuery.addEventListener?.('change', notify)
  return () => mediaQuery.removeEventListener?.('change', notify)
}

export const usePrefersReducedMotion = (serverPreference = false): boolean => {
  return useSyncExternalStore(subscribeToReducedMotion, getReducedMotion, () => serverPreference)
}
