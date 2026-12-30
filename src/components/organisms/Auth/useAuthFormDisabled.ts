import { useSyncExternalStore } from 'react'

function subscribeToHydration() {
  return () => {}
}

export function useAuthFormDisabled(pending: boolean) {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  )
  return !hydrated || pending
}
