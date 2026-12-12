import { localizedPatientAuthPath } from '@/i18n/patientAuthPath'

const resetPaths = {
  de: '/auth/password/reset',
  en: localizedPatientAuthPath('/auth/password/reset', 'en'),
}
const page = { id: 'public-website', label: 'Shared Website', routes: resetPaths }
const fullSite = { id: 'public-chrome', label: 'Full Website on password reset', paths: resetPaths }

const protectedKeys = new Set([
  'website.chrome.footer.disclaimer',
  'website.chrome.footer.copyright',
  'website.chrome.navigation.privacy',
  'website.chrome.navigation.imprint',
])

function placements(component: { id: string; label: string }, namespace: string, keys: string[]) {
  return keys.map((field) => {
    const key = namespace + '.' + field
    return {
      key,
      page,
      component,
      states: [fullSite],
      editable: !protectedKeys.has(key),
    }
  })
}

const navigationLinks = ['about', 'contact', 'comparison', 'clinicPartners', 'clinicApplication', 'staffLogin', 'blog']
const account = { id: 'account-menu', label: 'Account menu' }
const language = { id: 'language-switcher', label: 'Language switcher' }
const errors = { id: 'public-errors', label: 'Public error and language notices' }

export const publicChromeUsage = [
  ...placements({ id: 'site-header', label: 'Header' }, 'website.chrome.navigation', [
    'main',
    'mobile',
    'open',
    'close',
    ...navigationLinks,
  ]),
  ...placements({ id: 'site-footer', label: 'Footer' }, 'website.chrome.footer', [
    'main',
    'legal',
    'description',
    'disclaimer',
    'copyright',
    'about',
    'services',
    'information',
  ]),
  ...placements({ id: 'footer-legal', label: 'Footer legal links' }, 'website.chrome.navigation', [
    'privacy',
    'imprint',
  ]),
  ...placements(account, 'website.chrome.account', [
    'signIn',
    'openGuest',
    'openPatient',
    'title',
    'description',
    'patientLogin',
    'registerPatient',
    'inquiries',
    'favorites',
    'profile',
    'signOut',
  ]),
  ...placements(account, 'website.chrome.navigation', ['clinicPartners']),
  ...placements({ id: 'preview-notice', label: 'Website Preview notice' }, 'website.chrome.preview', [
    'label',
    'description',
  ]),
  ...placements(language, 'website.languageSwitch', [
    'label',
    'german',
    'english',
    'confirmTitle',
    'confirmDescription',
    'stay',
    'switchToEnglish',
    'switchToGerman',
    'close',
  ]),
  ...placements(language, 'website.errors', ['languageUnavailable']),
  ...placements(errors, 'website.errors', [
    'notFound',
    'home',
    'unexpected',
    'retry',
    'germanAvailable',
    'readGerman',
  ]).map((placement) => ({ ...placement, states: [] })),
]
