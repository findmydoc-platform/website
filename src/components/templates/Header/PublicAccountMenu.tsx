'use client'

import Link from '@/components/molecules/Link/NavigationLink'
import {
  CircleUserRound,
  Heart,
  Hospital,
  Inbox,
  LogIn,
  LogOut,
  UserPlus,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import * as React from 'react'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/atoms/avatar'
import { Button } from '@/components/atoms/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/atoms/dropdown-menu'
import { cn } from '@/utilities/ui'

export type PublicAccountMenuState =
  | {
      kind: 'guest'
    }
  | {
      avatarUrl?: string
      displayName: string
      email?: string
      kind: 'patient'
    }

export type PublicAccountMenuLinkValue = string | null

export type PublicAccountMenuLinks = {
  clinicPartner: PublicAccountMenuLinkValue
  dashboard: PublicAccountMenuLinkValue
  favorites: PublicAccountMenuLinkValue
  help: PublicAccountMenuLinkValue
  login: PublicAccountMenuLinkValue
  profile: PublicAccountMenuLinkValue
  registerPatient: PublicAccountMenuLinkValue
  signOut: PublicAccountMenuLinkValue
}

const DEFAULT_PUBLIC_ACCOUNT_MENU_LINKS: PublicAccountMenuLinks = {
  clinicPartner: '/partners/clinics',
  dashboard: '/patient/inquiries',
  favorites: '/patient/favorites',
  help: '/contact',
  login: '/login/patient',
  profile: '/patient/profile',
  registerPatient: '/register/patient',
  signOut: '/logout',
}

type PublicAccountMenuCopy = {
  signIn: string
  openGuest: string
  openPatient?: string
  title: string
  description: string
  patientLogin: string
  registerPatient: string
  inquiries: string
  favorites: string
  profile: string
  signOut: string
  clinicPartners: string
}

const defaultCopy: PublicAccountMenuCopy = {
  signIn: 'Sign in',
  openGuest: 'Sign in, open account menu',
  title: 'Patient account',
  description: 'Sign in or create an account.',
  patientLogin: 'Patient login',
  registerPatient: 'Create patient account',
  inquiries: 'My inquiries',
  favorites: 'Favorites',
  profile: 'Profile',
  signOut: 'Sign out',
  clinicPartners: 'For clinics',
}

type PublicAccountMenuProps = {
  className?: string
  clinicPartnerHrefLang?: string
  copy?: PublicAccountMenuCopy
  lang?: string
  links?: Partial<PublicAccountMenuLinks>
  state: PublicAccountMenuState
}

type AccountMenuLinkItemProps = {
  className?: string
  href?: PublicAccountMenuLinkValue
  hrefLang?: string
  icon: LucideIcon
  label: string
}

type AccountTriggerButtonProps = React.ComponentPropsWithoutRef<typeof Button>

const getInitials = (name: string): string => {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')

  return initials || 'FM'
}

const AccountMenuLinkItem = ({ className, href, hrefLang, icon: Icon, label }: AccountMenuLinkItemProps) => {
  if (!href) return null

  return (
    <DropdownMenuItem
      asChild
      className={cn(
        'min-h-11 !cursor-pointer !text-foreground no-underline hover:!bg-muted/60 hover:!text-foreground focus:!bg-muted/60 focus:!text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid active:!text-foreground data-[highlighted]:!bg-muted/60 data-[highlighted]:!text-foreground [&_svg]:text-supporting-foreground',
        className,
      )}
    >
      <Link href={href} hrefLang={hrefLang}>
        <Icon aria-hidden />
        <span className="min-w-0 whitespace-normal">{label}</span>
      </Link>
    </DropdownMenuItem>
  )
}

type AccountMenuItemConfig = {
  className?: string
  href?: PublicAccountMenuLinkValue
  hrefLang?: string
  icon: LucideIcon
  label: string
}

const renderMenuGroup = (items: AccountMenuItemConfig[]) => {
  const visibleItems = items.filter((item) => item.href)
  if (visibleItems.length === 0) return null

  return (
    <DropdownMenuGroup>
      {visibleItems.map((item) => (
        <AccountMenuLinkItem key={item.label} {...item} />
      ))}
    </DropdownMenuGroup>
  )
}

const GuestTrigger = React.forwardRef<HTMLButtonElement, AccountTriggerButtonProps & { label: string }>(
  ({ className, label, ...props }, ref) => (
    <Button
      ref={ref}
      type="button"
      hoverEffect="none"
      variant="ghost"
      className={cn(
        'size-[44px] rounded-md p-0 font-bold text-foreground hover:bg-transparent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-hidden md:size-auto md:min-h-11 md:gap-2.5 md:rounded-sm md:px-2 md:py-1.5 md:text-base',
        className,
      )}
      {...props}
    >
      <CircleUserRound aria-hidden className="size-[20px] shrink-0" />
      <span className="hidden md:inline">{label}</span>
    </Button>
  ),
)
GuestTrigger.displayName = 'GuestTrigger'

const PatientTrigger = React.forwardRef<
  HTMLButtonElement,
  AccountTriggerButtonProps & { state: Extract<PublicAccountMenuState, { kind: 'patient' }> }
>(({ className, state, ...props }, ref) => (
  <Button
    ref={ref}
    type="button"
    variant="ghost"
    className={cn(
      'size-[44px] rounded-full border-0 bg-transparent p-0 hover:bg-card focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      className,
    )}
    {...props}
  >
    <Avatar aria-hidden className="size-[36px] border border-border bg-muted">
      {state.avatarUrl ? <AvatarImage src={state.avatarUrl} alt="" /> : null}
      <AvatarFallback className="text-xs font-semibold text-foreground">
        {getInitials(state.displayName)}
      </AvatarFallback>
    </Avatar>
  </Button>
))
PatientTrigger.displayName = 'PatientTrigger'

const GuestMenuContent = ({
  links,
  clinicPartnerHrefLang,
  copy,
}: {
  links: PublicAccountMenuLinks
  clinicPartnerHrefLang?: string
  copy: PublicAccountMenuCopy
}) => {
  const primaryGroup = renderMenuGroup([
    { href: links.login, icon: LogIn, label: copy.patientLogin },
    { href: links.registerPatient, icon: UserPlus, label: copy.registerPatient },
  ])
  const secondaryGroup = renderMenuGroup([
    { href: links.clinicPartner, hrefLang: clinicPartnerHrefLang, icon: Hospital, label: copy.clinicPartners },
  ])

  return (
    <>
      <DropdownMenuLabel className="px-2 py-2">
        <span className="block text-sm font-semibold text-foreground">{copy.title}</span>
        <span className="block text-xs font-normal text-supporting-foreground">{copy.description}</span>
      </DropdownMenuLabel>
      {primaryGroup}
      {primaryGroup && secondaryGroup ? <DropdownMenuSeparator /> : null}
      {secondaryGroup}
    </>
  )
}

const PatientMenuContent = ({
  links,
  copy,
  state,
}: {
  links: PublicAccountMenuLinks
  copy: PublicAccountMenuCopy
  state: Extract<PublicAccountMenuState, { kind: 'patient' }>
}) => {
  const primaryGroup = renderMenuGroup([
    { href: links.dashboard, icon: Inbox, label: copy.inquiries },
    { href: links.profile, icon: UserRound, label: copy.profile },
    { href: links.favorites, icon: Heart, label: copy.favorites },
  ])
  const secondaryGroup = renderMenuGroup([
    {
      href: links.signOut,
      icon: LogOut,
      label: copy.signOut,
      className:
        '!text-destructive hover:!text-destructive focus:!text-destructive active:!text-destructive [&_svg]:text-destructive focus:[&_svg]:text-destructive',
    },
  ])

  return (
    <>
      <DropdownMenuLabel className="max-w-72 px-3 py-3 font-normal">
        <span className="block min-w-0">
          <span className="block text-sm font-semibold text-foreground">{state.displayName}</span>
          {state.email ? <span className="block pt-0.5 text-xs text-supporting-foreground">{state.email}</span> : null}
        </span>
      </DropdownMenuLabel>
      {primaryGroup || secondaryGroup ? <DropdownMenuSeparator /> : null}
      {primaryGroup}
      {primaryGroup && secondaryGroup ? <DropdownMenuSeparator /> : null}
      {secondaryGroup}
    </>
  )
}

export const PublicAccountMenu = ({
  className,
  clinicPartnerHrefLang,
  copy = defaultCopy,
  lang = 'en',
  links: linkOverrides,
  state,
}: PublicAccountMenuProps) => {
  const links = { ...DEFAULT_PUBLIC_ACCOUNT_MENU_LINKS, ...linkOverrides }

  return (
    <div lang={lang} className={cn('flex shrink-0 items-center', className)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {state.kind === 'guest' ? (
            <GuestTrigger aria-label={copy.openGuest} label={copy.signIn} />
          ) : (
            <PatientTrigger
              aria-label={copy.openPatient ?? `${getInitials(state.displayName)}, open account menu`}
              state={state}
            />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          lang={lang}
          align="end"
          sideOffset={8}
          className="w-[min(18rem,calc(100vw-32px))] min-w-0 overscroll-contain wrap-anywhere duration-200 ease-out motion-reduce:duration-0 motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none"
        >
          {state.kind === 'guest' ? (
            <GuestMenuContent links={links} clinicPartnerHrefLang={clinicPartnerHrefLang} copy={copy} />
          ) : (
            <PatientMenuContent links={links} copy={copy} state={state} />
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
