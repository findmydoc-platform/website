import React from 'react'
import Image from 'next/image'
import { AiImageDisclosureFrame } from '@findmydoc-platform/payload-ai-image-disclosure/react'
import { FaGithub, FaLinkedin } from 'react-icons/fa'
import { SiInstagram, SiMeta, SiX } from 'react-icons/si'

import { Button } from '@/components/atoms/button'
import { Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext } from '@/components/atoms/carousel'
import { Heading } from '@/components/atoms/Heading'
import { Container } from '@/components/molecules/Container'
import type { AiImageDisclosureDisplay } from '@/components/molecules/AiImageDisclosureBadge'
import { UiLink } from '@/components/molecules/Link'
import type { SocialPlatform } from '@/components/molecules/SocialLink'
import { SectionHeading } from '@/components/molecules/SectionHeading'
import { cn } from '@/utilities/ui'

type LandingTeamMember = {
  aiDisclosure?: AiImageDisclosureDisplay
  name: string
  role: string
  image:
    | string
    | {
        src: string
        alt?: string
        width?: number
        height?: number
        sizes?: string
        quality?: number
        objectPosition?: string
      }
  imageObjectPosition?: string
  isPhoto?: boolean
  photoDisplay?: 'original' | 'grayscale'
  socials?: Partial<Record<SocialPlatform, string>>
}

type LandingTeamProps = {
  controls: { carousel: string; slide: string; previous: string; next: string }
  team: LandingTeamMember[]
  title: string
  description: string
  ctaHref?: string
  ctaHrefLang?: string
  ctaLabel?: string
}

const teamCtaClassName =
  'h-auto min-h-12 max-w-full whitespace-normal break-words rounded-lg border-secondary/30 px-6 py-3 text-center leading-snug text-secondary hover:bg-secondary hover:text-white sm:px-8'

const getTeamMemberImageProps = (member: LandingTeamMember) => {
  if (typeof member.image === 'string') {
    return {
      src: member.image,
      alt: member.name,
      sizes: '(min-width: 768px) 33vw, (min-width: 640px) 50vw, 85vw',
      objectPosition: member.imageObjectPosition,
    }
  }

  return {
    src: member.image.src,
    alt: member.image.alt ?? member.name,
    sizes: member.image.sizes ?? '(min-width: 768px) 33vw, (min-width: 640px) 50vw, 85vw',
    quality: member.image.quality,
    objectPosition: member.image.objectPosition ?? member.imageObjectPosition,
  }
}

export const LandingTeam: React.FC<LandingTeamProps> = ({
  controls,
  team,
  title,
  description,
  ctaHref,
  ctaHrefLang,
  ctaLabel = 'Learn More',
}) => {
  return (
    <section className="bg-site-canvas py-20">
      <Container>
        <SectionHeading className="mb-16" title={title} description={description} size="section" align="center" />

        <Carousel
          opts={{ align: 'start', loop: true }}
          aria-label={title}
          aria-roledescription={controls.carousel}
          className="mx-auto w-full"
        >
          <CarouselContent className="-ml-6">
            {team.map((member, index) => {
              const image = getTeamMemberImageProps(member)

              return (
                <CarouselItem
                  key={index}
                  aria-roledescription={controls.slide}
                  aria-label={member.name}
                  className="basis-[85%] pl-6 sm:basis-1/2 md:basis-1/3"
                >
                  <AiImageDisclosureFrame display={member.aiDisclosure}>
                    <div className="relative aspect-[3/4] min-h-112 w-full overflow-hidden rounded-3xl md:min-h-136">
                      <Image
                        src={image.src}
                        alt={image.alt}
                        fill
                        sizes={image.sizes}
                        quality={image.quality}
                        className={cn(
                          'object-cover',
                          member.isPhoto === true &&
                            (member.photoDisplay ?? 'grayscale') === 'grayscale' &&
                            'grayscale',
                        )}
                        style={image.objectPosition ? { objectPosition: image.objectPosition } : undefined}
                      />

                      <div className="absolute inset-x-6 bottom-6 rounded-3xl bg-white/95 p-6 shadow-lg backdrop-blur">
                        <Heading as="h3" size="h5" align="center" className="mb-2 text-2xl text-foreground">
                          {member.name}
                        </Heading>
                        <p className="mb-4 text-center text-supporting-foreground">{member.role}</p>

                        {(() => {
                          const socialItems = [
                            { href: member.socials?.meta, Icon: SiMeta, label: 'Meta' },
                            { href: member.socials?.x, Icon: SiX, label: 'X' },
                            { href: member.socials?.instagram, Icon: SiInstagram, label: 'Instagram' },
                            { href: member.socials?.linkedin, Icon: FaLinkedin, label: 'LinkedIn' },
                            { href: member.socials?.github, Icon: FaGithub, label: 'GitHub' },
                          ].filter((item) => Boolean(item.href))

                          if (socialItems.length === 0) return null

                          return (
                            <div className="flex justify-center gap-4">
                              {socialItems.map(({ href, Icon, label }) => (
                                <a
                                  key={label}
                                  href={href}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  aria-label={label}
                                  className="text-foreground transition-colors hover:text-primary"
                                >
                                  <Icon className="h-5 w-5" />
                                </a>
                              ))}
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  </AiImageDisclosureFrame>
                </CarouselItem>
              )
            })}
          </CarouselContent>
          <div className="mt-8 flex justify-center gap-4">
            <CarouselPrevious aria-label={controls.previous} className="static translate-y-0" />
            <CarouselNext aria-label={controls.next} className="static translate-y-0" />
          </div>
        </Carousel>

        <div className="mt-12 text-center">
          {ctaHref ? (
            <UiLink
              href={ctaHref}
              hrefLang={ctaHrefLang}
              label={ctaLabel}
              appearance="outline"
              size="lg"
              className={teamCtaClassName}
            />
          ) : (
            <Button type="button" variant="outline" size="lg" className={teamCtaClassName} disabled>
              {ctaLabel}
            </Button>
          )}
        </div>
      </Container>
    </section>
  )
}
