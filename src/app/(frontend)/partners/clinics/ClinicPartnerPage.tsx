import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { resolveEditorialLandingRoute } from '../../_data/editorialLandingRoute'
import { BLOG_ARCHIVE_PATHS } from '@/i18n/blogArchivePath'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'
import { ABOUT_PATHS, CLINIC_PARTNER_PATHS, localizeEditorialHref } from '@/i18n/editorialLandingPaths'
import { informationalCopyHref } from '@/i18n/informationalCopyPaths'
import { getEditorialLandingLanguages } from '@/utilities/landing/editorialLandingAvailability'
import type { ContentLocale } from '@/utilities/contentLocalization'

import { Heading } from '@/components/atoms/Heading'
import {
  LandingCategories,
  LandingFeatures,
  LandingProcess,
  LandingTeam,
  LandingTestimonials,
} from '@/components/organisms/Landing'
import { BlogCardCollection } from '@/components/organisms/Blog/BlogCardCollection'
import { LandingHero } from '@/components/organisms/Heroes/LandingHero'
import { CallToAction } from '@/components/organisms/CallToAction'
import { FAQSection } from '@/components/organisms/FAQ'
import { ScrollReveal } from '@/components/molecules/ScrollReveal'
import { ClinicRegistrationLandingSection } from '../../_components/ClinicRegistrationLandingSection'
import { getCachedLandingPostTeasers } from '@/utilities/content/serverData'
import { getAiImageDisclosureDisplay } from '@/features/aiImageDisclosure/display'
import { loadAiImageDisclosureSettings } from '@/features/aiImageDisclosure/loadAiImageDisclosureSettings'
import { localizeArchiveCards } from '../../posts/localizeArchiveCards'
import { clinicApplicationCopy } from '@/features/uiCopy/clinicApplication.server'
import { getClinicRegistrationTreatmentCategories } from '@/utilities/clinicRegistration/treatmentCategories'
import { getClinicPartnerLandingContent } from '@/utilities/landing/landingPageContent'
import { getLandingMedicalSpecialtyCategories } from '@/utilities/landing/medicalSpecialtyCategories'
import { getPayload } from 'payload'
import configPromise from '@payload-config'

export async function renderClinicPartnerPage(locale: ContentLocale, previewRoot?: string) {
  const route = await resolveEditorialLandingRoute('clinicPartners', CLINIC_PARTNER_PATHS, locale, previewRoot)
  if (!route.available) return route.renderUnavailable()

  const payload = await getPayload({ config: configPromise })
  const [
    landingContent,
    posts,
    landingSpecialtyCategories,
    clinicRegistrationTreatmentCategories,
    applicationCopy,
    publishedAbout,
    t,
    blog,
    aiImageDisclosureSettings,
  ] = await Promise.all([
    getClinicPartnerLandingContent(locale),
    getCachedLandingPostTeasers(locale),
    getLandingMedicalSpecialtyCategories(payload, locale),
    getClinicRegistrationTreatmentCategories(payload, locale),
    clinicApplicationCopy(locale),
    getEditorialLandingLanguages('about'),
    getTranslations({ locale, namespace: 'website.home' }),
    getTranslations({ locale, namespace: 'blog' }),
    loadAiImageDisclosureSettings(locale, { live: Boolean(previewRoot) }),
  ])

  const testimonials = landingContent.testimonials
    .filter(({ quote, role }) => Boolean(quote && role))
    .map(({ aiDisclosure, aiDisclosureOnImage, ...testimonial }) => ({
      ...testimonial,
      aiDisclosure: getAiImageDisclosureDisplay(aiDisclosure, locale, aiImageDisclosureSettings, aiDisclosureOnImage),
    }))
  const testimonialPosition = (index: number) => ({ index: index + 1, total: testimonials.length })
  const normalizedPosts = await localizeArchiveCards(posts, locale, blog, { previewRoot, aiImageDisclosureSettings })
  const partnerContactHref = '#contact'
  const teamHref = landingContent.teamCta.buttonLink
  const teamLink = teamHref ? localizeEditorialHref(teamHref, ABOUT_PATHS, locale, publishedAbout) : undefined
  const teamDestination = teamLink === null ? undefined : (teamLink?.href ?? teamHref)

  return (
    <article className="flex min-h-screen flex-col">
      {route.switcher}
      <LandingHero
        title={landingContent.hero.title}
        description={landingContent.hero.description}
        image={landingContent.hero.image}
        aiDisclosure={getAiImageDisclosureDisplay(
          landingContent.hero.aiDisclosure,
          locale,
          aiImageDisclosureSettings,
          landingContent.hero.aiDisclosureOnImage,
        )}
      />
      <ScrollReveal>
        <LandingFeatures
          features={landingContent.features.items.filter(({ title, description }) => Boolean(title && description))}
          title={landingContent.features.title}
          description={landingContent.features.description}
        />
      </ScrollReveal>
      <LandingProcess
        title={landingContent.process.title}
        subtitle={landingContent.process.subtitle}
        steps={landingContent.process.steps}
        stepImages={landingContent.process.stepImages.map(({ aiDisclosure, aiDisclosureOnImage, ...image }) => ({
          ...image,
          aiDisclosure: getAiImageDisclosureDisplay(
            aiDisclosure,
            locale,
            aiImageDisclosureSettings,
            aiDisclosureOnImage,
          ),
        }))}
        stepPercentages={[0, 33.33, 66.67, 100]}
        stepActivationOffsetPx={[0, 28, 48, 0]}
      />
      <ScrollReveal>
        <LandingCategories
          title={landingContent.categoriesIntro.title}
          description={landingContent.categoriesIntro.description}
          categories={landingSpecialtyCategories.categories}
          items={landingSpecialtyCategories.items.map((item) => ({
            ...item,
            linkLabel: t('categories.explore', { specialty: item.title }),
          }))}
          featuredIds={landingSpecialtyCategories.featuredIds}
          moreCategoriesLink={{ href: (previewRoot ?? '') + LISTING_COMPARISON_PATHS[locale] }}
          copy={{
            all: t('categories.all'),
            filters: t('categories.label'),
            viewAll: t('categories.viewAll'),
            moreByCategory: Object.fromEntries(
              landingSpecialtyCategories.categories.map(({ label, value }) => [
                value,
                t('categories.more', { category: label }),
              ]),
            ),
          }}
        />
      </ScrollReveal>
      {landingContent.cta.buttonText && (
        <ScrollReveal>
          <section className="py-20">
            <CallToAction
              variant="spotlight"
              richText={
                <Heading as="h2" align="left" className="text-4xl font-bold text-foreground md:text-5xl">
                  {landingContent.cta.title}
                </Heading>
              }
              links={[
                {
                  href: partnerContactHref,
                  label: landingContent.cta.buttonText,
                  appearance: 'default',
                  size: 'lg',
                  className: 'bg-secondary text-white hover:bg-secondary/90',
                },
              ]}
            />
          </section>
        </ScrollReveal>
      )}
      <ScrollReveal>
        <LandingTeam
          controls={{
            carousel: t('testimonials.carousel'),
            slide: t('testimonials.slide'),
            previous: blog('archive.pagination.previous'),
            next: blog('archive.pagination.next'),
          }}
          team={landingContent.team.map(({ aiDisclosure, aiDisclosureOnImage, ...member }) => ({
            ...member,
            aiDisclosure: getAiImageDisclosureDisplay(
              aiDisclosure,
              locale,
              aiImageDisclosureSettings,
              aiDisclosureOnImage,
            ),
          }))}
          title={landingContent.teamIntro.title}
          description={landingContent.teamIntro.description}
          ctaHref={teamDestination && informationalCopyHref(teamDestination, previewRoot)}
          ctaHrefLang={teamLink?.hrefLang}
          ctaLabel={landingContent.teamCta.buttonText}
        />
      </ScrollReveal>
      <ScrollReveal>
        <LandingTestimonials
          testimonials={testimonials}
          copy={{
            carousel: t('testimonials.carousel'),
            slide: t('testimonials.slide'),
            positions: testimonials.map((_, index) => t('testimonials.position', testimonialPosition(index))),
            navigation: testimonials.map((_, index) => t('testimonials.goTo', testimonialPosition(index))),
          }}
          title={landingContent.testimonialsIntro.title}
          description={landingContent.testimonialsIntro.description}
        />
      </ScrollReveal>
      <ScrollReveal>
        <FAQSection
          title={landingContent.faq.title}
          description={landingContent.faq.description}
          items={landingContent.faq.items.filter(({ question, answer }) => Boolean(question && answer))}
        />
      </ScrollReveal>
      {normalizedPosts.length > 0 ? (
        <ScrollReveal>
          <BlogCardCollection
            title={landingContent.blogTeaser.title}
            intro={landingContent.blogTeaser.description}
            posts={normalizedPosts}
            moreLink={{ href: informationalCopyHref(BLOG_ARCHIVE_PATHS[locale], previewRoot), label: t('blog.more') }}
          />
        </ScrollReveal>
      ) : null}
      <ScrollReveal>
        <ClinicRegistrationLandingSection
          className="border-t border-site-divider/60"
          copy={applicationCopy}
          copyPreview={Boolean(previewRoot)}
          locale={locale}
          title={landingContent.registrationIntro.title || applicationCopy.title}
          description={landingContent.registrationIntro.description}
          id="contact"
          treatmentCategories={clinicRegistrationTreatmentCategories}
        />
      </ScrollReveal>
    </article>
  )
}

export async function clinicPartnerMetadata(locale: ContentLocale): Promise<Metadata> {
  const route = await resolveEditorialLandingRoute('clinicPartners', CLINIC_PARTNER_PATHS, locale)
  return route.metadata(route.available ? (await getClinicPartnerLandingContent(locale)).metadata : undefined)
}
