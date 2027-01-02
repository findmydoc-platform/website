import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import noUiFetch from '../../../scripts/eslint/no-ui-fetch.mjs'

const rule = 'findmydoc/no-ui-fetch'
const eslint = new ESLint({
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  ruleFilter: ({ ruleId }) => ruleId === rule,
})

async function lint(code: string, filePath = 'src/components/organisms/ClinicProfile/ClinicProfile.tsx') {
  const [result] = await eslint.lintText(code, { filePath })
  assert(result, `ESLint returned no result for ${filePath}`)
  return result.messages
}

describe(rule, () => {
  it('uses the previous alias until the replacement finishes evaluating', async () => {
    const code = 'let send = fetch;\nsend = choose(await send(url));\nsend(url)'
    expect(await lint(code)).toMatchObject([{ ruleId: rule, line: 2, column: 21 }])
  })

  it.each([
    'fetch(url)',
    'window.fetch(url)',
    'globalThis?.["fetch"]?.(url)',
    'const key = "fetch"; self[key](url)',
    'const request = fetch; const send = request; send(url)',
    'type send = unknown; const send = fetch; send(url)',
    'import type { window } from "types"; window.fetch(url)',
    'const browser = globalThis; const { fetch: send } = browser; send(url)',
    'const { "fetch": send } = window; send(url)',
    'const key = "fetch"; let send; ({ [key]: send } = window); send(url)',
    'let send; send = globalThis.fetch; send(url)',
    'let { fetch: send } = window; send(url); send = adapter',
    'let send; ({ fetch: send } = window); send(url); send = adapter',
    'let { fetch: send = adapter } = globalThis; send(url); send = adapter',
    'let send = fetch; send(url); send = adapter; send(url)',
    'let send = adapter; send = fetch; send(url); send = adapter',
    'let send = fetch; const request = send; send = adapter; request(url)',
    'const { window: { fetch: send } } = globalThis; send(url)',
    'const { fetch: send = adapter } = globalThis; send(url)',
    'let send; ({ fetch: send = adapter } = globalThis); send(url)',
    'const { window: { fetch: send } = adapter } = globalThis; send(url)',
    '(fetch as typeof fetch)(url)',
    'const send = window.fetch.bind(window); send(url)',
    'fetch.call(window, url)',
  ])('rejects a UI network call in %s', async (code) => {
    expect(await lint(code)).toMatchObject([{ ruleId: rule, severity: 2, message: noUiFetch.meta.messages.fetch }])
  })

  it.each([
    'function load(fetch: Loader) { return fetch(url) }',
    'function load(fetch: Loader) { { type fetch = string; fetch(url) } }',
    'function load(window: Adapter) { { interface window {} window.fetch(url) } }',
    'function load(window: Adapter) { return window.fetch(url) }',
    'import { fetch } from "library"; fetch(url)',
    'client.fetch(url)',
    'const { fetch: send } = adapter; send(url)',
    'const { fetch: send = fallback } = adapter; send(url)',
    'const { adapter: { fetch: send } } = globalThis; send(url)',
    'const request = fetch; function load(request: Loader) { return request(url) }',
    'sendWithAdapter(url, fetch); const send = globalThis.fetch; sendWithAdapter(url, send)',
    'const load = (send: typeof fetch = fetch) => send(url)',
    'let send = fetch; send = adapter; send(url)',
    'let send = adapter; send(url); send = fetch',
    'let send = adapter; if (ready) send = fetch; send(url)',
    'let send = fetch; const later = () => send(url); send = adapter; later()',
    'const send = fetch.bind(window); sendWithAdapter(url, send)',
  ])('allows unrelated calls or dependency injection in %s', async (code) => {
    expect(await lint(code)).toEqual([])
  })

  it.each([
    'src/components/atoms/Button/Button.tsx',
    'src/features/favorites/useFavoriteClinic.ts',
    'src/features/clinicDetail/components/ClinicInquiry.tsx',
    'src/features/clinicDetail/hooks/useInquiry.ts',
    'src/utilities/use-prefers-reduced-motion.ts',
    'src/app/(frontend)/listing-comparison/useListingComparisonUrlState.ts',
  ])('enforces the rule in UI components and hooks at %s', async (filePath) => {
    expect(await lint('fetch(url)', filePath)).toMatchObject([{ ruleId: rule }])
  })

  it('enforces the rule in the shared patient registration form content', async () => {
    const filePath = 'src/features/patientRegistration/components/PatientRegistrationFormContent.tsx'
    const source = await readFile(filePath, 'utf8')

    expect(await lint(`${source}\nfetch(url)`, filePath)).toMatchObject([{ ruleId: rule }])
  })

  it.each([
    'src/features/inquiryPreparations/InquiryPreparationHandoff.client.tsx',
    'src/dashboard/adminDashboard/SeedingCardAdapter.client.tsx',
    'src/app/(frontend)/auth/confirm/ConfirmTokenHashForm.tsx',
    'src/app/(payload)/components/ClinicGroupMovement/index.tsx',
  ])('enforces the rule at client component entry points in %s', async (filePath) => {
    expect(await lint('"use client"; fetch(url)', filePath)).toMatchObject([{ ruleId: rule }])
  })

  it.each([
    'src/features/contactRequests/formBridgeBrowserGateway.client.ts',
    'src/features/favorites/browserGateway.ts',
    'src/dashboard/adminDashboard/browser/Transport.tsx',
    'src/app/(payload)/components/ClinicGroupMovement/submitGroupMovement.ts',
    'src/features/clinicDetail/server/Load.tsx',
    'src/components/templates/ClinicProfileComplete/Load.server.tsx',
    'src/components/organisms/ClinicProfile/ClinicProfile.stories.tsx',
    'src/features/favorites/useFavoriteClinic.test.ts',
    'src/components/atoms/generated/Button.tsx',
    'src/app/(payload)/api/dashboard/route.ts',
  ])('allows calls outside the UI scope in %s', async (filePath) => {
    expect(await lint('"use client"; fetch(url)', filePath)).toEqual([])
  })

  it.each([
    'src/app/(frontend)/clinics/page.tsx',
    'src/app/(payload)/components/AdminOverview.tsx',
    'src/dashboard/adminDashboard/DeveloperSeedingWidget.tsx',
    'src/features/transactionalEmail/preparation.tsx',
    'src/hooks/media/prepareUploadFilename.ts',
  ])('allows server calls in %s', async (filePath) => {
    expect(await lint('fetch(url)', filePath)).toEqual([])
  })
})
