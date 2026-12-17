import { getPublishedEditorialLanding } from './editorialLandingAvailability'
import type React from 'react'
import type { Metadata } from 'next'
import { CheckCircle, Eye, Target, TrendingUp } from 'lucide-react'

import type { FAQItem } from '@/components/organisms/FAQ'
import type { LandingTestimonial } from '@/components/organisms/Landing/LandingTestimonials.types'
import { resolveHrefFromCMSLink } from '@/blocks/_shared/utils'
import type { LandingPage, PlatformContentMedia } from '@/payload-types'
import { publicNavigationPaths } from '@/i18n/publicNavigationPath'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { getCachedGlobal } from '@/utilities/getGlobals'
import { resolveMediaImage, type MediaImageUsage, type ResolvedMediaImage } from '@/utilities/media/resolveMediaImage'
import { landingSocialHosts, normalizeSafeLandingHref } from './safeLandingHref'

type LandingFeatureIcon = LandingPage['home']['features']['items'][number]['icon']

type LandingFeature = {
  title: string
  subtitle?: string
  description: string
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>
}

type LandingProcessStep = {
  step: number
  title: string
  description: string
}

type LandingMediaDisclosure = Pick<PlatformContentMedia, 'aiDisclosure' | 'aiDisclosureOnImage'>

type LandingProcessStepImage = ResolvedMediaImage & LandingMediaDisclosure

type LandingTestimonialContent = Omit<LandingTestimonial, 'aiDisclosure'> & LandingMediaDisclosure

type SectionIntro = {
  title: string
  description: string
}

type LandingButtonCta = {
  buttonText?: string
  buttonLink?: string
}

type LandingHeroContent = SectionIntro &
  LandingMediaDisclosure & {
    image: ResolvedMediaImage
  }

type LandingFaqContent = SectionIntro & {
  items: FAQItem[]
}

type LandingProcessContent = {
  title: string
  subtitle: string
  steps: LandingProcessStep[]
  stepImages: LandingProcessStepImage[]
}

type LandingTeamMember = LandingMediaDisclosure & {
  name: string
  role: string
  image: ResolvedMediaImage
  imageObjectPosition?: string
  isPhoto?: boolean
  photoDisplay?: 'original' | 'grayscale'
  socials?: {
    github?: string
    instagram?: string
    linkedin?: string
    meta?: string
    x?: string
  }
}

type AboutGlobal = NonNullable<LandingPage['about']>

type AboutStatementItem = {
  text: string
}

type AboutTextSection = {
  title: string
  items: AboutStatementItem[]
}

type AboutTeamMember = LandingMediaDisclosure & {
  name: string
  role: string
  whatWeDo: string
  image: ResolvedMediaImage
  profileLinks?: Array<{
    href: string
    label: string
    newTab?: boolean
  }>
  socials?: {
    github?: string
    instagram?: string
    linkedin?: string
    meta?: string
    x?: string
  }
}

export type HomeLandingContent = {
  metadata: Metadata
  hero: LandingHeroContent
  testimonials: LandingTestimonialContent[]
  testimonialsIntro: SectionIntro
  categoriesIntro: SectionIntro
  features: SectionIntro & {
    backgroundImage: string
    backgroundDisclosure: LandingMediaDisclosure
    items: LandingFeature[]
  }
  process: LandingProcessContent
  faq: LandingFaqContent
  blogTeaser: SectionIntro
  contact: SectionIntro
}

export type AboutLandingContent = {
  metadata: Metadata
  hero: LandingHeroContent
  why: AboutTextSection
  team: AboutTeamMember[]
  transparency: AboutTextSection
}

export type ClinicPartnerLandingContent = {
  metadata: Metadata
  hero: LandingHeroContent
  features: SectionIntro & {
    items: LandingFeature[]
  }
  process: LandingProcessContent
  categoriesIntro: SectionIntro
  cta: {
    title: string
    buttonText?: string
    buttonLink?: string
  }
  team: LandingTeamMember[]
  teamIntro: SectionIntro
  teamCta: LandingButtonCta
  testimonials: LandingTestimonialContent[]
  testimonialsIntro: SectionIntro
  faq: LandingFaqContent
  blogTeaser: SectionIntro
  registrationIntro: SectionIntro
  contact: SectionIntro
}

const landingFeatureIcons: Record<LandingFeatureIcon, React.ComponentType<React.SVGProps<SVGSVGElement>>> = {
  checkCircle: CheckCircle,
  eye: Eye,
  target: Target,
  trendingUp: TrendingUp,
}

const asLoadedMedia = (media: unknown): PlatformContentMedia | null =>
  media && typeof media === 'object' ? (media as PlatformContentMedia) : null

const readImageDisclosure = (media: unknown): LandingMediaDisclosure => {
  const image = asLoadedMedia(media)

  return {
    aiDisclosure: image?.aiDisclosure,
    aiDisclosureOnImage: image?.aiDisclosureOnImage,
  }
}

const optionalText = (value: string | null | undefined): string | undefined => {
  if (typeof value !== 'string') return undefined
  return value.trim().length > 0 ? value : undefined
}

const requireLandingPagesGlobal = (landingPages: LandingPage | null | undefined): LandingPage => {
  if (!landingPages) {
    throw new Error('Landing pages global is missing. Run the baseline seed before rendering landing routes.')
  }

  return landingPages
}

const requireLandingSection = <T>(value: T | null | undefined, fieldPath: string): T => {
  if (!value) {
    throw new Error(`Landing pages global field ${fieldPath} is missing`)
  }

  return value
}

const requireLandingArray = <T>(value: T[] | null | undefined, fieldPath: string): T[] => {
  if (!Array.isArray(value)) {
    throw new Error(`Landing pages global field ${fieldPath} is missing`)
  }

  return value
}

const resolveRequiredLandingImage = (
  media: unknown,
  fieldPath: string,
  fallbackAlt: string,
  usage: MediaImageUsage = 'landingVisual',
): ResolvedMediaImage => {
  const image = resolveMediaImage(asLoadedMedia(media), {
    fallbackAlt,
    usage,
  })

  if (!image?.src) {
    throw new Error(`Landing media ${fieldPath} is missing or not populated`)
  }

  return image
}

const normalizeFeatures = (
  items: LandingPage['home']['features']['items'] | null | undefined,
  fieldPath: string,
): LandingFeature[] =>
  requireLandingArray(items, fieldPath).map((item) => ({
    title: item.title ?? '',
    subtitle: optionalText(item.subtitle),
    description: item.description ?? '',
    icon: landingFeatureIcons[item.icon] ?? landingFeatureIcons.checkCircle,
  }))

const normalizeTestimonials = (
  testimonials: LandingPage['home']['testimonials'] | null | undefined,
  fieldPath: string,
  decorativeImages = false,
): LandingTestimonialContent[] => {
  return requireLandingArray(testimonials, fieldPath).map((testimonial, index) => {
    const image = resolveRequiredLandingImage(
      testimonial.image,
      `${fieldPath}.${index}.image`,
      testimonial.author,
      'testimonialAvatar',
    )

    return {
      quote: testimonial.quote ?? '',
      author: testimonial.author,
      role: testimonial.role ?? '',
      ...readImageDisclosure(testimonial.image),
      image: decorativeImages
        ? withLandingImageAlt(
            image,
            'imageAlt' in testimonial && typeof testimonial.imageAlt === 'string' ? testimonial.imageAlt : undefined,
          )
        : image,
    }
  })
}

const normalizeFaq = (faq: LandingPage['home']['faq'], fieldPath: string): LandingFaqContent => ({
  title: faq.title ?? '',
  description: faq.description ?? '',
  items: requireLandingArray(faq.items, `${fieldPath}.items`).map((item, index) => ({
    id: optionalText(item.id) ?? `faq-${index + 1}`,
    question: item.question ?? '',
    answer: item.answer ?? '',
  })),
})

type Process = LandingPage['home']['process'] | LandingPage['clinicPartners']['process']

const normalizeProcess = (process: Process, fieldPath: string, localizedImages = false): LandingProcessContent => ({
  title: process.title ?? '',
  subtitle: process.subtitle ?? '',
  steps: requireLandingArray(process.steps, `${fieldPath}.steps`).map((step) => ({
    step: step.step,
    title: step.title ?? '',
    description: step.description ?? '',
  })),
  stepImages: requireLandingArray(process.steps, `${fieldPath}.steps`).map((step, index) => {
    const image = resolveRequiredLandingImage(step.image, `${fieldPath}.steps.${index}.image`, step.title ?? '')
    const localizedImage = localizedImages
      ? withLandingImageAlt(image, 'imageAlt' in step && typeof step.imageAlt === 'string' ? step.imageAlt : undefined)
      : image

    return { ...localizedImage, ...readImageDisclosure(step.image) }
  }),
})

const withLandingImageAlt = (image: ResolvedMediaImage, alt: string | null | undefined) => ({
  ...image,
  alt: alt?.trim() ?? '',
})

const normalizeTeam = (
  team: LandingPage['clinicPartners']['team'] | null | undefined,
  fieldPath: string,
): LandingTeamMember[] =>
  requireLandingArray(team, fieldPath).map((member, index) => {
    const image = resolveRequiredLandingImage(member.image, `${fieldPath}.${index}.image`, member.name, 'teamPortrait')

    return {
      name: member.name,
      role: member.role ?? '',
      image: withLandingImageAlt(image, member.imageAlt),
      ...readImageDisclosure(member.image),
      ...(image.objectPosition ? { imageObjectPosition: image.objectPosition } : {}),
      isPhoto: member.isPhoto ?? true,
      photoDisplay: member.photoDisplay ?? 'grayscale',
      socials: {
        github: normalizeSafeLandingHref(member.socials?.github, { allowedHosts: landingSocialHosts.github }),
        instagram: normalizeSafeLandingHref(member.socials?.instagram, { allowedHosts: landingSocialHosts.instagram }),
        linkedin: normalizeSafeLandingHref(member.socials?.linkedin, { allowedHosts: landingSocialHosts.linkedin }),
        meta: normalizeSafeLandingHref(member.socials?.meta, { allowedHosts: landingSocialHosts.meta }),
        x: normalizeSafeLandingHref(member.socials?.x, { allowedHosts: landingSocialHosts.x }),
      },
    }
  })

type LandingTeamSourceMember = NonNullable<LandingPage['clinicPartners']['team']>[number]

const normalizeAboutSocialHref = (
  value: string | null | undefined,
  allowedHosts: readonly string[],
): string | undefined => normalizeSafeLandingHref(value, { allowedHosts })

const normalizeAboutTeamSocials = (
  socials: LandingTeamSourceMember['socials'] | null | undefined,
): AboutTeamMember['socials'] | undefined => {
  const normalized = {
    github: normalizeAboutSocialHref(socials?.github, landingSocialHosts.github),
    instagram: normalizeAboutSocialHref(socials?.instagram, landingSocialHosts.instagram),
    linkedin: normalizeAboutSocialHref(socials?.linkedin, landingSocialHosts.linkedin),
    meta: normalizeAboutSocialHref(socials?.meta, landingSocialHosts.meta),
    x: normalizeAboutSocialHref(socials?.x, landingSocialHosts.x),
  }

  return Object.values(normalized).some(Boolean) ? normalized : undefined
}

const normalizeAboutTeam = (
  team: AboutGlobal['team'] | null | undefined,
  socialSource: LandingPage['clinicPartners']['team'] | null | undefined,
): AboutTeamMember[] => {
  const socialSourceByName = new Map(
    requireLandingArray(socialSource ?? [], 'clinicPartners.team')
      .map((member) => [member.name.trim().toLowerCase(), normalizeAboutTeamSocials(member.socials)] as const)
      .filter((entry): entry is readonly [string, NonNullable<AboutTeamMember['socials']>] => Boolean(entry[1])),
  )

  return requireLandingArray(team, 'about.team').map((member, index) => ({
    name: member.name,
    role: member.role ?? '',
    whatWeDo: member.whatWeDo ?? '',
    image: withLandingImageAlt(
      resolveRequiredLandingImage(member.image, `about.team.${index}.image`, member.name, 'teamPortrait'),
      member.imageAlt ?? member.name,
    ),
    ...readImageDisclosure(member.image),
    socials: socialSourceByName.get(member.name.trim().toLowerCase()),
  }))
}

const normalizeAboutTeamForLanding = (team: AboutGlobal['team'], fieldPath = 'about.team'): LandingTeamMember[] =>
  requireLandingArray(team, fieldPath).map((member, index) => {
    const image = resolveRequiredLandingImage(member.image, `${fieldPath}.${index}.image`, member.name, 'teamPortrait')

    return {
      name: member.name,
      role: member.role ?? '',
      image: withLandingImageAlt(image, member.imageAlt),
      ...readImageDisclosure(member.image),
      ...(image.objectPosition ? { imageObjectPosition: image.objectPosition } : {}),
      isPhoto: true,
      photoDisplay: 'original',
    }
  })

const normalizeAboutTextSection = (
  section: AboutGlobal['why'] | AboutGlobal['transparency'] | null | undefined,
  fieldPath: string,
): AboutTextSection => {
  const requiredSection = requireLandingSection(section, fieldPath)

  return {
    title: requiredSection.title ?? '',
    items: requireLandingArray(requiredSection.items, `${fieldPath}.items`).flatMap((item) =>
      item.text?.trim() ? [{ text: item.text }] : [],
    ),
  }
}

const normalizeLandingCtaButtonLink = (
  linkValue: LandingPage['clinicPartners']['cta']['link'],
  fieldPath: string,
  locale: ContentLocale,
): string | undefined => {
  const isReference = linkValue.type === 'reference'
  const href = resolveHrefFromCMSLink(linkValue, isReference ? { locale, fallbackLocale: false } : undefined)
  const safeHref = normalizeSafeLandingHref(href, { allowInternalPath: true })

  // Unpublished and trashed targets can appear as unresolved references in public reads.
  if (!safeHref && ((isReference && linkValue.reference) || (linkValue.type === 'custom' && linkValue.url == null)))
    return undefined

  if (!safeHref) {
    throw new Error(`Landing CTA link ${fieldPath} is missing or unsafe`)
  }

  if (isReference) return safeHref

  const suffixStart = safeHref.search(/[?#]/)
  const path = suffixStart < 0 ? safeHref : safeHref.slice(0, suffixStart)
  const suffix = suffixStart < 0 ? '' : safeHref.slice(suffixStart)
  const fixed = Object.entries(publicNavigationPaths).find(([de, paths]) => path === de || path === paths.en)
  if (!fixed) return safeHref

  const [de, { en }] = fixed
  return (locale === 'en' ? (en ?? de) : de) + suffix
}

const normalizeLandingCtaButtonText = (value: string | null | undefined, fieldPath: string): string | undefined => {
  if (value == null) return undefined

  const text = optionalText(value)?.trim()

  if (!text) {
    throw new Error(`Landing CTA text ${fieldPath} is missing`)
  }

  return text
}

export const normalizeHomeLandingContent = (landingPages: LandingPage) => {
  const home = requireLandingSection(landingPages.home, 'home')
  const seo = requireLandingSection(home.seo, 'home.seo')
  const hero = requireLandingSection(home.hero, 'home.hero')
  const image = resolveRequiredLandingImage(hero.image, 'home.hero.image', '', 'hero')
  const features = requireLandingSection(home.features, 'home.features')
  const process = requireLandingSection(home.process, 'home.process')
  const faq = requireLandingSection(home.faq, 'home.faq')
  const testimonialsIntro = requireLandingSection(home.testimonialsIntro, 'home.testimonialsIntro')
  const categoriesIntro = requireLandingSection(home.categoriesIntro, 'home.categoriesIntro')
  const blogTeaser = requireLandingSection(home.blogTeaser, 'home.blogTeaser')
  const contact = requireLandingSection(home.contact, 'home.contact')

  return {
    metadata: {
      title: seo.title,
      description: seo.description,
    },
    hero: {
      title: hero.title ?? '',
      description: hero.description ?? '',
      image: { ...image, alt: hero.imageAlt?.trim() ?? '' },
      ...readImageDisclosure(hero.image),
    },
    testimonials: normalizeTestimonials(home.testimonials, 'home.testimonials', true).filter(({ quote, role }) =>
      Boolean(quote && role),
    ),
    testimonialsIntro: { title: testimonialsIntro.title ?? '', description: testimonialsIntro.description ?? '' },
    categoriesIntro: { title: categoriesIntro.title ?? '', description: categoriesIntro.description ?? '' },
    features: {
      title: features.title ?? '',
      description: features.description ?? '',
      backgroundImage: resolveRequiredLandingImage(
        features.backgroundImage,
        'home.features.backgroundImage',
        features.title ?? '',
      ).src,
      backgroundDisclosure: readImageDisclosure(features.backgroundImage),
      items: normalizeFeatures(features.items, 'home.features.items'),
    },
    process: normalizeProcess(process, 'home.process'),
    faq: normalizeFaq(faq, 'home.faq'),
    blogTeaser: { title: blogTeaser.title ?? '', description: blogTeaser.description ?? '' },
    contact: { title: contact.title ?? '', description: contact.description ?? '' },
  } satisfies HomeLandingContent
}

export const normalizeAboutLandingContent = (landingPages: Partial<Pick<LandingPage, 'about' | 'clinicPartners'>>) => {
  const about = requireLandingSection(landingPages.about, 'about')
  const seo = requireLandingSection(about.seo, 'about.seo')
  const hero = requireLandingSection(about.hero, 'about.hero')

  return {
    metadata: {
      title: optionalText(seo.title) ?? hero.title,
      description: optionalText(seo.description) ?? hero.description,
    },
    hero: {
      title: hero.title ?? '',
      description: hero.description ?? '',
      image: withLandingImageAlt(
        resolveRequiredLandingImage(hero.image, 'about.hero.image', '', 'hero'),
        hero.imageAlt,
      ),
      ...readImageDisclosure(hero.image),
    },
    why: normalizeAboutTextSection(about.why, 'about.why'),
    team: normalizeAboutTeam(about.team, landingPages.clinicPartners?.team),
    transparency: normalizeAboutTextSection(about.transparency, 'about.transparency'),
  } satisfies AboutLandingContent
}

const normalizeSectionIntro = (intro: { title?: string | null; description?: string | null }): SectionIntro => ({
  title: intro.title ?? '',
  description: intro.description ?? '',
})

export const normalizeClinicPartnerLandingContent = (
  landingPages: Partial<Pick<LandingPage, 'about' | 'clinicPartners'>>,
  locale: ContentLocale = 'de',
) => {
  const clinicPartners = requireLandingSection(landingPages.clinicPartners, 'clinicPartners')
  const seo = requireLandingSection(clinicPartners.seo, 'clinicPartners.seo')
  const hero = requireLandingSection(clinicPartners.hero, 'clinicPartners.hero')
  const features = requireLandingSection(clinicPartners.features, 'clinicPartners.features')
  const process = requireLandingSection(clinicPartners.process, 'clinicPartners.process')
  const cta = requireLandingSection(clinicPartners.cta, 'clinicPartners.cta')
  const faq = requireLandingSection(clinicPartners.faq, 'clinicPartners.faq')
  const categoriesIntro = requireLandingSection(clinicPartners.categoriesIntro, 'clinicPartners.categoriesIntro')
  const blogTeaser = requireLandingSection(clinicPartners.blogTeaser, 'clinicPartners.blogTeaser')
  const registrationIntro = requireLandingSection(clinicPartners.registrationIntro, 'clinicPartners.registrationIntro')
  const contact = requireLandingSection(clinicPartners.contact, 'clinicPartners.contact')
  const teamIntro = requireLandingSection(clinicPartners.teamIntro, 'clinicPartners.teamIntro')
  const teamCta = requireLandingSection(clinicPartners.teamCta, 'clinicPartners.teamCta')
  const testimonialsIntro = requireLandingSection(clinicPartners.testimonialsIntro, 'clinicPartners.testimonialsIntro')
  const aboutTeam = landingPages.about?.team && landingPages.about.team.length > 0 ? landingPages.about.team : undefined

  return {
    metadata: {
      title: optionalText(seo.title) ?? hero.title,
      description: optionalText(seo.description) ?? hero.description,
    },
    hero: {
      ...normalizeSectionIntro(hero),
      image: withLandingImageAlt(
        resolveRequiredLandingImage(hero.image, 'clinicPartners.hero.image', ''),
        hero.imageAlt,
      ),
      ...readImageDisclosure(hero.image),
    },
    features: {
      ...normalizeSectionIntro(features),
      items: normalizeFeatures(features.items, 'clinicPartners.features.items'),
    },
    process: normalizeProcess(process, 'clinicPartners.process', true),
    categoriesIntro: normalizeSectionIntro(categoriesIntro),
    cta: {
      title: cta.title ?? '',
      buttonText: normalizeLandingCtaButtonText(cta.buttonText, 'clinicPartners.cta.buttonText'),
      buttonLink: normalizeLandingCtaButtonLink(cta.link, 'clinicPartners.cta.link', locale),
    },
    team: aboutTeam
      ? normalizeAboutTeamForLanding(aboutTeam)
      : normalizeTeam(clinicPartners.team, 'clinicPartners.team'),
    teamIntro: normalizeSectionIntro(teamIntro),
    teamCta: {
      buttonText: normalizeLandingCtaButtonText(teamCta.buttonText, 'clinicPartners.teamCta.buttonText'),
      buttonLink: normalizeLandingCtaButtonLink(teamCta.link, 'clinicPartners.teamCta.link', locale),
    },
    testimonials: normalizeTestimonials(clinicPartners.testimonials, 'clinicPartners.testimonials', true),
    testimonialsIntro: normalizeSectionIntro(testimonialsIntro),
    faq: normalizeFaq(faq, 'clinicPartners.faq'),
    blogTeaser: normalizeSectionIntro(blogTeaser),
    registrationIntro: normalizeSectionIntro(registrationIntro),
    contact: normalizeSectionIntro(contact),
  } satisfies ClinicPartnerLandingContent
}

export const getHomeLandingContent = async (locale: ContentLocale = 'de'): Promise<HomeLandingContent> => {
  const landingPages = (await getCachedGlobal('landingPages', 2, locale)()) as LandingPage | null | undefined

  return normalizeHomeLandingContent(requireLandingPagesGlobal(landingPages))
}

async function readEditorialLandingContent(locale: ContentLocale) {
  const [about, clinicPartners] = await Promise.all([
    getPublishedEditorialLanding('about', locale, 2),
    getPublishedEditorialLanding('clinicPartners', locale, 2),
  ])

  return { about: about ?? undefined, clinicPartners: clinicPartners ?? undefined }
}

export const getAboutLandingContent = async (locale: ContentLocale): Promise<AboutLandingContent> =>
  normalizeAboutLandingContent(await readEditorialLandingContent(locale))

export const getClinicPartnerLandingContent = async (locale: ContentLocale): Promise<ClinicPartnerLandingContent> =>
  normalizeClinicPartnerLandingContent(await readEditorialLandingContent(locale), locale)
