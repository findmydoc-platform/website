'use client'

import { usePathname } from 'next/navigation'
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'

type TreatmentSearchHandoff = { href: string; value: string }

const PendingSearch = createContext<{
  pending: TreatmentSearchHandoff | null
  save: (pending: TreatmentSearchHandoff | null) => void
} | null>(null)

export function TreatmentSearchHandoffProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [handoff, setHandoff] = useState<{ pathname: string; pending: TreatmentSearchHandoff | null }>({
    pathname,
    pending: null,
  })
  if (handoff.pathname !== pathname) {
    const pending = handoff.pending?.href.split('?')[0] === pathname ? handoff.pending : null
    setHandoff({ pathname, pending })
  }
  const save = useCallback((pending: TreatmentSearchHandoff | null) => {
    setHandoff((current) => (current.pending === pending ? current : { ...current, pending }))
  }, [])

  return <PendingSearch.Provider value={{ pending: handoff.pending, save }}>{children}</PendingSearch.Provider>
}

export function useTreatmentSearchHandoff() {
  return useContext(PendingSearch)
}
