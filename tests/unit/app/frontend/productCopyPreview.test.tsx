import { JSDOM } from 'jsdom'
import { createTranslator } from 'next-intl'
import { renderToReadableStream } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import PersonalCopyPreview from '@/app/(frontend)/ui-copy-preview/[draft]/[[...page]]/page'
import TeamCopyReview from '@/app/(frontend)/ui-copy-review/[draft]/[commit]/[[...page]]/page'
import { PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { TEAM_COPY_REVIEW_HEADER } from '@/features/uiCopy/review/contract'
import type { Page } from '@/payload-types'

const draft = 'f5372bc6-afcc-48ce-afd5-c5272a45a30c'
const commit = 'a'.repeat(40)
const published = { de: 'Veröffentlichtes Impressum als Testinhalt', en: 'Published legal notice fixture' }
const unpublished = 'Draft imprint fixture'
const unavailableInquiry = 'No published clinic offers inquiries in this fixture'
const loginCopy = {
  de: { saved: 'Die Beispielanfrage wurde gespeichert.', submit: 'Zur Beispielanfrage anmelden' },
  en: { saved: 'The example inquiry was saved.', submit: 'Sign in for the example inquiry' },
}
const invalidVerification = {
  personal: {
    de: { title: 'Der persönliche Testlink ist abgelaufen.', detail: 'Fordere einen persönlichen Testlink an.' },
    en: { title: 'The personal fixture link has expired.', detail: 'Request another personal fixture link.' },
  },
  team: {
    de: { title: 'Der feste Testlink ist abgelaufen.', detail: 'Fordere einen festen Testlink an.' },
    en: { title: 'The reviewed fixture link has expired.', detail: 'Request another reviewed fixture link.' },
  },
}
const request = vi.hoisted(() => ({ headers: new Headers() }))

function previewCatalog(mode: keyof typeof invalidVerification, locale: keyof typeof published) {
  const { title, detail } = invalidVerification[mode][locale]
  return {
    auth: {
      passwordRecovery: { request: { submit: 'Reset button fixture' } },
      patientVerification: { confirmation: { invalid: `${title} ${detail}` } },
    },
  }
}

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({
    find: async (query: { collection: string; draft?: boolean; locale: keyof typeof published }) => ({
      docs: query.collection === 'pages' ? [imprint(query.draft ? unpublished : published[query.locale])] : [],
    }),
  }),
}))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: true }),
  headers: async () => request.headers,
}))
vi.mock('next-intl/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-intl/server')>()),
  getFormatter: async () => ({ dateTime: () => '10 January 2030' }),
  getRequestConfig: (configure: typeof import('@/i18n/request').default) => configure,
  getTranslations: async ({ locale, namespace }: { locale: keyof typeof loginCopy; namespace: string }) => {
    if (namespace === 'auth.patientVerification.confirmation') {
      const { default: getRequestConfig } = await import('@/i18n/request')
      const config = await getRequestConfig({ locale, requestLocale: Promise.resolve(locale) })
      const invalid = config.messages?.auth?.patientVerification?.confirmation?.invalid
      if (typeof invalid !== 'string') throw new Error('Missing fixture verification message')
      const translate = createTranslator({ locale, messages: { invalid } })
      return (key: string) => (key === 'invalid' ? translate('invalid') : 'Inquiry fixture')
    }
    return (key: string) => {
      if (namespace === 'auth.patientLogin') {
        if (key === 'status.inquirySaved') return loginCopy[locale].saved
        if (key === 'submit') return loginCopy[locale].submit
      }
      return key === 'unavailable' ? unavailableInquiry : 'Inquiry fixture'
    }
  },
}))
vi.mock('@/features/uiCopy/author/preview', () => ({
  resolvePersonalCopyCatalog: async () => ({ status: 'draft', id: draft, commit }),
}))
vi.mock('@/features/uiCopy/review/preview', () => ({ resolveTeamCopyCatalog: async () => 'authorized' }))
vi.mock('@/features/uiCopy/passwordRecovery', () => ({
  recoveryRequestCopy: async (expiresAt?: string) => ({
    signInOptions: 'Fixture sign-in options',
    patientSignIn: 'Fixture patient sign-in',
    staffSignIn: 'Fixture staff sign-in',
    preparationNotice: expiresAt ? 'Fixture inquiry is saved' : undefined,
    form: {
      title: 'Recovery form fixture',
      description: 'Recovery instructions fixture',
      expired: 'Expired link fixture',
      email: 'Email fixture',
      invalidEmail: 'Invalid address fixture',
      requiredEmail: 'Required address fixture',
      invalidRequest: 'Invalid request fixture',
      unavailable: 'Unavailable fixture',
      success: 'Success fixture',
      successTitle: 'Success title fixture',
      sending: 'Pending fixture',
      submit: 'Reset button fixture',
    },
  }),
}))
vi.mock('@/app/(frontend)/_data/informationalCopyPreview', () => ({
  renderInformationalCopyPreview: async ({ page, locale }: { page: string; locale: string }) => (
    <p>{`Informational preview fixture: ${page}/${locale}`}</p>
  ),
}))
vi.mock('@/app/(frontend)/listing-comparison/ListingComparisonPage', () => ({
  renderListingComparisonPreview: async ({
    root,
    locale,
    searchParams,
  }: {
    root: string
    locale: string
    searchParams?: Promise<{ page?: string }>
  }) => (
    <a href={`${root}/en/listing-comparison?page=${(await searchParams)?.page}`}>{`Comparison fixture: ${locale}`}</a>
  ),
}))
vi.mock('@/features/uiCopy/usage/PatientAccountCopyPreview', async (importOriginal) => {
  const { PatientAccountCopyPreview } =
    await importOriginal<typeof import('@/features/uiCopy/usage/PatientAccountCopyPreview')>()
  return {
    PatientAccountCopyPreview: async (props: Parameters<typeof PatientAccountCopyPreview>[0]) => {
      const { kind, locale } = props.target
      if (
        kind === 'patient-login-saved-inquiry' ||
        kind === 'patient-registration-saved' ||
        kind === 'patient-recovery-saved' ||
        kind === 'patient-verification-invalid'
      ) {
        return PatientAccountCopyPreview(props)
      }
      return <p>{`Patient preview fixture: ${kind}/${locale}`}</p>
    },
  }
})
vi.mock('@/globals/UiCopyDelivery/catalog', () => ({
  readApprovedCatalog: async (_revision: string, locale: keyof typeof published) => previewCatalog('team', locale),
  readDraftCatalog: async (_draft: string, _revision: string, locale: keyof typeof published) =>
    previewCatalog('personal', locale),
  catalogSource: vi.fn(),
}))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({}),
}))

function imprint(text: string): Pick<Page, 'id' | 'slug' | 'layout'> {
  return {
    id: 1,
    slug: 'imprint',
    layout: [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: {
              root: {
                type: 'root',
                version: 1,
                direction: 'ltr',
                format: '',
                indent: 0,
                children: [
                  {
                    type: 'paragraph',
                    version: 1,
                    direction: 'ltr',
                    format: '',
                    indent: 0,
                    children: [{ type: 'text', version: 1, detail: 0, format: 0, style: '', mode: 'normal', text }],
                  },
                ],
              },
            },
          },
        ],
      },
      {
        blockType: 'cta',
        links: [
          { link: { type: 'custom', url: '/en/imprint?source=cms#proof', label: 'Preview an existing page' } },
          { link: { type: 'custom', url: '/unsupported-cms-fixture', label: 'Open a public-only page' } },
          { link: { type: 'custom', url: 'https://example.test/info', label: 'Open an external page' } },
        ],
      },
    ],
  }
}

beforeEach(() => {
  request.headers = new Headers({ [PERSONAL_COPY_PREVIEW_HEADER]: draft })
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_EDITOR_ORIGIN', 'https://editor.example.test')
})
afterEach(() => vi.unstubAllEnvs())

it.each([
  { render: PersonalCopyPreview, root: '/ui-copy-preview/' + draft },
  { render: TeamCopyReview, root: '/ui-copy-review/' + draft + '/' + commit },
])('renders only the published imprint with Draft Mode enabled in $root', async ({ render, root }) => {
  for (const locale of ['de', 'en'] as const) {
    const path = locale === 'en' ? ['en', 'imprint'] : ['imprint']
    const component = await render({ params: Promise.resolve({ draft, commit, page: path }) })
    const html = await new Response(await renderToReadableStream(component)).text()
    const { document } = new JSDOM(html).window

    const article = document.querySelector(`article[lang="${locale}"]`)
    expect(article?.textContent).toContain(published[locale])
    const hrefs = [...(article?.querySelectorAll('a') ?? [])].map((link) => link.getAttribute('href'))
    expect(hrefs).toContain(`${root}/en/imprint?source=cms${locale === 'de' ? '&locale=de' : ''}#proof`)
    expect(hrefs).toContain(locale === 'de' ? '/unsupported-cms-fixture?locale=de' : '/unsupported-cms-fixture')
    expect(hrefs).toContain('https://example.test/info')
    expect(html).not.toContain(unpublished)
    expect(html).toContain(`href="${root}${locale === 'en' ? '/en/auth/password/reset' : ''}"`)
    expect(html).toContain(`href="${root}/${path.join('/')}"`)
  }
})

it('switches language within the same fixed team preview and the same expired-link state', async () => {
  const page = await TeamCopyReview({
    params: Promise.resolve({ draft, commit, page: ['en', 'auth', 'password', 'reset', 'expired'] }),
  })
  const html = await new Response(await renderToReadableStream(page)).text()

  expect(html).toContain('Expired link fixture')
  expect(html).toContain(`href="/ui-copy-review/${draft}/${commit}/auth/password/reset/expired"`)
  expect(html).toContain('>Deutsch</a>')
})

it('keeps the original review link on reset and opens Home beneath the same fixed review', async () => {
  const root = `/ui-copy-review/${draft}/${commit}`
  const reset = await TeamCopyReview({ params: Promise.resolve({ draft, commit }) })
  const resetHtml = await new Response(await renderToReadableStream(reset)).text()
  expect(resetHtml).toContain('Reset button fixture')
  expect(resetHtml).toContain(`href="${root}/home"`)

  const home = await TeamCopyReview({ params: Promise.resolve({ draft, commit, page: ['home'] }) })
  const homeHtml = await new Response(await renderToReadableStream(home)).text()
  expect(homeHtml).toContain('Informational preview fixture: home/de')
})

it('renders the English comparison query beneath the fixed review prefix', async () => {
  const page = await TeamCopyReview({
    params: Promise.resolve({ draft, commit, page: ['en', 'listing-comparison'] }),
    searchParams: Promise.resolve({ page: '2' }),
  })
  const html = await new Response(await renderToReadableStream(page)).text()
  expect(html).toContain('Comparison fixture: en')
  expect(html).toContain(`href="/ui-copy-review/${draft}/${commit}/en/listing-comparison?page=2"`)
})

it.each([
  {
    suffix: ['auth', 'en', 'confirm', 'recovery'],
    kind: 'patient-recovery-confirmation',
    alternate: '/auth/confirm/recovery',
  },
  {
    suffix: ['auth', 'en', 'confirm', 'patient-verification'],
    kind: 'patient-verification',
    alternate: '/auth/confirm/patient-verification',
  },
  {
    suffix: ['en', 'patient', 'inquiries', 'copy-preview'],
    kind: 'patient-inquiry-detail',
    alternate: '/patient/inquiries/copy-preview',
  },
])(
  'opens the synthetic $kind state and keeps the fixed review when switching languages',
  async ({ suffix, kind, alternate }) => {
    const page = await TeamCopyReview({ params: Promise.resolve({ draft, commit, page: suffix }) })
    const html = await new Response(await renderToReadableStream(page)).text()

    expect(html).toContain(`Patient preview fixture: ${kind}/en`)
    expect(html).toContain(`href="/ui-copy-review/${draft}/${commit}${alternate}"`)
  },
)

it('does not open a real inquiry ID as an account preview', async () => {
  const page = ['patient', 'inquiries', 'e163ead8-cc70-4157-b1df-e246d2b312f8']
  await expect(TeamCopyReview({ params: Promise.resolve({ draft, commit, page }) })).rejects.toThrow('404')
})

it.each([
  {
    render: PersonalCopyPreview,
    root: '/ui-copy-preview/' + draft,
    mode: 'personal',
    header: PERSONAL_COPY_PREVIEW_HEADER,
    identity: draft,
  },
  {
    render: TeamCopyReview,
    root: '/ui-copy-review/' + draft + '/' + commit,
    mode: 'team',
    header: TEAM_COPY_REVIEW_HEADER,
    identity: `${draft}/${commit}`,
  },
] as const)(
  'keeps account navigation and form destinations inside $root',
  async ({ render, root, mode, header, identity }) => {
    request.headers = new Headers({ [header]: identity })
    const documentAt = async (page: string[]) => {
      const component = await render({ params: Promise.resolve({ draft, commit, page }) })
      const html = await new Response(await renderToReadableStream(component)).text()
      return new JSDOM(html).window.document
    }
    for (const locale of ['de', 'en'] as const) {
      const prefix = locale === 'en' ? ['en'] : []
      const confirmation = locale === 'en' ? ['auth', 'en', 'confirm'] : ['auth', 'confirm']
      const localePath = locale === 'en' ? '/en' : ''
      const login = `${root}${localePath}/login/patient`
      const registration = await documentAt([...prefix, 'register', 'patient', 'saved-inquiry'])
      const registrationForms = [...registration.querySelectorAll('fieldset[disabled] form')]

      expect(registrationForms).toHaveLength(2)
      expect(registrationForms.every((form) => form.querySelector('button[type="submit"]:disabled'))).toBe(true)
      expect(registration.querySelector(`a[href="${login}"]`)).not.toBeNull()

      const reset = await documentAt([...prefix, 'auth', 'password', 'reset', 'saved-inquiry'])
      const signIn = reset.querySelector('nav[aria-label="Fixture sign-in options"]')
      expect(reset.querySelector('form')?.getAttribute('action')).toBeNull()
      expect(reset.querySelector('[role="status"]')?.textContent).toBe('Fixture inquiry is saved')
      expect(signIn?.querySelector('a')?.getAttribute('href')).toBe(login)
      expect(signIn?.querySelectorAll('a')).toHaveLength(1)
      expect(signIn?.querySelector('span')?.textContent).toBe('Fixture staff sign-in')

      const invalid = await documentAt([...confirmation, 'patient-verification', 'invalid'])
      expect(invalid.querySelector('h1')?.textContent).toBe(invalidVerification[mode][locale].title)
      expect(invalid.querySelector('[role="alert"]')?.textContent).toBe(invalidVerification[mode][locale].detail)
      const resend = `${root}${localePath}/register/patient#patient-verification-resend`
      expect(invalid.querySelector(`a[href="${resend}"]`)).not.toBeNull()
    }
  },
)

it.each([
  {
    render: PersonalCopyPreview,
    root: '/ui-copy-preview/' + draft,
    prefix: [],
    locale: 'de',
  },
  {
    render: TeamCopyReview,
    root: '/ui-copy-review/' + draft + '/' + commit,
    prefix: ['en'],
    locale: 'en',
  },
] as const)(
  'shows the saved inquiry status with a disabled login in $root',
  async ({ render, root, prefix, locale }) => {
    const page = await render({
      params: Promise.resolve({ draft, commit, page: [...prefix, 'login', 'patient', 'saved-inquiry'] }),
    })
    const html = await new Response(await renderToReadableStream(page)).text()
    const { document } = new JSDOM(html).window
    const form = document.querySelector('fieldset[disabled] form')

    expect(document.querySelector('[role="status"]')?.textContent).toBe(loginCopy[locale].saved)
    expect(form?.querySelector('button[type="submit"]')?.textContent).toBe(loginCopy[locale].submit)
    expect(form?.querySelector('a')?.getAttribute('href')).toBe(
      `${root}${locale === 'en' ? '/en' : ''}/auth/password/reset`,
    )
  },
)

it('provides an anchored unavailable inquiry state when there is no published clinic to preview', async () => {
  const page = await PersonalCopyPreview({ params: Promise.resolve({ draft, page: ['clinics'] }) })
  const html = await new Response(await renderToReadableStream(page)).text()

  expect(html).toContain('id="clinic-inquiry"')
  expect(html).toContain(unavailableInquiry)
  expect(html).not.toContain('<form')
})
