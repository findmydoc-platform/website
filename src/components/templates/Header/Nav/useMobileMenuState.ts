'use client'

import { useCallback, useState, type RefObject } from 'react'

type UseMobileMenuStateOptions = {
  getFallbackFocusTarget?: () => HTMLElement | null
  menuButtonRef?: RefObject<HTMLButtonElement | null>
}

export function useMobileMenuState(
  hasMenuItems: boolean,
  { getFallbackFocusTarget, menuButtonRef }: UseMobileMenuStateOptions = {},
) {
  const [requestedOpen, setRequestedOpen] = useState(false)
  const isOpen = hasMenuItems && requestedOpen

  const focusMenuButton = useCallback(() => {
    menuButtonRef?.current?.focus({ preventScroll: true })
  }, [menuButtonRef])

  const focusFallbackTarget = useCallback(() => {
    getFallbackFocusTarget?.()?.focus({ preventScroll: true })
  }, [getFallbackFocusTarget])

  const close = useCallback(
    ({ returnFocus = false }: { returnFocus?: boolean } = {}) => {
      setRequestedOpen(false)

      if (returnFocus) {
        focusMenuButton()
      }
    },
    [focusMenuButton],
  )

  const toggle = useCallback(() => {
    setRequestedOpen((current) => !current)
  }, [])

  if (!hasMenuItems && requestedOpen) setRequestedOpen(false)

  const attachMobileNavigation = useCallback(
    (menu: HTMLElement | null) => {
      if (!menu) return
      const document = menu.ownerDocument
      const previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') close({ returnFocus: true })
      }
      const mediaQuery = window.matchMedia?.('(min-width: 1024px)')
      const handleViewportChange = (event: MediaQueryListEvent) => {
        if (event.matches) close()
      }
      document.addEventListener('keydown', handleKeyDown)
      mediaQuery?.addEventListener('change', handleViewportChange)
      return () => {
        document.body.style.overflow = previousOverflow
        document.removeEventListener('keydown', handleKeyDown)
        mediaQuery?.removeEventListener('change', handleViewportChange)
        queueMicrotask(() => {
          if (!menu.isConnected && !menuButtonRef?.current?.isConnected) focusFallbackTarget()
        })
      }
    },
    [close, focusFallbackTarget, menuButtonRef],
  )

  return {
    attachMobileNavigation,
    close,
    isOpen,
    toggle,
  }
}
