'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { createContext, type ReactNode, useCallback, useContext, useState } from 'react'

import { publicPageLocaleFromPath } from '@/i18n/publicNavigationPath'
import { isAuthConfirmationPath, uiCopyLocaleFromPath } from '@/i18n/requestLocale'
import type { ContentLocale } from '@/utilities/contentLocalization'
import type { TemporaryLandingLocale } from '@/features/temporaryLandingMode/i18n'

type DocumentLocale = ContentLocale | TemporaryLandingLocale
const ActiveDocumentLanguage = createContext<DocumentLocale | undefined>(undefined)

export function useDocumentLanguage() {
  return useContext(ActiveDocumentLanguage)
}

export function CmsDocumentLanguage({
  locale,
  as: Tag = 'div',
  className,
  children,
}: {
  locale: DocumentLocale
  as?: 'article' | 'div'
  className?: string
  children: ReactNode
}) {
  return (
    <Tag lang={locale} data-document-language={locale} className={className}>
      {children}
    </Tag>
  )
}

export function DocumentLanguage({
  children,
  initialLocale,
}: {
  children?: ReactNode
  initialLocale?: DocumentLocale
}) {
  const pathname = usePathname()
  const [initialPath] = useState(pathname)
  const search = useSearchParams()
  const confirmationLocale =
    pathname && isAuthConfirmationPath(pathname) ? (uiCopyLocaleFromPath(pathname, search) ?? 'en') : null
  const [locale, setLocale] = useState(confirmationLocale ?? initialLocale)
  const observeLanguage = useCallback(
    (root: HTMLDivElement | null) => {
      if (!root) return
      const document = root.ownerDocument
      const updateLanguage = () => {
        const explicitLocale = root.querySelector<HTMLElement>('[data-document-language]')?.lang
        const path = pathname || window.location.pathname
        const defaultLocale =
          confirmationLocale ??
          (pathname === initialPath && initialLocale ? initialLocale : publicPageLocaleFromPath(path))
        const next =
          explicitLocale === 'de' || explicitLocale === 'en' || explicitLocale === 'tr' ? explicitLocale : defaultLocale
        if (document.documentElement.lang !== next) document.documentElement.lang = next
        setLocale(next)
      }
      const observer = new MutationObserver(updateLanguage)
      observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-document-language'],
      })
      updateLanguage()
      return () => observer.disconnect()
    },
    [confirmationLocale, initialLocale, initialPath, pathname],
  )

  return (
    <ActiveDocumentLanguage.Provider value={locale}>
      <div ref={observeLanguage} className="contents">
        {children}
      </div>
    </ActiveDocumentLanguage.Provider>
  )
}
