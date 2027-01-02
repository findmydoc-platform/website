import React from 'react'
import Image, { type StaticImageData } from 'next/image'

import type { ComboboxOption } from '@/components/atoms/combobox'
import type { ClinicSearchBarCopy } from '@/components/molecules/ClinicSearchBar'
import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { Container } from '@/components/molecules/Container'
import { UiLink, type UiLinkProps } from '@/components/molecules/Link'
import { SectionHeading } from '@/components/molecules/SectionHeading'
import { LandingHeroSearchBarClient } from './LandingHeroSearchBar.client'
import { cn } from '@/utilities/ui'
import type { ResolvedMediaImage } from '@/utilities/media/resolveMediaImage'
import { HeroImageDisclosureFrame } from '../HeroImageDisclosureFrame.client'

type LandingHeroImageObject = {
  src: string
  alt?: string | null
  sizes?: string
  quality?: number
  objectPosition?: string
}

export type LandingHeroAction = {
  href: string
  hrefLang?: string
  label: string
  appearance?: Exclude<UiLinkProps['appearance'], 'inline'>
  newTab?: boolean
}

export type LandingHeroProps = {
  title: string
  description: string
  image?: ResolvedMediaImage | LandingHeroImageObject | string | StaticImageData
  aiDisclosure?: AiImageDisclosureDisplay
  variant?: 'clinic-landing' | 'homepage' | 'image-backdrop'
  actions?: LandingHeroAction[]
  socialLinks?: {
    href: string
    label: string
    icon: React.ReactNode
  }[]
  searchCopy?: ClinicSearchBarCopy
  searchDestination?: string
  searchOptions?: {
    service: ComboboxOption[]
    location: ComboboxOption[]
  }
}

export const LandingHero: React.FC<LandingHeroProps> = ({
  title,
  description,
  image,
  aiDisclosure,
  variant = 'clinic-landing',
  actions,
  socialLinks,
  searchOptions,
  searchCopy,
  searchDestination,
}) => {
  const isHomepage = variant === 'homepage'
  const isClinicLanding = variant === 'clinic-landing'
  const isImageBackdrop = variant === 'image-backdrop'
  const hasImageObject = typeof image === 'object' && image !== null && 'src' in image
  const imageSrc = hasImageObject ? image.src : image
  const disclosure = imageSrc ? aiDisclosure : undefined
  const imageAlt = hasImageObject && 'alt' in image ? (image.alt ?? '') : 'Hero Background'
  const imageSizes = hasImageObject && 'sizes' in image ? image.sizes : undefined
  const imageQuality = hasImageObject && 'quality' in image ? image.quality : undefined
  const imageObjectPosition = hasImageObject && 'objectPosition' in image ? image.objectPosition : undefined

  const renderActions = (className?: string) => {
    if (!actions?.length) return null

    return (
      <div className={cn('flex flex-col gap-3 sm:flex-row', className)}>
        {actions.map((action, index) => {
          const appearance = action.appearance ?? (index === 0 ? 'accent' : 'secondary')

          return (
            <UiLink
              key={`${action.href}-${action.label}`}
              href={action.href}
              hrefLang={action.hrefLang}
              label={action.label}
              appearance={appearance}
              className={isImageBackdrop ? 'rounded-full' : undefined}
              hoverEffect={isImageBackdrop && appearance === 'secondary' ? 'slideFill' : undefined}
              newTab={action.newTab}
              size="lg"
            />
          )
        })}
      </div>
    )
  }

  if (isImageBackdrop) {
    return (
      <section>
        <HeroImageDisclosureFrame
          display={disclosure}
          className="relative isolate flex min-h-[34rem] items-center overflow-hidden bg-site-canvas py-14 sm:min-h-[40rem] sm:py-20 lg:min-h-[44rem]"
        >
          {imageSrc ? (
            <div className="absolute inset-0 -z-10 overflow-hidden">
              <Image
                src={imageSrc}
                alt={imageAlt}
                fill
                sizes={imageSizes ?? '100vw'}
                quality={imageQuality ?? 75}
                priority
                className="object-cover"
                style={imageObjectPosition ? { objectPosition: imageObjectPosition } : undefined}
              />
              <div className="absolute inset-0 bg-site-canvas/45" />
              <div className="absolute inset-0 bg-linear-to-r from-site-canvas via-site-canvas/82 to-site-canvas/18" />
            </div>
          ) : null}
          <Container className="relative z-10">
            <div className="max-w-2xl">
              <SectionHeading
                className="gap-7"
                title={title}
                description={description}
                size="hero"
                align="left"
                headingAs="h1"
                titleClassName="text-left text-5xl leading-[1.05] text-balance text-secondary sm:text-6xl lg:text-7xl"
                descriptionClassName="max-w-xl text-left text-base leading-8 text-secondary/78 sm:text-lg sm:leading-9"
              />
              {renderActions('mt-9')}
            </div>
          </Container>
        </HeroImageDisclosureFrame>
      </section>
    )
  }

  return (
    <section>
      <HeroImageDisclosureFrame
        display={disclosure}
        className={cn(
          'relative flex items-center justify-center bg-site-canvas py-14 sm:py-20',
          isClinicLanding
            ? 'min-h-[34rem] overflow-hidden sm:min-h-[48rem]'
            : 'min-h-[32rem] flex-col py-9 sm:py-16 md:min-h-[39rem] lg:py-20 lg:pb-28',
          disclosure && 'max-sm:pt-16 max-sm:pb-14',
        )}
      >
        {imageSrc ? (
          <div className="absolute inset-0 z-0 overflow-hidden">
            <Image
              src={imageSrc}
              alt={imageAlt}
              fill
              sizes={imageSizes ?? '100vw'}
              quality={imageQuality}
              className="object-cover object-center"
              style={imageObjectPosition ? { objectPosition: imageObjectPosition } : undefined}
              priority
            />
            <div className="absolute inset-0 bg-site-canvas/75" />
          </div>
        ) : null}

        <Container className="relative z-10 flex flex-col items-center gap-8 text-center md:gap-10">
          <div className={cn('w-full', isHomepage && '@container')}>
            <SectionHeading
              className="w-full"
              title={title}
              description={description}
              size="hero"
              align="center"
              headingAs="h1"
              spacing={isHomepage ? 'editorial' : undefined}
              titleClassName={cn(
                'font-semibold',
                isHomepage &&
                  'text-[clamp(1.5rem,0.5rem+6cqi,3rem)] leading-[1.14] text-balance wrap-anywhere md:text-[clamp(3rem,1rem+3.6cqi,var(--text-6xl))]',
              )}
            />
          </div>

          {isClinicLanding && Array.isArray(socialLinks) && socialLinks.length > 0 && (
            <div className="flex space-x-6">
              {socialLinks.map((item) => (
                <a key={item.label} href={item.href} className="text-foreground transition-colors hover:text-primary">
                  {item.icon}
                  <span className="sr-only">{item.label}</span>
                </a>
              ))}
            </div>
          )}

          {renderActions('mt-2')}

          {isClinicLanding && (
            <div className="mt-10 animate-bounce sm:mt-16">
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="h-6 w-6 rotate-90 text-foreground"
                aria-hidden="true"
              >
                <path
                  d="M9 18L15 12L9 6"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}
        </Container>

        {isHomepage && (
          <div
            data-hero-search=""
            className="relative z-20 mt-8 w-full px-4 lg:absolute lg:inset-x-0 lg:bottom-0 lg:mt-0 lg:translate-y-1/2"
          >
            <LandingHeroSearchBarClient
              className="mx-auto"
              copy={searchCopy}
              destination={searchDestination}
              serviceOptions={searchOptions?.service}
              locationOptions={searchOptions?.location}
            />
          </div>
        )}
      </HeroImageDisclosureFrame>
    </section>
  )
}
