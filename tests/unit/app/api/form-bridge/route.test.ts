import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const postHogMocks = vi.hoisted(() => ({
  analyticsConsent: { isAllowed: true },
  actor: {
    distinctId: 'form-submission:submission-1',
    isAuthenticated: false,
    personProperties: {
      is_authenticated: 'false',
      user_type: 'anonymous',
    },
    userType: 'anonymous',
  },
  clinicOnboardingInterestCreated: vi.fn(),
  resolveAnonymousPostHogActor: vi.fn(),
  resolveAnalyticsConsent: vi.fn(),
}))

vi.mock('@/features/contactRequests/submitPublicContact', () => ({ submitPublicContact: vi.fn() }))

vi.mock('@/utilities/getForm', () => ({
  getForm: vi.fn(),
}))

vi.mock('@/utilities/logging/serverLogger', () => ({
  getServerLogger: vi.fn().mockResolvedValue({
    debug: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
    info: vi.fn(),
    level: 'info',
    trace: vi.fn(),
    warn: vi.fn(),
  }),
}))

vi.mock('@/utilities/submitForm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utilities/submitForm')>()

  return {
    ...actual,
    submitFormData: vi.fn(),
  }
})

vi.mock('@/posthog/api', () => ({
  postHogServerConsent: {
    resolveAnalyticsConsent: postHogMocks.resolveAnalyticsConsent,
  },
  postHogServerEvents: {
    clinicOnboardingInterestCreated: postHogMocks.clinicOnboardingInterestCreated,
  },
  resolveAnonymousPostHogActor: postHogMocks.resolveAnonymousPostHogActor,
}))

import { POST } from '@/app/api/form-bridge/[slug]/route'
import { submitPublicContact } from '@/features/contactRequests/submitPublicContact'
import { getForm } from '@/utilities/getForm'
import { getServerLogger } from '@/utilities/logging/serverLogger'
import { FormSubmissionError, submitFormData } from '@/utilities/submitForm'

const mockedSubmitPublicContact = vi.mocked(submitPublicContact)
const mockedGetForm = vi.mocked(getForm)
const mockedSubmitFormData = vi.mocked(submitFormData)

const makeRequest = (
  body: unknown,
  refererPath?: string,
  requestHeaders: Record<string, string> = {},
  requestUrl = 'http://localhost/api/form-bridge/contact',
) =>
  new NextRequest(requestUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(refererPath ? { referer: `${new URL(requestUrl).origin}${refererPath}` } : {}),
      ...requestHeaders,
    },
    body: JSON.stringify(body),
  })

const makePublicContactRequest = (body: unknown, refererPath?: string, headers?: Record<string, string>) =>
  makeRequest(body, refererPath, headers, 'http://localhost/api/form-bridge/public-contact')

describe('POST /api/form-bridge/[slug]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    postHogMocks.resolveAnonymousPostHogActor.mockReturnValue(postHogMocks.actor)
    postHogMocks.resolveAnalyticsConsent.mockResolvedValue(postHogMocks.analyticsConsent)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns 400 for invalid request payload', async () => {
    const response = await POST(makeRequest(['invalid']), { params: Promise.resolve({ slug: 'contact' }) })
    const json = await response.json()

    expect(response.status).toBe(400)
    expect(json.error).toMatch(/\S/)
    expect(mockedGetForm).not.toHaveBeenCalled()
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it.each([
    ['foreign browser origin', { Origin: 'https://outside.example.test' }, { message: 'Test message' }, 403],
    ['unbounded request', {}, { message: 'ä'.repeat(17_000) }, 413],
  ] as const)('rejects a public contact %s before looking up the form', async (_, headers, body, status) => {
    const response = await POST(makePublicContactRequest(body, undefined, headers), {
      params: Promise.resolve({ slug: 'public-contact' }),
    })
    expect(response.status).toBe(status)
    expect(mockedGetForm).not.toHaveBeenCalled()
    expect(mockedSubmitFormData).not.toHaveBeenCalled()
    expect(mockedSubmitPublicContact).not.toHaveBeenCalled()
  })

  it.each([123, { text: 'test' }])('rejects non-text visitor input before the native form API', async (message) => {
    const response = await POST(
      makePublicContactRequest({ email: 'visitor@example.test', name: 'Test Visitor', message }),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )
    expect(response.status).toBe(400)
    expect(mockedGetForm).not.toHaveBeenCalled()
    expect(mockedSubmitFormData).not.toHaveBeenCalled()
    expect(mockedSubmitPublicContact).not.toHaveBeenCalled()
  })

  it.each([
    [' public-contact ', '%20public-contact%20'],
    ['public-contact', '%70ublic-contact'],
  ])('rejects noncanonical public contact targets before persisting', async (slug, path) => {
    const response = await POST(
      makeRequest(
        { email: 'visitor@example.test', name: 'Test Visitor', message: 'Synthetic message' },
        undefined,
        {},
        `http://localhost/api/form-bridge/${path}`,
      ),
      { params: Promise.resolve({ slug }) },
    )
    expect(response.status).toBe(404)
    expect(mockedGetForm).not.toHaveBeenCalled()
    expect(mockedSubmitPublicContact).not.toHaveBeenCalled()
  })

  it('does not reflect storage error details from a public contact submission', async () => {
    const privateMessage = 'A synthetic message that can appear in storage errors'
    mockedSubmitPublicContact.mockRejectedValueOnce(new FormSubmissionError(privateMessage, 503))

    const response = await POST(
      makePublicContactRequest({ email: 'visitor@example.test', name: 'Test Visitor', message: privateMessage }),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )
    expect(response.status).toBe(503)
    expect(await response.text()).not.toContain(privateMessage)
    const logger = await getServerLogger()
    expect(logger.warn).toHaveBeenCalledOnce()
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain(privateMessage)
    expect(logger.error).not.toHaveBeenCalled()
  })

  it('returns 404 when the form does not exist', async () => {
    mockedGetForm.mockResolvedValueOnce(null)

    const response = await POST(makeRequest({ name: 'Jane' }), { params: Promise.resolve({ slug: 'missing' }) })
    const json = await response.json()

    expect(response.status).toBe(404)
    expect(json.error).toMatch(/\S/)
  })

  it('returns the upstream form submission status instead of 500', async () => {
    mockedGetForm.mockResolvedValueOnce({ id: 'form-123' } as unknown as Awaited<ReturnType<typeof getForm>>)
    mockedSubmitFormData.mockRejectedValueOnce(new FormSubmissionError('Synthetic validation response 262', 422))

    const response = await POST(makeRequest({ email: 'invalid' }), { params: Promise.resolve({ slug: 'contact' }) })
    const json = await response.json()

    expect(response.status).toBe(422)
    expect(json.error).toBe('Synthetic validation response 262')
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('returns 200 when submission succeeds', async () => {
    mockedGetForm.mockResolvedValueOnce({ id: 'form-123' } as unknown as Awaited<ReturnType<typeof getForm>>)
    mockedSubmitFormData.mockResolvedValueOnce({ id: 'submission-1' })

    const response = await POST(makeRequest({ email: 'jane@example.com' }), {
      params: Promise.resolve({ slug: 'contact' }),
    })
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual({
      success: true,
      message: expect.stringMatching(/\S/),
      data: { id: 'submission-1' },
    })
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('prepares current invocation access and same-origin application authentication for internal calls', async () => {
    vi.stubEnv('VERCEL_URL', 'generated-preview.vercel.app')
    mockedGetForm.mockResolvedValueOnce({ id: 'form-123' } as unknown as Awaited<ReturnType<typeof getForm>>)
    mockedSubmitFormData.mockResolvedValueOnce({ id: 'submission-auth' })

    const response = await POST(
      makeRequest(
        { email: 'jane@example.com' },
        undefined,
        {
          Authorization: 'Bearer verified-token',
          Cookie: 'sb-project-auth-token=verified-session',
          'X-Do-Not-Forward': 'private-context',
          'x-vercel-oidc-token': 'website-current-invocation',
          'x-vercel-trusted-oidc-idp-token': 'foreign-caller-identity',
        },
        'https://generated-preview.vercel.app/api/form-bridge/contact',
      ),
      { params: Promise.resolve({ slug: 'contact' }) },
    )

    const requestContext = {
      origin: 'https://generated-preview.vercel.app',
      headers: {
        authorization: 'Bearer verified-token',
        cookie: 'sb-project-auth-token=verified-session',
        'x-vercel-trusted-oidc-idp-token': 'website-current-invocation',
      },
    }
    expect(response.status).toBe(200)
    expect(mockedGetForm).toHaveBeenCalledWith('contact', requestContext)
    expect(mockedSubmitFormData).toHaveBeenCalledWith({
      formId: 'form-123',
      requestContext,
      values: { email: 'jane@example.com' },
    })
  })

  it('rejects credential forwarding from an untrusted request origin', async () => {
    const response = await POST(
      makeRequest(
        { email: 'jane@example.com' },
        undefined,
        {
          Authorization: 'Bearer verified-token',
          Cookie: 'sb-project-auth-token=verified-session',
        },
        'https://untrusted.example/api/form-bridge/contact',
      ),
      { params: Promise.resolve({ slug: 'contact' }) },
    )

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toEqual({ error: 'Invalid request origin' })
    expect(mockedGetForm).not.toHaveBeenCalled()
    expect(mockedSubmitFormData).not.toHaveBeenCalled()
    expect(mockedSubmitPublicContact).not.toHaveBeenCalled()
  })

  it('strips and discards clinic session correlation because generic forms do not create inquiries', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 1 })

    const response = await POST(
      makePublicContactRequest(
        {
          clinic_id: '42',
          clinic_slug: 'berlin-health-clinic',
          doctor_id: 'doctor-1',
          email: 'jane@example.com',
          form_context: 'clinic_profile_inquiry',
          message: 'I need help with treatment details.',
          name: 'Jane Doe',
          phone_number: '+49 30 123',
          preferred_date: '2026-06-01',
          preferred_time: '10:00',
          treatment_id: 'treatment-1',
          session_id: 'session_42',
          distinct_id: 'browser-identity',
        },
        '/clinics/berlin-health-clinic',
      ),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.resolveAnonymousPostHogActor).not.toHaveBeenCalled()
    expect(mockedSubmitPublicContact).toHaveBeenCalledWith(
      expect.not.arrayContaining([expect.objectContaining({ field: 'session_id' })]),
    )
    expect(mockedSubmitPublicContact).toHaveBeenCalledWith(
      expect.not.arrayContaining([expect.objectContaining({ field: 'distinct_id' })]),
    )
    expect(mockedSubmitFormData).not.toHaveBeenCalled()
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('tracks a privacy-safe clinic onboarding event after a partner form submission succeeds', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 2 })

    const response = await POST(
      makePublicContactRequest(
        {
          contact_mode: 'full',
          email: 'clinic@example.com',
          form_context: 'clinic_partner_landing',
          message: 'We want to list our clinic.',
          name: 'Clinic Owner',
          page_path: '/partners/alice@example.com',
          source_route: 'clinic_detail',
        },
        '/partners/clinics',
      ),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(mockedSubmitPublicContact).toHaveBeenCalledWith([
      { field: 'email', value: 'clinic@example.com' },
      { field: 'message', value: 'We want to list our clinic.' },
      { field: 'name', value: 'Clinic Owner' },
    ])
    expect(mockedGetForm).not.toHaveBeenCalled()
    expect(mockedSubmitFormData).not.toHaveBeenCalled()
    expect(postHogMocks.clinicOnboardingInterestCreated).toHaveBeenCalledWith({
      actor: postHogMocks.actor,
      analyticsConsent: postHogMocks.analyticsConsent,
      flush: true,
      properties: {
        form_slug: 'public-contact',
        has_message: true,
        page_path: '/partners/clinics',
        source_route: 'clinic_partners',
        submission_id: '2',
      },
    })
  })

  it('does not track form bridge events when client-provided tracking identifiers are unsafe', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 3 })

    const response = await POST(
      makePublicContactRequest({
        clinic_id: 'alice@example.com',
        clinic_slug: '+49 30 123',
        email: 'jane@example.com',
        form_context: 'clinic_profile_inquiry',
        message: 'I need help with treatment details.',
        name: 'Jane Doe',
        phone_number: '+49 30 123',
      }),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('does not track form bridge events from legacy source_route without form_context', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 4 })

    const response = await POST(
      makePublicContactRequest({
        clinic_id: '42',
        clinic_slug: 'berlin-health-clinic',
        email: 'clinic@example.com',
        message: 'We want to list our clinic.',
        name: 'Clinic Owner',
        source_route: 'clinic_detail',
      }),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('does not track form bridge events when form_context is unknown', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 5 })

    const response = await POST(
      makePublicContactRequest({
        email: 'clinic@example.com',
        form_context: 'unknown_context',
        message: 'We want to list our clinic.',
        name: 'Clinic Owner',
      }),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('does not track form bridge events when form_context is not allowed for the slug', async () => {
    mockedGetForm.mockResolvedValueOnce({ id: 'form-123' } as unknown as Awaited<ReturnType<typeof getForm>>)
    mockedSubmitFormData.mockResolvedValueOnce({ id: 'submission-6' })

    const response = await POST(
      makeRequest({
        email: 'clinic@example.com',
        form_context: 'clinic_partner_landing',
        message: 'We want to list our clinic.',
        name: 'Clinic Owner',
      }),
      {
        params: Promise.resolve({ slug: 'general-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('does not track partner form events without the expected same-origin referer path', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 7 })

    const response = await POST(
      makePublicContactRequest(
        {
          email: 'clinic@example.com',
          form_context: 'clinic_partner_landing',
          message: 'We want to list our clinic.',
          name: 'Clinic Owner',
        },
        '/contact',
      ),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.resolveAnalyticsConsent).not.toHaveBeenCalled()
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('does not track clinic inquiry events without the matching clinic detail referer path', async () => {
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 8 })

    const response = await POST(
      makePublicContactRequest(
        {
          clinic_id: '42',
          clinic_slug: 'berlin-health-clinic',
          email: 'jane@example.com',
          form_context: 'clinic_profile_inquiry',
          message: 'I need help with treatment details.',
          name: 'Jane Doe',
        },
        '/clinics/other-clinic',
      ),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.resolveAnalyticsConsent).not.toHaveBeenCalled()
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })

  it('does not track form bridge events when PostHog analytics consent is missing', async () => {
    postHogMocks.resolveAnalyticsConsent.mockResolvedValueOnce({ isAllowed: false })
    mockedSubmitPublicContact.mockResolvedValueOnce({ id: 9 })

    const response = await POST(
      makePublicContactRequest(
        {
          clinic_id: '42',
          clinic_slug: 'berlin-health-clinic',
          email: 'jane@example.com',
          form_context: 'clinic_profile_inquiry',
          message: 'I need help with treatment details.',
          name: 'Jane Doe',
          phone_number: '+49 30 123',
        },
        '/clinics/berlin-health-clinic',
      ),
      {
        params: Promise.resolve({ slug: 'public-contact' }),
      },
    )

    expect(response.status).toBe(200)
    expect(postHogMocks.resolveAnonymousPostHogActor).not.toHaveBeenCalled()
    expect(postHogMocks.clinicOnboardingInterestCreated).not.toHaveBeenCalled()
  })
})
