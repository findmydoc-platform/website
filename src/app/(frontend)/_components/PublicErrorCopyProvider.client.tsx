'use client'

import { usePathname } from 'next/navigation'
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'

import type { PublicBoundaryCopy } from '@/features/uiCopy/publicErrors'
import { publicPageLocaleFromPath } from '@/i18n/publicNavigationPath'

const PublicErrorCopy = createContext<PublicBoundaryCopy | null>(null)
const PublishPublicErrorCopy = createContext<((copy: PublicBoundaryCopy) => void) | null>(null)

export function PublicErrorCopyProvider({ children, copy }: { children: ReactNode; copy: PublicBoundaryCopy }) {
  const [snapshot, publish] = useState<PublicBoundaryCopy | null>(null)
  return (
    <PublishPublicErrorCopy.Provider value={publish}>
      <PublicErrorCopy.Provider value={snapshot ?? copy}>{children}</PublicErrorCopy.Provider>
    </PublishPublicErrorCopy.Provider>
  )
}

export function PublicErrorCopySnapshot({ copy }: { copy: PublicBoundaryCopy }) {
  const publish = useContext(PublishPublicErrorCopy)
  useLayoutEffect(() => publish?.(copy), [copy, publish])
  return null
}

export function usePublicErrorCopy() {
  const pathname = usePathname()
  const locale = publicPageLocaleFromPath(pathname ?? '/')
  return { locale, copy: useContext(PublicErrorCopy)?.[locale] }
}
