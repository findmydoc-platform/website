import React from 'react'
import { Button, type ButtonProps } from '@/components/atoms/button'
import { cn } from '@/utilities/ui'

import NavigationLink, { type NavigationLinkProps } from './NavigationLink'

export type UiLinkProps = {
  href: string
  ariaLabel?: string
  ariaCurrent?: NavigationLinkProps['aria-current']
  hrefLang?: string
  appearance?: 'inline' | ButtonProps['variant']
  children?: React.ReactNode
  className?: string
  hoverEffect?: ButtonProps['hoverEffect']
  label?: string | null
  newTab?: boolean
  prefetchApproval?: NavigationLinkProps['prefetchApproval']
  ref?: React.Ref<HTMLAnchorElement>
  size?: ButtonProps['size'] | null
  shape?: ButtonProps['shape']
  variant?: 'default' | 'content' | 'footer'
}

export const UiLink: React.FC<UiLinkProps> = (props) => {
  const {
    href,
    ariaLabel,
    ariaCurrent,
    hrefLang,
    appearance = 'inline',
    children,
    className,
    hoverEffect,
    label,
    newTab,
    prefetchApproval,
    ref,
    size: sizeFromProps,
    shape,
    variant = 'default',
  } = props

  if (!href) return null

  const size = appearance === 'link' ? 'default' : sizeFromProps
  const newTabProps = newTab ? { rel: 'noopener noreferrer', target: '_blank' } : {}

  const variantClasses = variant === 'footer' ? 'text-normal text-supporting-foreground hover:text-foreground' : ''
  const inlineClasses = variant === 'content' ? 'text-link' : variantClasses

  if (appearance === 'inline') {
    return (
      <NavigationLink
        className={cn(className, inlineClasses)}
        href={href}
        aria-label={ariaLabel}
        aria-current={ariaCurrent}
        hrefLang={hrefLang}
        prefetchApproval={prefetchApproval}
        ref={ref}
        {...newTabProps}
      >
        {label && label}
        {children && children}
      </NavigationLink>
    )
  }

  return (
    <Button asChild className={className} hoverEffect={hoverEffect} size={size} shape={shape} variant={appearance}>
      <NavigationLink
        className={cn(className, variantClasses)}
        href={href}
        aria-label={ariaLabel}
        aria-current={ariaCurrent}
        hrefLang={hrefLang}
        prefetchApproval={prefetchApproval}
        ref={ref}
        {...newTabProps}
      >
        {label && label}
        {children && children}
      </NavigationLink>
    </Button>
  )
}
