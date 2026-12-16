import React from 'react'
import { type StaticImageData } from 'next/image'
import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'

import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { Container } from '@/components/molecules/Container'
import { SectionHeading } from '@/components/molecules/SectionHeading'
import { SectionBackground } from '@/components/molecules/SectionBackground'
import { Heading } from '@/components/atoms/Heading'
import { cn } from '@/utilities/ui'

type LandingFeature = {
  title: string
  subtitle?: string
  description: string
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
}

type LandingFeaturesProps = {
  features: LandingFeature[]
  variant?: 'default' | 'green'
  backgroundImage?: string | StaticImageData
  backgroundDisclosure?: AiImageDisclosureDisplay
  backgroundParallax?:
    | boolean
    | {
        rangePx?: number
        scale?: number
      }
  title: string
  description: string
}

export const LandingFeatures: React.FC<LandingFeaturesProps> = ({
  features,
  variant = 'default',
  backgroundImage,
  backgroundDisclosure,
  backgroundParallax,
  title,
  description,
}) => {
  const isGreen = variant === 'green'
  const parallaxEnabled = Boolean(backgroundImage && backgroundParallax)
  const parallaxConfig = typeof backgroundParallax === 'object' ? backgroundParallax : undefined

  const section = (
    <SectionBackground
      as="section"
      className={cn('py-14 sm:py-16 md:py-20', isGreen ? 'bg-accent' : 'bg-site-canvas')}
      media={
        backgroundImage
          ? {
              src: backgroundImage,
              alt: '',
              imgClassName: 'object-center opacity-10',
            }
          : undefined
      }
      parallax={
        parallaxEnabled
          ? {
              mode: 'scroll',
              rangePx: parallaxConfig?.rangePx ?? 64,
              scale: parallaxConfig?.scale ?? 1.06,
            }
          : undefined
      }
    >
      <Container>
        <SectionHeading
          className="mb-10 sm:mb-12 md:mb-16"
          title={title}
          description={description}
          size="section"
          align="center"
          tone={isGreen ? 'accent' : 'default'}
        />

        <div className="grid gap-8 sm:gap-10 md:grid-cols-3 md:gap-12">
          {features.map((feature, index) => {
            const Icon = feature.icon
            return (
              <div
                key={index}
                className="flex flex-col items-center gap-4 text-center md:flex-row md:items-start md:gap-6 md:text-left"
              >
                <div className="mb-1 flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-muted md:mb-0">
                  <Icon className="h-8 w-8 text-foreground" />
                </div>
                <div className="flex flex-col items-center gap-2 md:items-start">
                  <Heading
                    as="h3"
                    size="h2"
                    align="center"
                    className={cn(
                      'text-center text-2xl sm:text-3xl md:text-left lg:text-5xl',
                      isGreen ? 'text-accent-foreground' : 'text-foreground',
                    )}
                  >
                    {feature.title}
                  </Heading>
                  {feature.subtitle ? (
                    <Heading
                      as="h4"
                      align="center"
                      size="h6"
                      className={cn(
                        'text-center text-lg md:text-left',
                        isGreen ? 'text-accent-foreground' : 'text-foreground',
                      )}
                    >
                      {feature.subtitle}
                    </Heading>
                  ) : null}
                  <p
                    className={cn(
                      'text-center text-sm sm:text-base md:text-left md:text-lg',
                      isGreen ? 'text-accent-foreground/80' : 'text-muted-foreground',
                    )}
                  >
                    {feature.description}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </Container>
    </SectionBackground>
  )

  return backgroundImage && backgroundDisclosure ? (
    <AiImageDisclosureFrame display={backgroundDisclosure}>{section}</AiImageDisclosureFrame>
  ) : (
    section
  )
}
