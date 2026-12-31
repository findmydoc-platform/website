import React from 'react'
import { Check } from 'lucide-react'
import type { StaticImageData } from 'next/image'

import { Heading } from '@/components/atoms/Heading'
import { Container } from '@/components/molecules/Container'
import { SectionBackground } from '@/components/molecules/SectionBackground'

export type FeatureHeroProps = {
  title: string
  subtitle?: string
  features?: string[]
  media?: {
    src: string | StaticImageData
    alt: string
    width?: number
    height?: number
  }
  bulletStyle?: 'circle' | 'check' | 'both'
}

export const FeatureHero: React.FC<FeatureHeroProps> = ({ title, subtitle, features, media, bulletStyle = 'both' }) => {
  return (
    <SectionBackground
      className="@container flex min-h-(--min-height-hero) items-center justify-center bg-slate-900 text-white"
      media={
        media
          ? {
              src: media.src,
              alt: media.alt,
              width: media.width,
              height: media.height,
              imgClassName: 'opacity-40',
              priority: true,
            }
          : undefined
      }
      overlay={{
        kind: 'custom',
        className: 'bg-linear-to-t from-slate-900 via-(--color-slate-900-40) to-transparent',
      }}
    >
      <Container className="flex flex-col items-center py-20 text-center @max-2xs:px-3">
        <Heading
          as="h1"
          align="center"
          size="h1"
          variant="white"
          className="mb-6 tracking-tight wrap-anywhere hyphens-auto"
        >
          {title}
        </Heading>

        {subtitle && <p className="mb-10 max-w-2xl text-lg text-slate-200 md:text-xl">{subtitle}</p>}

        {features && features.length > 0 && (
          <ul className="flex flex-wrap justify-center gap-x-8 gap-y-4">
            {features.map((feature) => (
              <li key={feature} className="flex items-center gap-2 text-sm font-medium md:text-base">
                {bulletStyle === 'circle' && (
                  <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
                )}
                {bulletStyle === 'check' && <Check className="h-5 w-5 text-accent" aria-hidden="true" />}
                {bulletStyle === 'both' && (
                  <span
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-(--bg-bullet-circle) text-accent"
                    aria-hidden="true"
                  >
                    <Check className="h-3 w-3" />
                  </span>
                )}
                <span>{feature}</span>
              </li>
            ))}
          </ul>
        )}
      </Container>
    </SectionBackground>
  )
}
