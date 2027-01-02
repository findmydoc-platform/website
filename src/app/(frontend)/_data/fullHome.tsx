import type { Metadata } from 'next'
import { getPayload } from 'payload'
import { getTranslations } from 'next-intl/server'
import configPromise from '@payload-config'

import { RenderBlocks, type CmsBlockCopyPreview } from '@/blocks/RenderBlocks'
import { BlogCardCollection } from '@/components/organisms/Blog/BlogCardCollection'
import { FAQSection } from '@/components/organisms/FAQ'
import { LandingHero } from '@/components/organisms/Heroes/LandingHero'
import { LandingCategories, LandingProcessRing } from '@/components/organisms/Landing'
import { LandingFeatures } from '@/components/organisms/Landing/LandingFeatures'
import { LandingTestimonials } from '@/components/organisms/Landing/LandingTestimonials'
import { ScrollReveal } from '@/components/molecules/ScrollReveal'
import { LocalizedPublicContactSection } from '@/features/contactRequests/LocalizedPublicContactSection'
import { CookieConsentLauncherSlot } from '@/features/cookieConsent/CookieConsentLauncherSlot.client'
import { CmsLanguageSwitchRoute } from '@/features/languageSwitch/CmsLanguageSwitchRoute.client'
import { getTaxonomyDisplayName } from '@/features/listingComparison/taxonomy'
import { BLOG_ARCHIVE_PATHS } from '@/i18n/blogArchivePath'
import { HOME_PATHS, informationalCopyHref, informationalLanguageTargets } from '@/i18n/informationalCopyPaths'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'
import { getCachedLandingPostTeasers, type PublicPageRoute } from '@/utilities/content/serverData'
import type { ContentLocale } from '@/utilities/contentLocalization'
import { createSiteMetadata, generateMeta } from '@/utilities/generateMeta'
import { getHomeLandingContent } from '@/utilities/landing/landingPageContent'
import { getLandingMedicalSpecialtyCategories } from '@/utilities/landing/medicalSpecialtyCategories'
import { getAiImageDisclosureDisplay } from '@/features/aiImageDisclosure/display'
import { loadAiImageDisclosureSettings } from '@/features/aiImageDisclosure/loadAiImageDisclosureSettings'
import { localizeArchiveCards } from '../posts/localizeArchiveCards'
import { getPublishedNavigationPageSlugs } from './holdingLegalLinks'

const fullHomeAlternates = { ...HOME_PATHS, 'x-default': HOME_PATHS.de }

export async function renderFullHome(
  locale: ContentLocale,
  {
    page,
    beforeAdditionalBlocks,
    copyPreview,
    previewRoot,
  }: {
    page?: PublicPageRoute['page']
    beforeAdditionalBlocks?: React.ReactNode
    copyPreview?: CmsBlockCopyPreview
    previewRoot?: string
  } = {},
) {
  const payload = await getPayload({ config: configPromise })
  const [landingContent, posts, specialtyCategories, cityResult, englishAvailable, t, blog, aiImageDisclosureSettings] =
    await Promise.all([
      getHomeLandingContent(locale),
      getCachedLandingPostTeasers(locale),
      getLandingMedicalSpecialtyCategories(payload, locale),
      payload.find({
        collection: 'cities',
        locale,
        fallbackLocale: false,
        depth: 0,
        limit: 250,
        overrideAccess: false,
        pagination: false,
        sort: 'name',
        select: { id: true, name: true, displayName: true },
      }),
      isEnglishFullHomeAvailable(locale),
      getTranslations({ locale, namespace: 'website.home' }),
      getTranslations({ locale, namespace: 'blog' }),
      loadAiImageDisclosureSettings(locale, { live: Boolean(previewRoot) }),
    ])

  const additionalBlocks = page?.layout?.filter(
    (block) => block.blockType !== 'content' || Boolean(block.columns?.length),
  )
  const comparisonPath = (previewRoot ?? '') + LISTING_COMPARISON_PATHS[locale]
  const heroServiceOptions = specialtyCategories.items
    .map(({ title: label, id: value }) => ({ label, value }))
    .sort((a, b) => a.label.localeCompare(b.label, locale))
  const heroLocationOptions = cityResult.docs
    .map((city) => ({ label: getTaxonomyDisplayName(city, locale).trim(), value: String(city.id) }))
    .filter(({ label }) => Boolean(label))
    .sort((a, b) => a.label.localeCompare(b.label, locale))
  const testimonialIndex = (index: number) => ({ index: index + 1, total: landingContent.testimonials.length })
  const testimonials = landingContent.testimonials.map(({ aiDisclosure, aiDisclosureOnImage, ...testimonial }) => ({
    ...testimonial,
    aiDisclosure: getAiImageDisclosureDisplay(aiDisclosure, locale, aiImageDisclosureSettings, aiDisclosureOnImage),
  }))
  const normalizedPosts = await localizeArchiveCards(posts, locale, blog, { previewRoot, aiImageDisclosureSettings })

  return (
    <article lang={locale} data-document-language={locale}>
      <CmsLanguageSwitchRoute
        locale={locale}
        targets={informationalLanguageTargets(
          englishAvailable ? fullHomeAlternates : { de: HOME_PATHS.de },
          previewRoot,
        )}
      />
      <LandingHero
        title={landingContent.hero.title || page?.title || blog('navigation.home')}
        description={landingContent.hero.description}
        image={landingContent.hero.image}
        aiDisclosure={getAiImageDisclosureDisplay(
          landingContent.hero.aiDisclosure,
          locale,
          aiImageDisclosureSettings,
          landingContent.hero.aiDisclosureOnImage,
        )}
        variant="homepage"
        searchDestination={comparisonPath}
        searchCopy={{
          service: {
            label: t('search.specialty'),
            prompt: t('search.specialtyPrompt'),
            search: t('search.specialtySearch'),
            empty: t('search.specialtyEmpty'),
          },
          location: {
            label: t('search.location'),
            prompt: t('search.locationPrompt'),
            search: t('search.locationSearch'),
            empty: t('search.locationEmpty'),
          },
          budget: t('search.budget'),
          submit: t('search.submit'),
        }}
        searchOptions={{ service: heroServiceOptions, location: heroLocationOptions }}
      />

      {landingContent.testimonialsIntro.title && testimonials.length > 0 && (
        <ScrollReveal>
          <LandingTestimonials
            testimonials={testimonials}
            title={landingContent.testimonialsIntro.title}
            description={landingContent.testimonialsIntro.description}
            className="md:pt-28"
            copy={{
              carousel: t('testimonials.carousel'),
              slide: t('testimonials.slide'),
              positions: testimonials.map((_, index) => t('testimonials.position', testimonialIndex(index))),
              navigation: testimonials.map((_, index) => t('testimonials.goTo', testimonialIndex(index))),
            }}
          />
        </ScrollReveal>
      )}

      {landingContent.categoriesIntro.title && (
        <ScrollReveal>
          <LandingCategories
            title={landingContent.categoriesIntro.title}
            description={landingContent.categoriesIntro.description}
            categories={specialtyCategories.categories}
            items={specialtyCategories.items.map((item) => ({
              ...item,
              linkLabel: t('categories.explore', { specialty: item.title }),
            }))}
            featuredIds={specialtyCategories.featuredIds}
            moreCategoriesLink={{ href: comparisonPath }}
            copy={{
              all: t('categories.all'),
              filters: t('categories.label'),
              viewAll: t('categories.viewAll'),
              moreByCategory: Object.fromEntries(
                specialtyCategories.categories.map(({ label, value }) => [
                  value,
                  t('categories.more', { category: label }),
                ]),
              ),
            }}
          />
        </ScrollReveal>
      )}

      {landingContent.features.title && (
        <ScrollReveal>
          <LandingFeatures
            variant="green"
            backgroundImage={landingContent.features.backgroundImage}
            backgroundDisclosure={getAiImageDisclosureDisplay(
              landingContent.features.backgroundDisclosure.aiDisclosure,
              locale,
              aiImageDisclosureSettings,
              landingContent.features.backgroundDisclosure.aiDisclosureOnImage,
            )}
            backgroundParallax={{ rangePx: 64 }}
            features={landingContent.features.items.filter((feature) => Boolean(feature.title && feature.description))}
            title={landingContent.features.title}
            description={landingContent.features.description}
          />
        </ScrollReveal>
      )}

      {landingContent.process.title && (
        <ScrollReveal>
          <LandingProcessRing
            title={landingContent.process.title}
            description={landingContent.process.subtitle}
            steps={landingContent.process.steps
              .filter(({ title, description }) => Boolean(title && description))
              .map(({ step, title, description }) => ({ id: String(step), title, body: description }))}
            stepsLabel={t('process.steps')}
            preset="balanced"
            palette="brand"
            size={620}
            startAngle={25}
            endAngle={335}
            orbitMargin={0}
            logoScale={1.7}
            backgroundColor="#ffffff"
            accentColor="#42E2B7"
            primaryColor="#006DE5"
            vibrancy={1}
            colorBalance={0.4}
            organicness={0}
            density={0.58}
            speed={0.15}
            wobble={0.62}
            glow={1}
          />
        </ScrollReveal>
      )}

      {landingContent.faq.title && (
        <ScrollReveal>
          <FAQSection
            title={landingContent.faq.title}
            description={landingContent.faq.description}
            items={landingContent.faq.items.filter(({ question, answer }) => Boolean(question && answer))}
          />
        </ScrollReveal>
      )}

      {landingContent.blogTeaser.title && normalizedPosts.length > 0 && (
        <ScrollReveal>
          <BlogCardCollection
            title={landingContent.blogTeaser.title}
            intro={landingContent.blogTeaser.description}
            posts={normalizedPosts}
            moreLink={{ href: informationalCopyHref(BLOG_ARCHIVE_PATHS[locale], previewRoot), label: t('blog.more') }}
          />
        </ScrollReveal>
      )}

      {beforeAdditionalBlocks}
      {additionalBlocks && (
        <RenderBlocks
          aiImageDisclosureSettings={aiImageDisclosureSettings}
          blocks={additionalBlocks}
          contentLocale={{ locale, fallbackLocale: false }}
          copyPreview={copyPreview}
        />
      )}

      {landingContent.contact.title && (
        <ScrollReveal>
          <LocalizedPublicContactSection
            copyPreview={Boolean(previewRoot)}
            locale={locale}
            title={landingContent.contact.title}
            description={landingContent.contact.description}
          />
        </ScrollReveal>
      )}
      <CookieConsentLauncherSlot />
    </article>
  )
}

async function isEnglishFullHomeAvailable(locale: ContentLocale) {
  return locale === 'en' || (await getPublishedNavigationPageSlugs('en')).includes('home')
}

export async function generateFullHomeMetadata(
  locale: ContentLocale,
  page?: PublicPageRoute['page'],
): Promise<Metadata> {
  const path = fullHomeAlternates[locale]
  const [{ metadata }, englishAvailable] = await Promise.all([
    getHomeLandingContent(locale),
    isEnglishFullHomeAvailable(locale),
  ])
  const title = typeof metadata.title === 'string' ? metadata.title : undefined
  const result = page
    ? await generateMeta({
        doc: {
          ...page,
          meta: {
            ...page.meta,
            title: page.meta?.title || title || page.title,
            description: page.meta?.description || metadata.description,
          },
        },
        path,
        sourceCollection: 'pages',
      })
    : createSiteMetadata({ title, description: metadata.description, path })
  return englishAvailable ? { ...result, alternates: { canonical: path, languages: fullHomeAlternates } } : result
}
