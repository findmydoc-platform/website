'use client'

import React, { useCallback, useRef, useState } from 'react'
import Link from '@/components/molecules/Link/NavigationLink'
import { ChevronDown, Menu, X } from 'lucide-react'
import { cn } from '@/utilities/ui'
import { UiLink } from '@/components/molecules/Link'
import type { HeaderNavItem } from '@/utilities/normalizeNavItems'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/atoms/accordion'
import { useMobileMenuState } from './useMobileMenuState'
import { closeAfterHover } from './close-after-hover'

const getNavItemKey = (item: HeaderNavItem, index: number): string =>
  item.href ?? `group-${index}-${item.label ?? 'item'}`
const mobileMenuId = 'header-mobile-navigation'
const currentPageClass = 'underline decoration-primary decoration-2 underline-offset-4'

function restoreHiddenFocus(event: React.FocusEvent<HTMLElement>, target: HTMLElement | null, onHidden?: () => void) {
  if (getComputedStyle(event.currentTarget).display !== 'none') return
  onHidden?.()
  if (!target || event.relatedTarget) return
  const document = event.currentTarget.ownerDocument
  queueMicrotask(() => {
    if (document.activeElement === document.body) target.focus()
  })
}

export type HeaderNavCopy = { main: string; mobile: string; open: string; close: string }

const defaultCopy: HeaderNavCopy = {
  main: 'Main navigation',
  mobile: 'Mobile navigation',
  open: 'Open menu',
  close: 'Close menu',
}

const DesktopDropdown: React.FC<{
  item: HeaderNavItem
  open: boolean
  onOpen: () => void
  onClose: () => void
  onCloseWithDelay: () => void
}> = ({ item, open, onOpen, onClose, onCloseWithDelay }) => {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        triggerRef.current?.focus()
        onClose()
      }
    },
    [onClose, open],
  )

  const handleBlur = useCallback(
    (e: React.FocusEvent<HTMLDivElement>) => {
      const nextTarget = e.relatedTarget as Node | null
      if (!e.currentTarget.contains(nextTarget)) {
        onClose()
      }
    },
    [onClose],
  )

  return (
    <div
      className="relative max-w-full min-w-0"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') onOpen()
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse') onCloseWithDelay()
      }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        className={cn(
          'flex max-w-full items-center gap-1 rounded-sm px-1.5 py-1 text-left font-bold text-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden',
          item.current && currentPageClass,
        )}
        aria-expanded={open}
        onClick={() => (open ? onClose() : onOpen())}
      >
        {item.label}
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 transition-transform duration-200', open && 'rotate-180')}
          aria-hidden
        />
      </button>

      {open && (
        <div className="absolute top-full left-0 z-50 mt-2 max-h-[60dvh] min-w-52 overflow-y-auto overscroll-contain rounded-md border border-site-divider bg-card p-2 shadow-sm">
          <ul className="space-y-1">
            {item.subItems?.map((sub) => {
              const newTabProps = sub.newTab ? { rel: 'noopener noreferrer' as const, target: '_blank' as const } : {}
              return (
                <li key={sub.href}>
                  <Link
                    href={sub.href}
                    hrefLang={sub.hrefLang}
                    aria-current={sub.current ? 'page' : undefined}
                    className={cn(
                      'block rounded-sm px-3 py-2 text-foreground transition-colors hover:bg-site-section hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                      sub.current && currentPageClass,
                    )}
                    onClick={onClose}
                    {...newTabProps}
                  >
                    {sub.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

const MobileMenu: React.FC<{
  navItems: HeaderNavItem[]
  open: boolean
  onClose: () => void
  menuRef: React.Ref<HTMLElement>
  onBlurCapture: React.FocusEventHandler<HTMLElement>
  label: string
}> = ({ navItems, open, onClose, menuRef, onBlurCapture, label }) => {
  if (!open) return null

  return (
    <nav
      id={mobileMenuId}
      ref={menuRef}
      onBlurCapture={onBlurCapture}
      className="fixed inset-x-0 top-[var(--site-header-height,4.25rem)] bottom-0 z-[60] border-t border-site-divider/70 bg-site-chrome/98 wrap-anywhere shadow-lg backdrop-blur lg:hidden lg:@max-[64rem]/site-header:block"
      aria-label={label}
    >
      <div className="flex h-full flex-col overflow-y-auto overscroll-contain px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        {navItems.map((item, index) => {
          const itemKey = getNavItemKey(item, index)

          if (item.subItems && item.subItems.length > 0) {
            return (
              <Accordion key={itemKey} type="single" collapsible>
                <AccordionItem value={`mobile-${itemKey}`} className="border-site-divider/70">
                  <AccordionTrigger
                    className={cn(
                      'min-h-11 gap-2 py-3 text-base font-semibold text-foreground hover:text-foreground',
                      item.current ? currentPageClass : 'hover:no-underline',
                    )}
                    iconClassName="text-supporting-foreground"
                  >
                    {item.label}
                  </AccordionTrigger>
                  <AccordionContent className="border-t-0 pt-0 pb-3">
                    <div className="flex flex-col gap-1 pl-4">
                      {item.subItems.map((sub) => {
                        const newTabProps = sub.newTab
                          ? { rel: 'noopener noreferrer' as const, target: '_blank' as const }
                          : {}
                        return (
                          <Link
                            key={sub.href}
                            href={sub.href}
                            hrefLang={sub.hrefLang}
                            aria-current={sub.current ? 'page' : undefined}
                            className={cn(
                              'min-h-11 rounded-sm px-3 py-3 text-sm text-foreground transition-colors hover:bg-site-section hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                              sub.current && currentPageClass,
                            )}
                            onClick={onClose}
                            {...newTabProps}
                          >
                            {sub.label}
                          </Link>
                        )
                      })}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            )
          }

          if (!item.href) {
            return (
              <span key={itemKey} className="block min-h-11 py-3 text-base font-semibold text-foreground">
                {item.label}
              </span>
            )
          }

          const newTabProps = item.newTab ? { rel: 'noopener noreferrer' as const, target: '_blank' as const } : {}
          return (
            <Link
              key={itemKey}
              href={item.href}
              hrefLang={item.hrefLang}
              aria-current={item.current ? 'page' : undefined}
              onClick={onClose}
              className={cn(
                'block min-h-11 py-3 text-base font-semibold text-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                item.current && currentPageClass,
              )}
              {...newTabProps}
            >
              {item.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

export const HeaderNav: React.FC<{ navItems: HeaderNavItem[]; copy?: HeaderNavCopy }> = ({
  navItems,
  copy = defaultCopy,
}) => {
  const items = navItems || []
  const hasMobileMenuItems = items.length > 0
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null)
  const closeDelayRef = useRef<(() => void) | null>(null)
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  const getHeaderLogoLink = useCallback(() => document.querySelector<HTMLAnchorElement>('header a[data-site-home]'), [])
  const {
    attachMobileNavigation,
    close: closeMobileMenu,
    isOpen: isMobileMenuOpen,
    toggle: toggleMobileMenu,
  } = useMobileMenuState(hasMobileMenuItems, {
    getFallbackFocusTarget: getHeaderLogoLink,
    menuButtonRef: mobileMenuButtonRef,
  })
  const restoreMobileFocus = (event: React.FocusEvent<HTMLElement>) => {
    restoreHiddenFocus(event, getHeaderLogoLink(), closeMobileMenu)
  }

  const clearCloseDelay = useCallback(() => {
    closeDelayRef.current?.()
    closeDelayRef.current = null
  }, [])

  const closeDropdown = useCallback(() => {
    clearCloseDelay()
    setOpenIndex(null)
  }, [clearCloseDelay])

  const closeDropdownWithDelay = useCallback(() => {
    clearCloseDelay()
    closeDelayRef.current = closeAfterHover(() => {
      setOpenIndex(null)
      closeDelayRef.current = null
    })
  }, [clearCloseDelay])

  const openDropdownAtIndex = useCallback(
    (index: number) => {
      clearCloseDelay()
      setOpenIndex(index)
    },
    [clearCloseDelay],
  )

  const hasOpenDropdown = openIndex !== null
  const attachDesktopNavigation = useCallback(
    (navigation: HTMLElement | null) => {
      if (!navigation) return
      const document = navigation.ownerDocument
      const handleClickOutside = (event: MouseEvent) => {
        const target = event.target
        if (!(target instanceof Node) || navigation.contains(target)) return
        closeDropdown()
      }
      if (hasOpenDropdown) document.addEventListener('click', handleClickOutside)
      return () => {
        if (hasOpenDropdown) document.removeEventListener('click', handleClickOutside)
        clearCloseDelay()
      }
    },
    [clearCloseDelay, closeDropdown, hasOpenDropdown],
  )

  return (
    <>
      <nav
        ref={attachDesktopNavigation}
        onBlurCapture={(event) => restoreHiddenFocus(event, mobileMenuButtonRef.current)}
        className="hidden min-w-0 flex-wrap items-center gap-x-6 gap-y-2 wrap-anywhere lg:flex lg:@max-[64rem]/site-header:hidden"
        aria-label={copy.main}
      >
        {items.map((item, i) => {
          const itemKey = getNavItemKey(item, i)

          if (item.subItems && item.subItems.length > 0) {
            return (
              <DesktopDropdown
                key={itemKey}
                item={item}
                open={openIndex === i}
                onOpen={() => openDropdownAtIndex(i)}
                onClose={closeDropdown}
                onCloseWithDelay={closeDropdownWithDelay}
              />
            )
          }

          if (!item.href) {
            return (
              <span key={itemKey} className="rounded-sm px-1.5 py-1 font-bold text-foreground">
                {item.label}
              </span>
            )
          }

          return (
            <UiLink
              key={itemKey}
              href={item.href}
              hrefLang={item.hrefLang}
              ariaCurrent={item.current ? 'page' : undefined}
              label={item.label}
              newTab={item.newTab}
              appearance="inline"
              className={cn(
                'rounded-sm px-1.5 py-1 font-bold text-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden',
                item.current && currentPageClass,
              )}
            />
          )
        })}
      </nav>

      {hasMobileMenuItems ? (
        <button
          ref={mobileMenuButtonRef}
          onBlurCapture={restoreMobileFocus}
          type="button"
          className="inline-flex size-[44px] items-center justify-center rounded-md text-foreground transition-colors hover:bg-site-section hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden lg:hidden lg:@max-[64rem]/site-header:inline-flex"
          aria-label={isMobileMenuOpen ? copy.close : copy.open}
          aria-controls={mobileMenuId}
          aria-expanded={isMobileMenuOpen}
          onClick={toggleMobileMenu}
        >
          {isMobileMenuOpen ? <X className="size-[24px]" /> : <Menu className="size-[24px]" />}
        </button>
      ) : null}

      {hasMobileMenuItems ? (
        <MobileMenu
          menuRef={attachMobileNavigation}
          onBlurCapture={restoreMobileFocus}
          navItems={items}
          open={isMobileMenuOpen}
          onClose={closeMobileMenu}
          label={copy.mobile}
        />
      ) : null}
    </>
  )
}
