import '../src/app/(frontend)/globals.css'

import type { Preview } from '@storybook/react'
import { imageConfigDefault } from 'next/dist/shared/lib/image-config'
import { IMAGE_LOCAL_PATTERNS, IMAGE_QUALITIES, applyNextImageConfigGlobals } from '../src/imageConfig.js'
import { DemoFrame, type DemoFrameProps } from '../src/stories/_helpers/DemoFrame'

if (typeof globalThis !== 'undefined' && typeof (globalThis as Record<string, unknown>).global === 'undefined') {
  ;(globalThis as Record<string, unknown>).global = globalThis
}

const imageConfig = {
  ...imageConfigDefault,
  localPatterns: [...IMAGE_LOCAL_PATTERNS, { pathname: '/src/stories/assets/**' }],
  qualities: IMAGE_QUALITIES,
}

applyNextImageConfigGlobals(imageConfig)

function isDemoFrameMaxWidth(value: unknown): value is NonNullable<DemoFrameProps['maxWidth']> {
  return (
    value === 'xs' ||
    value === 'sm' ||
    value === 'md' ||
    value === 'lg' ||
    value === 'xl' ||
    value === '2xl' ||
    value === 'full'
  )
}

function getDemoFrameParams(parameters: unknown): Partial<DemoFrameProps> | false {
  if (parameters === false) return false
  if (typeof parameters !== 'object' || parameters === null) return {}

  const record = parameters as Record<string, unknown>
  const maxWidth = isDemoFrameMaxWidth(record.maxWidth) ? record.maxWidth : undefined
  const padded = typeof record.padded === 'boolean' ? record.padded : undefined
  const className = typeof record.className === 'string' ? record.className : undefined

  return { maxWidth, padded, className }
}

function getStoryLayer(title: string): string | undefined {
  const parts = title.split('/')
  if (parts[0] === 'Shared') return parts[1]
  if (parts[0] === 'Domain' || parts[0] === 'Internal') return parts[2]
  return parts[0]
}

const preview: Preview = {
  decorators: [
    (Story, context) => {
      const title = context.title ?? ''
      const layer = getStoryLayer(title)
      const isAtomOrMolecule = layer === 'Atoms' || layer === 'Molecules'
      const parameters = (context.parameters as Record<string, unknown>) ?? {}
      const isFullscreenLayout = parameters.layout === 'fullscreen'
      const hasDemoFrameParameter = Object.prototype.hasOwnProperty.call(parameters, 'demoFrame')
      const demoFrame = getDemoFrameParams((context.parameters as Record<string, unknown>)?.demoFrame)
      const shouldWrapInDemoFrame =
        isAtomOrMolecule && demoFrame !== false && (!isFullscreenLayout || hasDemoFrameParameter)

      const content = shouldWrapInDemoFrame ? (
        <DemoFrame maxWidth="md" {...demoFrame}>
          <Story />
        </DemoFrame>
      ) : (
        <Story />
      )

      return (
        <div className="min-h-svh bg-background text-foreground">
          <div className={isFullscreenLayout ? 'w-full' : 'container-content'}>{content}</div>
        </div>
      )
    },
  ],
  parameters: {
    layout: 'fullscreen',
    nextjs: {
      appDirectory: true,
    },
    options: {
      storySort: (a, b) => {
        // Storybook evaluates this comparator in isolation when it builds the index.
        // Keep the established title order independent of where the files live.
        const titleOrder = [
          'Domain/Landing/Templates/Landing',
          'Domain/Auth/Pages/PatientVerification',
          'Domain/Auth/Pages/RecoveryConfirmation',
          'Domain/Auth/Pages/RecoveryRequest',
          'Domain/Auth/Pages/RecoveryPassword',
          'Domain/Blog/Templates/BlogListing',
          'Domain/Auth/Pages/PatientVerificationResend',
          'Internal/PayloadAdmin/Molecules/AdminNotice',
          'Domain/Clinics/Organisms/GroupMovement',
          'Domain/Clinics/Organisms/MediaGalleryAction',
          'Domain/Clinics/Organisms/PersonalGroupInvitation',
          'Shared/Atoms/Alert',
          'Shared/Atoms/Button',
          'Shared/Atoms/Card',
          'Shared/Atoms/Command',
          'Shared/Atoms/Dialog',
          'Shared/Atoms/FallbackImage',
          'Shared/Atoms/Select',
          'Shared/Molecules/Breadcrumb',
          'Domain/Clinic/Molecules/ClinicLocationMap',
          'Shared/Molecules/UiLink',
          'Shared/Molecules/SectionHeading',
          'Shared/Molecules/SortControl',
          'Domain/Landing/Organisms/AboutTrustSystemStory',
          'Domain/Platform/Organisms/AdminBar',
          'Domain/Auth/Organisms/LoginForm',
          'Domain/Auth/Organisms/LoginForm/Preview',
          'Domain/Auth/Organisms/RegistrationForm',
          'Domain/Blog/Organisms/BlogCard',
          'Domain/Blog/Organisms/BlogHero',
          'Domain/Clinic/Organisms/ClinicProfile',
          'Domain/Clinic/Organisms/ClinicProfileExperience',
          'Domain/Clinic/Organisms/ClinicProfileReviews',
          'Domain/Contact/Organisms/PublicContactSection',
          'Domain/Shared/Organisms/CookieConsent',
          'Domain/Platform/Organisms/SeedingCard',
          'Shared/Organisms/Form',
          'Domain/Landing/Organisms/Heroes/LandingHero',
          'Domain/Blog/Organisms/Heroes/PostHero',
          'Domain/Inquiry/Organisms/InquiryPreparationNotices',
          'Domain/Landing/Organisms/LandingCategories',
          'Domain/Listing/Organisms/ListingCard',
          'Domain/Inquiry/Organisms/PatientInquiryQueue',
          'Domain/Landing/Templates/AboutPage',
          'Domain/Clinic/Templates/ClinicProfileComplete',
          'Domain/ClinicRegistration/Templates/Clinic Registration Funnel',
          'Shared/Templates/Header',
          'Shared/Templates/HeaderNav',
          'Shared/Templates/PublicAccountMenu',
          'Internal/Landing/Templates/HoldingPageConcept',
          'Domain/Listing/Templates/ListingComparison',
          'Domain/Patient/Pages/PatientInquiries',
          'Domain/Patient/Organisms/FavoriteClinicsList',
          'Domain/Auth/Organisms/PatientRegistrationForm',
          'Shared/Atoms/Accordion',
          'Shared/Atoms/Carousel',
          'Shared/Atoms/Checkbox',
          'Shared/Atoms/Combobox',
          'Shared/Atoms/Heading',
          'Shared/Atoms/Input',
          'Shared/Atoms/Label',
          'Shared/Atoms/Pagination',
          'Shared/Atoms/Popover',
          'Shared/Atoms/PreviewBadge',
          'Shared/Atoms/Slider',
          'Shared/Atoms/Textarea',
          'Shared/Atoms/TrustAtom',
          'Shared/Atoms/VerificationBadge',
          'Shared/Molecules/CheckboxGroup',
          'Shared/Molecules/CheckboxWithLabel',
          'Domain/Clinic/Molecules/ClinicSearchBar',
          'Shared/Molecules/Container',
          'Shared/Molecules/ImmersiveVideoHero',
          'Shared/Molecules/LocationLine',
          'Shared/Molecules/Logo',
          'Shared/Molecules/Media',
          'Shared/Molecules/MedicalSpecialtyIcon',
          'Shared/Molecules/Pagination',
          'Domain/Blog/Molecules/PostActionBar',
          'Shared/Molecules/PriceSummary',
          'Shared/Molecules/RatingFilter',
          'Shared/Molecules/RatingSummary',
          'Shared/Molecules/ScrollReveal',
          'Shared/Molecules/SectionBackground',
          'Shared/Molecules/SocialLink',
          'Shared/Molecules/StepIndicator',
          'Shared/Molecules/TagList',
          'Shared/Molecules/WaitTime',
          'Shared/Organisms/Banner',
          'Domain/Blog/Organisms/BlogCardCollection',
          'Shared/Organisms/CallToAction',
          'Domain/Cms/Organisms/CollectionArchive',
          'Domain/Cms/Organisms/Content',
          'Shared/Organisms/FAQSection',
          'Domain/Patient/Organisms/FavoriteClinicButton',
          'Domain/Listing/Organisms/Heroes/FeatureHero',
          'Domain/Landing/Organisms/LandingFeatures',
          'Domain/Landing/Organisms/LandingProcess',
          'Domain/Landing/Organisms/LandingProcessRing',
          'Domain/Landing/Organisms/LandingTeam',
          'Domain/Landing/Organisms/LandingTestimonials',
          'Domain/Listing/Organisms/ListingFilters',
          'Domain/Cms/Organisms/LivePreviewListener',
          'Domain/Cms/Organisms/MediaBlock',
          'Domain/Cms/Organisms/RichText',
          'Domain/Listing/Organisms/TrustQualitySection',
          'Internal/Patient/Pages/Inquiry Fixes',
          'Domain/Blog/Templates/BlogPost',
          'Domain/Cms/Templates/CmsPage',
          'Internal/Compliance/Templates/DisclaimerOptions',
          'Shared/Templates/Footer',
          'Domain/Listing/Templates/ListingComparison/Parts/Filters Jump Bar',
          'Internal/Landing/Templates/TemporaryLandingBlogSection',
          'Internal/Listing/Templates/ListingComparison/Medical Specialty Variants',
          'Internal/Storybook/Pages/AssetsAndMedia',
          'Internal/Storybook/Pages/FindStories',
          'Internal/Storybook/Pages/MockingAndIsolation',
          'Internal/Storybook/Pages/PlayAndVitest',
          'Internal/Storybook/Pages/RuntimeAndLayout',
          'Internal/Storybook/Pages/UiPayloadBoundary',
        ]

        if (a.title === b.title) return 0

        const rankA = titleOrder.indexOf(a.title)
        const rankB = titleOrder.indexOf(b.title)
        if (rankA < 0 && rankB < 0) return a.title.localeCompare(b.title, 'en', { numeric: true })

        return (rankA < 0 ? titleOrder.length : rankA) - (rankB < 0 ? titleOrder.length : rankB)
      },
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },

    a11y: {
      // 'todo' - show a11y violations in the test UI only
      // 'error' - fail CI on a11y violations
      // 'off' - skip a11y checks entirely
      test: 'todo',
    },
  },
}

export default preview
