import Link from '@/components/molecules/Link/NavigationLink'
import React from 'react'

import { Logo } from '@/components/molecules/Logo/Logo'
import { HeaderNav, type HeaderNavCopy } from './Nav'
import { Container } from '@/components/molecules/Container'
import type { HeaderNavItem } from '@/utilities/normalizeNavItems'

interface HeaderProps {
  navItems: HeaderNavItem[]
  navigationCopy?: HeaderNavCopy
  homeHref?: string
  homeHrefLang?: string
  logoSrc?: string
  languageSwitcher?: React.ReactNode
  rightActions?: React.ReactNode
  showPreviewBadge?: boolean
}

export const Header: React.FC<HeaderProps> = ({
  navItems,
  navigationCopy,
  homeHref = '/',
  homeHrefLang,
  logoSrc,
  languageSwitcher,
  rightActions,
  showPreviewBadge = false,
}) => (
  <header className="@container/site-header relative z-40 bg-site-chrome has-[#header-mobile-navigation]:z-50">
    <Container className="flex items-center justify-between gap-[8px] px-[12px] py-3 min-[375px]:px-[24px] sm:gap-3 sm:px-8 sm:py-4 lg:px-12 xl:px-20 2xl:px-32">
      <Link
        href={homeHref}
        hrefLang={homeHrefLang}
        data-site-home
        className="flex min-h-11 min-w-[96px] items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:max-w-1/3"
      >
        <Logo
          loading="eager"
          priority="high"
          className="h-9 min-[375px]:h-10 sm:h-14"
          src={logoSrc}
          showPreviewBadge={showPreviewBadge}
        />
      </Link>
      <div className="flex min-w-0 items-center gap-[8px] max-lg:shrink-0 sm:gap-3 [&_button]:shrink-0">
        {languageSwitcher}
        <HeaderNav navItems={navItems} copy={navigationCopy} />
        {rightActions}
      </div>
    </Container>
  </header>
)
