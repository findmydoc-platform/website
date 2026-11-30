import {
  isSameOriginContactRequest,
  PublicContactBodyTooLargeError,
  PublicContactInvalidBodyError,
  readPublicContactRequest,
} from '@/features/contactRequests/publicContactHttp'
import { publicContactSlug, readPublicContactSubmission } from '@/features/contactRequests/publicContactSubmission'
import { submitPublicContact } from '@/features/contactRequests/submitPublicContact'
import { getForm } from '@/utilities/getForm'
import { getServerLogger } from '@/utilities/logging/serverLogger'
import { createScopedLogger, getRequestLogContext, toLoggedError } from '@/utilities/logging/shared'
import { FormSubmissionError, submitFormData } from '@/utilities/submitForm'
import { postHogServerConsent, postHogServerEvents, resolveAnonymousPostHogActor } from '@/posthog/api'
import { NextRequest, NextResponse } from 'next/server'

type FormBridgePayload = Record<string, unknown>

type CaptureFormBridgeEventInput = {
  request: NextRequest
  result: unknown
  slug: string
  values: FormBridgePayload
}

const FORM_BRIDGE_EVENT_CONTEXTS = {
  clinic_partner_landing: {
    formSlug: 'public-contact',
    pagePath: '/partners/clinics',
    sourceRoute: 'clinic_partners',
  },
  clinic_profile_inquiry: {
    formSlug: 'public-contact',
    sourceRoute: 'clinic_detail',
  },
} as const
const INTERNAL_FORM_BRIDGE_FIELDS = [
  '$session_id',
  'contact_mode',
  'distinct_id',
  'form_context',
  'page_path',
  'session_id',
  'source_route',
] as const
const internalFormBridgeFieldSet = new Set<string>(INTERNAL_FORM_BRIDGE_FIELDS)

type FormBridgeEventContext = keyof typeof FORM_BRIDGE_EVENT_CONTEXTS

const readStringField = (values: FormBridgePayload, field: string): string | undefined => {
  const value = values[field]
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value !== 'string') return undefined

  const normalized = value.trim()
  return normalized || undefined
}

const readFormBridgeEventContext = (values: FormBridgePayload): FormBridgeEventContext | undefined => {
  const value = readStringField(values, 'form_context')
  if (value === 'clinic_partner_landing' || value === 'clinic_profile_inquiry') return value

  return undefined
}

const hasStringField = (values: FormBridgePayload, field: string): boolean =>
  readStringField(values, field) !== undefined

const readSubmissionId = (result: unknown): string | undefined => {
  if (typeof result !== 'object' || result === null) return undefined

  const id = (result as { id?: unknown }).id
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
  if (typeof id === 'string' && id.trim()) return id.trim()

  return undefined
}

const readSameOriginRefererPath = (request: NextRequest): string | undefined => {
  const referer = request.headers.get('referer')
  if (!referer) return undefined

  try {
    const requestUrl = new URL(request.url)
    const refererUrl = new URL(referer)
    if (refererUrl.origin !== requestUrl.origin) return undefined

    return refererUrl.pathname
  } catch {
    return undefined
  }
}

const hasExpectedRefererPath = (request: NextRequest, expectedPath: string): boolean =>
  readSameOriginRefererPath(request) === expectedPath

const stripInternalFormBridgeFields = (values: FormBridgePayload): FormBridgePayload =>
  Object.fromEntries(Object.entries(values).filter(([field]) => !internalFormBridgeFieldSet.has(field)))

const readConfiguredHostname = (value: string | undefined): string | undefined => {
  if (!value) return undefined

  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`)
    return url.hostname.toLowerCase()
  } catch {
    return undefined
  }
}

const isTrustedInternalRequestOrigin = (url: URL): boolean => {
  const hostname = url.hostname.toLowerCase()
  if (hostname === 'localhost' || hostname === 'findmydoc.eu' || hostname.endsWith('.findmydoc.eu')) return true

  return [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
    .map(readConfiguredHostname)
    .some((configuredHostname) => configuredHostname === hostname)
}

const getInternalRequestContext = (request: NextRequest) => {
  if (!isTrustedInternalRequestOrigin(request.nextUrl)) return null

  const authorization = request.headers.get('authorization')
  const cookie = request.headers.get('cookie')
  // Vercel injects this Website invocation's identity, independently of the caller's trusted-source token.
  const deploymentToken = request.headers.get('x-vercel-oidc-token')
  return {
    headers: {
      ...(authorization ? { authorization } : {}),
      ...(cookie ? { cookie } : {}),
      ...(deploymentToken ? { 'x-vercel-trusted-oidc-idp-token': deploymentToken } : {}),
    },
    origin: request.nextUrl.origin,
  }
}

const captureFormBridgePostHogEvent = async ({
  request,
  result,
  slug,
  values,
}: CaptureFormBridgeEventInput): Promise<void> => {
  const formContext = readFormBridgeEventContext(values)
  const submissionId = readSubmissionId(result)

  if (formContext === 'clinic_partner_landing') {
    const context = FORM_BRIDGE_EVENT_CONTEXTS.clinic_partner_landing
    if (slug !== context.formSlug) return
    if (!hasExpectedRefererPath(request, context.pagePath)) return

    const analyticsConsent = await postHogServerConsent.resolveAnalyticsConsent({ headers: request.headers })
    if (!analyticsConsent.isAllowed) return

    const actor = resolveAnonymousPostHogActor({
      fallbackAnonymousId: submissionId ? `form_submission:${submissionId}` : `form_bridge:${slug}`,
      headers: request.headers,
    })

    await postHogServerEvents.clinicOnboardingInterestCreated({
      actor,
      analyticsConsent,
      flush: true,
      properties: {
        form_slug: slug,
        has_message: hasStringField(values, 'message'),
        page_path: context.pagePath,
        source_route: context.sourceRoute,
        submission_id: submissionId,
      },
    })
  }
}

/**
 * Slug-based bridge for marketing/contact forms.
 * Uses a non-conflicting API namespace so Payload's native /api/forms/:id routes remain untouched.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const logger = createScopedLogger(await getServerLogger(), {
    scope: 'api.formBridge',
    ...getRequestLogContext({ headers: request.headers, request }),
  })

  const { slug } = await params
  const isPublicContact = slug.trim() === publicContactSlug

  try {
    const requestContext = getInternalRequestContext(request)
    if (!requestContext) {
      return NextResponse.json({ error: 'Invalid request origin' }, { status: 400 })
    }

    if (isPublicContact) {
      if (request.nextUrl.pathname !== `/api/form-bridge/${publicContactSlug}` || slug !== publicContactSlug) {
        return NextResponse.json({ error: 'Form not found' }, { status: 404 })
      }
      if (!isSameOriginContactRequest(request.headers, request.nextUrl.origin))
        return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 })
      const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (mediaType !== 'application/json')
        return NextResponse.json({ error: 'Unsupported media type' }, { status: 415 })
    }

    const formData: unknown = await (isPublicContact ? readPublicContactRequest(request) : request.json())
    const isObjectPayload = typeof formData === 'object' && formData !== null && !Array.isArray(formData)

    if (!isObjectPayload) {
      return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 })
    }

    const values = stripInternalFormBridgeFields(formData as FormBridgePayload)
    let result: unknown
    if (isPublicContact) {
      const submission = readPublicContactSubmission(Object.entries(values).map(([field, value]) => ({ field, value })))
      if (!submission) return NextResponse.json({ error: 'Invalid public contact submission' }, { status: 400 })
      result = await submitPublicContact(submission.submissionData)
      if (!result) return NextResponse.json({ error: 'Form not found' }, { status: 404 })
    } else {
      const form = await getForm(slug, requestContext)
      if (!form) return NextResponse.json({ error: 'Form not found' }, { status: 404 })
      result = await submitFormData({
        formId: String(form.id),
        requestContext,
        values,
      })
    }

    // The submission and its email operation may already be committed when analytics fails.
    await captureFormBridgePostHogEvent({
      request,
      result,
      slug,
      values: formData as FormBridgePayload,
    }).catch(() => logger.warn({ event: 'api.formBridge.analytics.failed' }, 'Form submission analytics failed'))

    return NextResponse.json({
      success: true,
      message: 'Form submitted successfully',
      data: isPublicContact ? { id: readSubmissionId(result) } : result,
    })
  } catch (error: unknown) {
    if (isPublicContact) {
      if (error instanceof PublicContactBodyTooLargeError)
        return NextResponse.json({ error: 'Request body too large' }, { status: 413 })
      if (error instanceof PublicContactInvalidBodyError)
        return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 })
      const status = error instanceof FormSubmissionError ? error.status : 500
      logger.warn({ event: 'api.formBridge.publicContact.failed', status }, 'Public contact submission failed')
      return NextResponse.json({ error: 'Public contact submission failed' }, { status })
    }
    logger.error(
      {
        err: toLoggedError(error),
        event: 'api.formBridge.submit.failed',
      },
      'Form submission failed',
    )
    const msg = error instanceof Error ? error.message : String(error)
    const status = error instanceof FormSubmissionError ? error.status : 500
    return NextResponse.json({ error: msg || 'Form submission failed' }, { status })
  }
}
