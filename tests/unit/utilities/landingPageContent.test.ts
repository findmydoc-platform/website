import { Target } from 'lucide-react'
import { describe, expect, it } from 'vitest'

import type { LandingPage, Page, PlatformContentMedia } from '@/payload-types'
import {
  normalizeAboutLandingContent,
  normalizeClinicPartnerLandingContent,
  normalizeHomeLandingContent,
} from '@/utilities/landing/landingPageContent'

import { cloneBaselineLandingPages } from '../helpers/landingPagesBaseline'

const buildMedia = (
  src: string,
  alt = 'CMS landing image',
  focalPoint?: { x: number; y: number },
): PlatformContentMedia =>
  ({
    alt,
    ...(focalPoint ? { focalX: focalPoint.x, focalY: focalPoint.y } : {}),
    sizes: {
      large: {
        url: src,
        width: 1400,
        height: 900,
      },
    },
  }) as PlatformContentMedia

const attachRequiredMedia = (landingPages: LandingPage): LandingPage => {
  landingPages.home.hero.image = buildMedia('/platform-media/home-hero-large.webp', 'Home hero image')
  landingPages.home.features.backgroundImage = buildMedia(
    '/platform-media/home-features-large.webp',
    'Home feature image',
  )
  landingPages.home.testimonials.forEach((testimonial) => {
    testimonial.image = buildMedia(`/platform-media/${testimonial.author}.webp`, testimonial.author)
  })
  landingPages.home.process.steps.forEach((step) => {
    step.image = buildMedia(`/platform-media/home-process-${step.step}.webp`, step.title ?? undefined)
  })
  landingPages.clinicPartners.hero.image = buildMedia(
    '/platform-media/clinic-partner-hero-large.webp',
    'Clinic partner hero image',
  )
  landingPages.clinicPartners.process.steps.forEach((step) => {
    step.image = buildMedia(`/platform-media/partner-process-${step.step}.webp`, step.title ?? undefined)
  })
  landingPages.clinicPartners.team.forEach((member) => {
    member.image = buildMedia(`/platform-media/${member.name}.webp`, member.name)
  })
  landingPages.clinicPartners.testimonials.forEach((testimonial) => {
    testimonial.image = buildMedia(`/platform-media/${testimonial.author}.webp`, testimonial.author)
  })
  landingPages.about.hero.image = buildMedia('/platform-media/about-hero-large.webp', 'About hero image', {
    x: 44,
    y: 42,
  })
  landingPages.about.team.forEach((member, index) => {
    member.image = buildMedia(`/platform-media/about-${member.name}.webp`, member.name, {
      x: 50 + index,
      y: 38 + index,
    })
  })

  return landingPages
}

describe('landingPageContent normalizers', () => {
  it('carries each populated landing image’s disclosure and overlay choice to its view', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    const onImage = { aiDisclosure: 'generated', aiDisclosureOnImage: true } as const
    const normalPlacement = { aiDisclosure: 'modified', aiDisclosureOnImage: false } as const
    const home = landingPages.home
    const partners = landingPages.clinicPartners
    const about = landingPages.about
    const [homeTestimonial] = home.testimonials
    const [partnerStep] = partners.process.steps
    const [partnerTestimonial] = partners.testimonials
    const [aboutTeamMember] = about.team
    if (!homeTestimonial || !partnerStep || !partnerTestimonial || !aboutTeamMember) {
      throw new Error('Expected baseline landing images')
    }

    Object.assign(home.hero.image, onImage)
    Object.assign(home.features.backgroundImage, normalPlacement)
    Object.assign(homeTestimonial.image, onImage)
    Object.assign(partners.hero.image, normalPlacement)
    Object.assign(partnerStep.image, onImage)
    Object.assign(partnerTestimonial.image, normalPlacement)
    Object.assign(about.hero.image, onImage)
    Object.assign(aboutTeamMember.image, normalPlacement)

    const homeContent = normalizeHomeLandingContent(landingPages)
    expect(homeContent.hero).toMatchObject(onImage)
    expect(homeContent.features.backgroundDisclosure).toEqual(normalPlacement)
    expect(homeContent.testimonials[0]).toMatchObject(onImage)

    const aboutContent = normalizeAboutLandingContent(landingPages)
    expect(aboutContent.hero).toMatchObject(onImage)
    expect(aboutContent.team[0]).toMatchObject(normalPlacement)
    expect(aboutContent.team[1]).toMatchObject({ aiDisclosure: undefined, aiDisclosureOnImage: undefined })

    const partnerContent = normalizeClinicPartnerLandingContent(landingPages)
    expect(partnerContent.hero).toMatchObject(normalPlacement)
    expect(partnerContent.process.stepImages[0]).toMatchObject(onImage)
    expect(partnerContent.team[0]).toMatchObject(normalPlacement)
    expect(partnerContent.testimonials[0]).toMatchObject(normalPlacement)
  })

  it('maps CMS media, icon keys, and FAQ row IDs for the home landing page', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.home.hero.imageAlt = 'Fixture for the home hero alternative text'
    const firstFeature = landingPages.home.features.items[0]
    if (!firstFeature) throw new Error('Expected baseline home feature fixture')
    firstFeature.icon = 'target'
    const firstFaq = landingPages.home.faq.items[0]
    if (!firstFaq) throw new Error('Expected baseline home FAQ fixture')
    firstFaq.id = 'payload-row-q1'
    firstFaq.question = 'Test FAQ question'
    firstFaq.answer = 'Test FAQ answer'

    const content = normalizeHomeLandingContent(landingPages)

    expect(content.hero.image).toMatchObject({
      src: '/platform-media/home-hero-large.webp',
      sizes: '100vw',
      alt: 'Fixture for the home hero alternative text',
      quality: 85,
    })
    expect(content.features.items[0]?.icon).toBe(Target)
    expect('defaultOpenItemId' in content.faq).toBe(false)
    expect(content.faq.items[0]).toEqual({
      id: 'payload-row-q1',
      question: 'Test FAQ question',
      answer: 'Test FAQ answer',
    })
  })

  it('requires CMS media instead of falling back to public assets', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    ;(landingPages.clinicPartners.hero as { image?: unknown }).image = undefined

    expect(() => normalizeClinicPartnerLandingContent(landingPages)).toThrow(
      'Landing media clinicPartners.hero.image is missing or not populated',
    )
  })

  it('fails fast when a required landing section is missing', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    ;(landingPages as { home?: unknown }).home = undefined

    expect(() => normalizeHomeLandingContent(landingPages)).toThrow('Landing pages global field home is missing')
  })

  it('fails fast when a required landing array is missing', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    ;(landingPages.home.features as { items?: unknown }).items = undefined

    expect(() => normalizeHomeLandingContent(landingPages)).toThrow(
      'Landing pages global field home.features.items is missing',
    )
  })

  it('maps about page hero, statements, team responsibilities, and transparency content', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    const firstMember = landingPages.about.team[0]
    if (!firstMember) throw new Error('Expected baseline about team fixture')
    firstMember.name = 'Test Team Member'
    firstMember.role = 'Test role'
    firstMember.whatWeDo = 'Test responsibility'
    landingPages.about.transparency.items = [{ text: 'Test transparency statement' }]

    const content = normalizeAboutLandingContent(landingPages)

    expect(content.hero.image).toMatchObject({
      src: '/platform-media/about-hero-large.webp',
      sizes: '100vw',
      quality: 85,
      objectPosition: '44% 42%',
    })
    expect(content.why.items).toHaveLength(3)
    expect(content.team[0]).toMatchObject({
      name: 'Test Team Member',
      role: 'Test role',
      whatWeDo: 'Test responsibility',
      image: {
        src: '/platform-media/about-Volkan Kablan.webp',
        objectPosition: '50% 38%',
      },
    })
    expect(content.transparency.items.map((item) => item.text)).toEqual(['Test transparency statement'])
  })

  it('uses about team as the central team source for the clinic partner page', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    const firstAboutMember = landingPages.about.team[0]
    if (!firstAboutMember) throw new Error('Expected baseline about team fixture')
    firstAboutMember.name = 'About Source Member'
    firstAboutMember.role = 'Platform Lead'
    firstAboutMember.image = buildMedia('/platform-media/about-source-member.webp', 'About source member', {
      x: 34,
      y: 61,
    })

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.team[0]).toMatchObject({
      name: 'About Source Member',
      role: 'Platform Lead',
      image: {
        src: '/platform-media/about-source-member.webp',
        quality: 85,
        sizes: '(min-width: 768px) 33vw, (min-width: 640px) 50vw, 85vw',
      },
      imageObjectPosition: '34% 61%',
      isPhoto: true,
      photoDisplay: 'original',
    })
    expect(content.team[0]?.socials).toBeUndefined()
  })

  it('falls back to the legacy clinic partner team when about team is empty', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.about.team = []

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.team[0]).toMatchObject({
      name: 'Volkan Kablan',
      image: {
        src: '/platform-media/Volkan Kablan.webp',
        quality: 85,
      },
    })
  })

  it('requires CMS media for the about page', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    ;(landingPages.about.hero as { image?: unknown }).image = undefined

    expect(() => normalizeAboutLandingContent(landingPages)).toThrow(
      'Landing media about.hero.image is missing or not populated',
    )
  })

  it('maps clinic partner content while using CMS media', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.clinicPartners.registrationIntro = {
      title: 'Test registration title',
      description: 'Test registration description',
    }
    landingPages.clinicPartners.teamCta.buttonText = 'Test team action'
    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.hero.image).toMatchObject({
      src: '/platform-media/clinic-partner-hero-large.webp',
      sizes: '(max-width: 1024px) 100vw, 50vw',
      quality: 85,
    })
    expect(content.testimonials[0]?.image).toMatchObject({
      src: '/platform-media/Alex Morgan.webp',
      quality: 85,
      sizes: '(min-width: 640px) 80px, 64px',
    })
    expect(content.team[0]?.image).toMatchObject({
      src: '/platform-media/about-Volkan Kablan.webp',
      quality: 85,
      sizes: '(min-width: 768px) 33vw, (min-width: 640px) 50vw, 85vw',
    })
    expect(content.team[0]?.socials).toBeUndefined()
    expect(content.registrationIntro).toEqual({
      title: 'Test registration title',
      description: 'Test registration description',
    })
    expect(content.teamCta).toEqual({
      buttonText: 'Test team action',
      buttonLink: '/about',
    })
  })

  it('fails fast when the clinic partner registration intro is missing', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    ;(landingPages.clinicPartners as { registrationIntro?: unknown }).registrationIntro = undefined

    expect(() => normalizeClinicPartnerLandingContent(landingPages)).toThrow(
      'Landing pages global field clinicPartners.registrationIntro is missing',
    )
  })

  it('fails fast when the clinic partner team CTA is missing', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    ;(landingPages.clinicPartners as { teamCta?: unknown }).teamCta = undefined

    expect(() => normalizeClinicPartnerLandingContent(landingPages)).toThrow(
      'Landing pages global field clinicPartners.teamCta is missing',
    )
  })

  it('normalizes clinic partner CTA labels before rendering', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.clinicPartners.cta.buttonText = '  Contact us  '
    landingPages.clinicPartners.teamCta.buttonText = '  About us  '

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.cta.buttonText).toBe('Contact us')
    expect(content.teamCta.buttonText).toBe('About us')
  })

  it('fails fast when the clinic partner team CTA label is blank', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.clinicPartners.teamCta.buttonText = '   '

    expect(() => normalizeClinicPartnerLandingContent(landingPages)).toThrow(
      'Landing CTA text clinicPartners.teamCta.buttonText is missing',
    )
  })

  it('uses original landing media before thumbnail-only generated sizes', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    const firstProcessStep = landingPages.clinicPartners.process.steps[0]
    if (!firstProcessStep) throw new Error('Expected baseline clinic partner process step')
    firstProcessStep.imageAlt = 'Test locale-specific onboarding alternative'
    firstProcessStep.image = {
      alt: 'Clinic onboarding image',
      url: '/api/platformContentMedia/file/partner-process-step-1-reach-out-v2.webp',
      width: 576,
      height: 968,
      sizes: {
        thumbnail: {
          url: '/api/platformContentMedia/file/partner-process-step-1-reach-out-v2-300x504.webp',
          width: 300,
          height: 504,
        },
      },
    } as PlatformContentMedia

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.process.stepImages[0]?.src).toBe(
      '/api/platformContentMedia/file/partner-process-step-1-reach-out-v2.webp',
    )
    expect(content.process.stepImages[0]?.sizes).toBe('(max-width: 1024px) 100vw, 50vw')
    expect(content.process.stepImages[0]?.alt).toBe('Test locale-specific onboarding alternative')
    expect(content.process.stepImages[0]?.quality).toBe(85)
  })

  it('drops unsafe CMS links before they reach public landing components', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.about.team = []
    const firstTeamMember = landingPages.clinicPartners.team[0]
    if (!firstTeamMember) throw new Error('Expected baseline clinic partner team fixture')
    firstTeamMember.socials = {
      github: 'https://github.com/findmydoc-platform',
      instagram: 'https://example.com/phishing',
      linkedin: 'javascript:alert(1)',
    }

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.cta.buttonLink).toBe('/contact')
    expect(content.team[0]?.socials?.github).toBe('https://github.com/findmydoc-platform')
    expect(content.team[0]?.socials?.instagram).toBeUndefined()
    expect(content.team[0]?.socials?.linkedin).toBeUndefined()

    landingPages.clinicPartners.cta.link = {
      type: 'custom',
      url: 'javascript:alert(1)',
    }

    expect(() => normalizeClinicPartnerLandingContent(landingPages)).toThrow(
      'Landing CTA link clinicPartners.cta.link is missing or unsafe',
    )
  })

  it('drops unsafe clinic partner team CTA links before they reach public landing components', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.clinicPartners.teamCta.link = {
      type: 'custom',
      url: 'javascript:alert(1)',
    }

    expect(() => normalizeClinicPartnerLandingContent(landingPages)).toThrow(
      'Landing CTA link clinicPartners.teamCta.link is missing or unsafe',
    )
  })

  it.each([123, null])('keeps clinic landing content available for unresolved CTA destination %s', (value) => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.clinicPartners.teamCta.link = {
      type: 'reference',
      reference: { relationTo: 'pages', value: value as number },
    }

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.teamCta.buttonLink).toBeUndefined()
    expect(content.metadata.title).toBe(landingPages.clinicPartners.seo?.title)
  })

  it('resolves CTA reference links through the shared CMS link shape', () => {
    const landingPages = attachRequiredMedia(cloneBaselineLandingPages())
    landingPages.clinicPartners.cta.link = {
      type: 'reference',
      reference: {
        relationTo: 'pages',
        value: {
          slug: 'contact',
        } as Page,
      },
    }

    const content = normalizeClinicPartnerLandingContent(landingPages)

    expect(content.cta.buttonLink).toBe('/contact')
  })
})
