'use client'

import { usePathname } from 'next/navigation'
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'

import type { PublicBoundaryCopy } from '@/features/uiCopy/publicErrors'
import { publicPageLocaleFromPath } from '@/i18n/publicNavigationPath'
import type { UiCopyLocale } from '@/i18n/requestLocale'

type ErrorSnapshot = { copy: PublicBoundaryCopy; previewLocale?: UiCopyLocale }

const PublicErrorCopy = createContext<ErrorSnapshot | null>(null)
const PublishPublicErrorCopy = createContext<((snapshot: ErrorSnapshot) => void) | null>(null)

export function PublicErrorCopyProvider({ children, copy, previewLocale }: ErrorSnapshot & { children: ReactNode }) {
  const [snapshot, publish] = useState<ErrorSnapshot | null>(null)
  return (
    <PublishPublicErrorCopy.Provider value={publish}>
      <PublicErrorCopy.Provider value={snapshot ?? { copy, previewLocale }}>{children}</PublicErrorCopy.Provider>
    </PublishPublicErrorCopy.Provider>
  )
}

export function PublicErrorCopySnapshot({ copy, previewLocale }: ErrorSnapshot) {
  const publish = useContext(PublishPublicErrorCopy)
  useLayoutEffect(() => publish?.({ copy, previewLocale }), [copy, previewLocale, publish])
  return null
}

export function usePublicErrorCopy() {
  const pathname = usePathname()
  const snapshot = useContext(PublicErrorCopy)
  const locale = snapshot?.previewLocale ?? publicPageLocaleFromPath(pathname ?? '/')
  return { locale, copy: snapshot?.copy[locale] }
}
