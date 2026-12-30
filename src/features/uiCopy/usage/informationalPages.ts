import {
  HOME_COPY_PREVIEW_PATHS,
  HOME_PATHS,
  INFORMATIONAL_COPY_PATHS,
  resolveInformationalCopyPath,
} from '@/i18n/informationalCopyPaths'

const pages = {
  home: { id: 'home', label: 'Home', routes: INFORMATIONAL_COPY_PATHS.home },
  about: { id: 'about', label: 'About', routes: INFORMATIONAL_COPY_PATHS.about },
  contact: { id: 'contact', label: 'Contact', routes: INFORMATIONAL_COPY_PATHS.contact },
  partners: { id: 'clinic-partners', label: 'Clinic partners', routes: INFORMATIONAL_COPY_PATHS['clinic-partners'] },
  application: {
    id: 'clinic-application',
    label: 'Clinic application',
    routes: INFORMATIONAL_COPY_PATHS['clinic-application'],
  },
  blog: { id: 'blog-archive', label: 'Blog', routes: INFORMATIONAL_COPY_PATHS['blog-archive'] },
} as const

function placements(
  page: (typeof pages)[keyof typeof pages],
  component: { id: string; label: string },
  namespace: string,
  visible: string[],
  conditional: string[] = [],
) {
  const state = {
    id: page.id,
    label: page.label,
    paths: page.id === 'home' ? HOME_COPY_PREVIEW_PATHS : page.routes,
  }
  return [
    ...visible.map((key) => ({
      key: namespace + '.' + key,
      page,
      component,
      states: [state],
      editable: namespace !== 'website.aboutPage' || !key.startsWith('boundary'),
    })),
    ...conditional.map((key) => ({ key: namespace + '.' + key, page, component, states: [], editable: true })),
  ]
}

const categories = { id: 'specialty-categories', label: 'Specialty categories' }
const testimonials = { id: 'testimonials', label: 'Testimonials' }
const partnerTeam = { id: 'partner-team', label: 'Team carousel' }
const teasers = { id: 'blog-teasers', label: 'Article teasers' }
const contact = { id: 'contact-form', label: 'Contact form' }
const application = { id: 'clinic-application-form', label: 'Clinic application form' }
const article = { id: 'blog-post', label: 'Article' }

const categoryKeys = ['all', 'label', 'explore', 'more', 'viewAll']
const testimonialKeys = ['carousel', 'slide', 'position', 'goTo']
const teaserKeys = ['author.editorial', 'archive.language.de', 'archive.language.en']
const contactKeys = ['eyebrow', 'fullHint', 'submit', 'name', 'email', 'message']
const contactConditionalKeys = [
  'nameRequired',
  'emailRequired',
  'messageRequired',
  'invalidEmail',
  'failure',
  'pending',
  'success',
]
const applicationKeys = [
  'title',
  'started',
  'step',
  'continue',
  'detailsTitle',
  'detailsDescription',
  'detailsAsideTitle',
  'detailsAsideDescription',
  'clinicName',
  'clinicNamePlaceholder',
  'website',
  'locationNotice',
]
const applicationConditionalKeys = [
  'halfway',
  'almostDone',
  'back',
  'pending',
  'pendingStatus',
  'submit',
  'specialtiesTitle',
  'specialtiesDescription',
  'specialtiesAsideTitle',
  'specialtiesAsideDescription',
  'specialtiesLegend',
  'specialtiesRequired',
  'specialtiesInvalid',
  'nameRequired',
  'nameTooLong',
  'websiteRequired',
  'websiteInvalid',
  'contactTitle',
  'contactDescription',
  'firstName',
  'firstNameRequired',
  'firstNameTooLong',
  'lastName',
  'lastNameRequired',
  'lastNameTooLong',
  'email',
  'emailRequired',
  'emailInvalid',
  'role',
  'rolePrompt',
  'roleRequired',
  'medicalDirector',
  'clinicManagement',
  'internationalOffice',
  'reviewContact',
  'reviewContactDescription',
  'supportPhone',
  'supportEmail',
  'supportOffice',
  'supportCountry',
  'received',
  'confirmation',
  'summaryTitle',
  'summaryDescription',
  'summaryClinic',
  'summarySpecialties',
  'summaryNoSpecialties',
  'summaryContact',
  'failure',
]

export const informationalCopyUsage = [
  ...placements(
    pages.home,
    { id: 'home-search', label: 'Clinic search' },
    'website.home.search',
    ['specialty', 'specialtyPrompt', 'location', 'locationPrompt', 'budget', 'submit'],
    ['specialtySearch', 'specialtyEmpty', 'locationSearch', 'locationEmpty'],
  ),
  ...placements(pages.home, { id: 'home-process', label: 'Patient steps' }, 'website.home.process', ['steps']),
  ...placements(pages.home, { id: 'home-hero', label: 'Hero' }, 'blog.navigation', [], ['home']),
  ...[pages.home, pages.partners].flatMap((page) => [
    ...placements(page, categories, 'website.home.categories', categoryKeys),
    ...placements(page, testimonials, 'website.home.testimonials', testimonialKeys),
    ...placements(page, teasers, 'website.home.blog', ['more']),
    ...placements(page, teasers, 'blog', teaserKeys),
  ]),
  ...placements(pages.contact, contact, 'contact', ['title', 'description', ...contactKeys], contactConditionalKeys),
  ...placements(pages.home, contact, 'contact', contactKeys, contactConditionalKeys),
  ...placements(
    pages.home,
    { id: 'cms-form', label: 'CMS form blocks on English home' },
    'cmsForm',
    [],
    ['required', 'requiredCue', 'invalidEmail', 'invalidValue', 'pending', 'success', 'failure', 'submit'],
  ),
  ...placements(pages.application, application, 'website.clinicApplication', applicationKeys, [
    'description',
    ...applicationConditionalKeys,
  ]),
  ...placements(pages.partners, application, 'website.clinicApplication', applicationKeys, applicationConditionalKeys),
  ...placements(pages.partners, partnerTeam, 'website.home.testimonials', ['carousel', 'slide']),
  ...placements(pages.partners, partnerTeam, 'blog.archive.pagination', ['previous', 'next']),
  ...placements(pages.about, { id: 'about-actions', label: 'Page actions' }, 'website.aboutPage', [
    'compare',
    'contact',
    'forClinics',
    'nextStep',
    'closingTitle',
    'closingDescription',
    'apply',
  ]),
  ...placements(pages.about, { id: 'about-signals', label: 'Principles' }, 'website.aboutPage', [
    'signalIntro',
    'signal1Label',
    'signal1Title',
    'signal2Label',
    'signal2Title',
    'signal3Label',
    'signal3Title',
    'boundaryIntro',
    'boundary1Label',
    'boundary1Title',
    'boundary2Label',
    'boundary2Title',
    'boundary3Label',
    'boundary3Title',
  ]),
  ...placements(
    pages.about,
    { id: 'about-team', label: 'Team' },
    'website.aboutPage',
    [
      'teamIntro',
      'teamTitle',
      'teamRoles',
      'owns',
      'decisionBoundary',
      'protects',
      ...[1, 2, 3, 4, 5].flatMap((index) => [
        'teamRole' + index,
        'team' + index + 'Owns',
        'team' + index + 'DecisionBoundary',
        'team' + index + 'Protects',
      ]),
    ],
    ['teamRoleFallback', 'defaultDecision', 'defaultProtection'],
  ),
  ...placements(
    pages.about,
    { id: 'about-story', label: 'Trust story' },
    'website.aboutPage',
    [
      'storyHeading',
      'storyWhy',
      'storyWhyTitle',
      'storyWhyBody',
      'storyHow',
      'storyHowTitle',
      'storyHowBody',
      'storyWhat',
      'storyWhatTitle',
      'storyWhatBody',
      'missionTitle',
      'missionBody',
      'verification',
      'transparency',
      'access',
      'privacy',
      'saferDecisions',
      'verifiedEvidence',
      'compareRequest',
      'patientConfidence',
      'trustAtCore',
    ],
    ['noScript'],
  ),
  ...placements(
    pages.blog,
    { id: 'blog-archive', label: 'Article archive' },
    'blog',
    [
      'archive.title',
      'archive.subtitle',
      'archive.latest',
      'archive.more',
      'archive.count',
      'navigation.home',
      'navigation.blog',
      'navigation.breadcrumb',
      ...teaserKeys,
    ],
    [
      'archive.emptyTitle',
      'archive.emptyDescription',
      'archive.listName',
      'archive.metadataTitle',
      'archive.metadataDescription',
      'archive.pagination.title',
      'archive.pagination.page',
      'archive.pagination.navigation',
      'archive.pagination.previous',
      'archive.pagination.previousLabel',
      'archive.pagination.next',
      'archive.pagination.nextLabel',
      'archive.pagination.metadataTitle',
    ],
  ),
  ...placements(
    pages.blog,
    article,
    'blog',
    [],
    [
      'article.authorRole',
      'article.editorialRole',
      'article.readTimeShort',
      'article.readTime',
      'article.back',
      'article.share',
      'author.editorial',
      'navigation.home',
      'navigation.blog',
      'navigation.breadcrumb',
    ],
  ),
]

export function informationalCopyPreviewTarget(path: string) {
  if (path === '/') return null
  const route = resolveInformationalCopyPath(path === HOME_COPY_PREVIEW_PATHS.de ? HOME_PATHS.de : path)
  return route ? { kind: 'informational-page' as const, ...route } : null
}
