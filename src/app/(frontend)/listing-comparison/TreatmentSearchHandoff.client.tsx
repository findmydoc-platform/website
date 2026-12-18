'use client'

import { usePathname } from 'next/navigation'
import { createContext, useContext, useState, type ReactNode, type RefObject } from 'react'

type TreatmentSearchHandoff = { href: string; value: string }

const PendingSearch = createContext<RefObject<TreatmentSearchHandoff | null> | null>(null)

export function TreatmentSearchHandoffProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [handoff, setHandoff] = useState(() => ({
    pathname,
    pendingSearch: { current: null } as RefObject<TreatmentSearchHandoff | null>,
  }))
  if (handoff.pathname !== pathname) {
    setHandoff({ pathname, pendingSearch: { current: null } })
  }

  return <PendingSearch.Provider value={handoff.pendingSearch}>{children}</PendingSearch.Provider>
}

export function useTreatmentSearchHandoff() {
  return useContext(PendingSearch)
}
