import { renderToReadableStream } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import PersonalCopyPreview from '@/app/(frontend)/ui-copy-preview/[draft]/[[...page]]/page'
import TeamCopyReview from '@/app/(frontend)/ui-copy-review/[draft]/[commit]/[[...page]]/page'
import type { Page } from '@/payload-types'

const draft = 'f5372bc6-afcc-48ce-afd5-c5272a45a30c'
const commit = 'a'.repeat(40)
const published = 'Published imprint fixture'
const unpublished = 'Draft imprint fixture'
const unavailableInquiry = 'No published clinic offers inquiries in this fixture'

vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', async (importOriginal) => ({
  ...(await importOriginal<typeof import('payload')>()),
  getPayload: async () => ({
    find: async (request: { collection: string; draft?: boolean; locale: string }) => ({
      docs:
        request.collection === 'pages' && request.locale === 'de'
          ? [imprint(request.draft ? unpublished : published)]
          : [],
    }),
  }),
}))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: true }),
  headers: async () => new Headers({ 'x-findmydoc-personal-copy-preview': draft }),
}))
vi.mock('next-intl/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next-intl/server')>()),
  getTranslations: async () => (key: string) => (key === 'unavailable' ? unavailableInquiry : 'Inquiry fixture'),
}))
vi.mock('@/features/uiCopy/author/preview', () => ({
  resolvePersonalCopyCatalog: async () => ({ status: 'draft', commit }),
}))
vi.mock('@/features/uiCopy/review/preview', () => ({ resolveTeamCopyCatalog: async () => 'authorized' }))
vi.mock('@/features/uiCopy/passwordRecovery', () => ({
  recoveryRequestCopy: async () => ({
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
vi.mock('@/features/uiCopy/usage/PatientAccountCopyPreview', () => ({
  PatientAccountCopyPreview: ({ target }: { target: { kind: string; locale: string } }) => (
    <p>{`Patient preview fixture: ${target.kind}/${target.locale}`}</p>
  ),
}))
vi.mock('@/i18n/runtimeCatalog', () => ({
  personalRuntimeMessages: async () => ({}),
  teamRuntimeMessages: async () => ({}),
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
    ],
  }
}

beforeEach(() => {
  vi.stubEnv('DEPLOYMENT_ENVIRONMENT', 'preview')
  vi.stubEnv('UI_COPY_RUNTIME_PREVIEW', 'true')
  vi.stubEnv('UI_COPY_EDITOR_ORIGIN', 'https://editor.example.test')
})
afterEach(() => vi.unstubAllEnvs())

it.each([
  { render: PersonalCopyPreview, root: '/ui-copy-preview/' + draft },
  { render: TeamCopyReview, root: '/ui-copy-review/' + draft + '/' + commit },
])('renders only the published imprint with Draft Mode enabled in $root', async ({ render, root }) => {
  const component = await render({ params: Promise.resolve({ draft, commit, page: ['imprint'] }) })
  const stream = await renderToReadableStream(component)
  const html = await new Response(stream).text()

  expect(html).toContain(published)
  expect(html).not.toContain(unpublished)
  expect(html).toContain(`href="${root}"`)
  expect(html).toContain(`href="${root}/imprint"`)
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

it('provides an anchored unavailable inquiry state when there is no published clinic to preview', async () => {
  const page = await PersonalCopyPreview({ params: Promise.resolve({ draft, page: ['clinics'] }) })
  const html = await new Response(await renderToReadableStream(page)).text()

  expect(html).toContain('id="clinic-inquiry"')
  expect(html).toContain(unavailableInquiry)
  expect(html).not.toContain('<form')
})
