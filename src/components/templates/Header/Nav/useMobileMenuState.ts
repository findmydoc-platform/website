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

      const header = menu.closest('header')
      const trigger = menuButtonRef?.current
      const positionMenu = () => {
        if (trigger && getComputedStyle(trigger).display === 'none') {
          if (menu.contains(document.activeElement) || document.activeElement === trigger) focusFallbackTarget()
          close()
          return
        }
        if (header)
          menu.style.setProperty('--site-header-height', `${Math.max(0, header.getBoundingClientRect().bottom)}px`)
      }
      positionMenu()
      const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(positionMenu) : null
      if (header) observer?.observe(header)
      if (trigger) observer?.observe(trigger)
      window.addEventListener('scroll', positionMenu, { passive: true })

      const handleFocus = (event: FocusEvent) => {
        if (header && event.target instanceof Node && !header.contains(event.target)) close()
      }
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') close({ returnFocus: true })
      }
      document.addEventListener('keydown', handleKeyDown)
      document.addEventListener('focusin', handleFocus)
      return () => {
        document.body.style.overflow = previousOverflow
        observer?.disconnect()
        window.removeEventListener('scroll', positionMenu)
        document.removeEventListener('focusin', handleFocus)
        document.removeEventListener('keydown', handleKeyDown)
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
