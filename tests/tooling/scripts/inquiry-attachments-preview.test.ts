import { request, type APIRequestContext } from '@playwright/test'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { runInquiryAttachmentPreview } from '../../../scripts/inquiry-attachments-preview'

const patientPath = '/api/patient/inquiries'
const clinicPath = '/api/dashboard/clinics/17/inquiries'
const foreignClinicPath = '/api/dashboard/clinics/29/inquiries'
const storageBase = 'https://storage.example.supabase.co/storage/v1/s3/synthetic-preview'
const clinicSession = 'synthetic-clinic-state'
const patientSession = 'synthetic-patient-state'
const foreignClinicSession = 'synthetic-foreign-clinic-state'
const originalRequest = 'Synthetic media migration #2523 attachment acceptance.'

beforeEach(() => {
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_STORAGE_BASE', storageBase)
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_INQUIRY_ID', '101')
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_CLINIC_ID', '17')
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_FOREIGN_CLINIC_ID', '29')
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_CLINIC_STATE', clinicSession)
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_PATIENT_STATE', patientSession)
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_FOREIGN_CLINIC_STATE', foreignClinicSession)
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_MAIL_MODE', undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function response(status: number, data?: unknown, headers: Record<string, string> = {}, bytes?: Buffer) {
  return {
    status: () => status,
    headers: () => ({ 'cache-control': 'private, no-store', ...headers }),
    json: async () => data,
    body: async () => bytes,
  }
}

function syntheticInquiry(options: { discardStatus?: number } = {}) {
  const calls: string[] = []
  const attachments = new Map<string, Buffer>()
  const bound = new Set<string>()
  const storageUrl = (draftId: string) =>
    storageBase +
    '/inquiry-communication/17/101/abcdefabcdefabcdefabcdef/draft/00000000-0000-4000-8000-000000000' +
    draftId +
    '?X-Amz-Signature=synthetic'

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL, init: RequestInit) => {
      const draftId = ['501', '502'].find((id) => url.href === storageUrl(id))
      if (!draftId) throw new Error('Unexpected Preview object target')
      if (init.method === 'OPTIONS') {
        return new Response(null, {
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'PUT',
            'access-control-allow-headers': 'Content-Type',
          },
        })
      }
      if (init.method !== 'PUT' || !Buffer.isBuffer(init.body)) throw new Error('Unexpected Preview object upload')
      calls.push('storage:put:' + draftId)
      attachments.set(draftId, init.body)
      return new Response(null, { headers: { 'access-control-allow-origin': '*' } })
    }),
  )

  vi.spyOn(request, 'newContext').mockImplementation(async (contextOptions) => {
    const actor =
      contextOptions?.storageState === clinicSession
        ? 'clinic'
        : contextOptions?.storageState === patientSession
          ? 'patient'
          : contextOptions?.storageState === foreignClinicSession
            ? 'foreign'
            : 'anonymous'
    const context = {
      dispose: async () => undefined,
      storageState: async () => ({
        cookies: [{ name: 'clinic_dashboard_csrf', domain: 'clinics.preview.findmydoc.eu', value: 'test-csrf-token' }],
      }),
      get: async (route: string) => {
        calls.push(actor + ':get:' + route)
        if (actor === 'foreign') return response(404)
        if (actor === 'anonymous') return response(401)
        if (route.endsWith('/detail?inquiryId=101')) {
          return response(200, {
            inquiry: {
              actions: { canReply: true },
              clinic: { id: '17' },
              originalRequest: actor === 'clinic' ? originalRequest : { message: originalRequest },
              revision: 1,
            },
          })
        }
        const id = new URLSearchParams(route.split('?')[1]).get('attachmentId') ?? ''
        const bytes = attachments.get(id)
        if (!bound.has(id) || !bytes) return response(404)
        return response(
          200,
          undefined,
          {
            'content-type': 'application/pdf',
            'content-disposition': route.includes('/preview')
              ? 'inline; filename="test.pdf"'
              : 'attachment; filename="test.pdf"',
          },
          bytes,
        )
      },
      post: async (route: string, { data }: { data: { mimeType?: string; sizeBytes?: number } }) => {
        calls.push(actor + ':post:' + route)
        const draftId = actor === 'clinic' ? '501' : '502'
        if (route.endsWith('/attachments/drafts')) {
          if (data.mimeType !== 'application/pdf' || data.sizeBytes !== 5_242_880) return response(400)
          return response(actor === 'clinic' ? 200 : 201, {
            draftId,
            upload: { method: 'PUT', url: storageUrl(draftId), headers: { 'content-type': 'application/pdf' } },
          })
        }
        if (route.endsWith('/finalize')) return response(200, { finalized: true })
        if (route.endsWith('/discard')) return response(options.discardStatus ?? 200)
        if (route.endsWith('/messages')) {
          bound.add(draftId)
          return response(200, {
            inquiry: {
              timeline: [
                {
                  attachment: {
                    id: draftId,
                    [actor === 'clinic' ? 'name' : 'fileName']: 'Synthetic attachment limit.pdf',
                    sizeBytes: 5_242_880,
                    mimeType: 'application/pdf',
                  },
                },
              ],
            },
          })
        }
        throw new Error('Unexpected Preview write')
      },
    }
    return context as unknown as APIRequestContext
  })
  return { calls, attachments }
}

it('checks and discards the Dashboard draft without a clinic reply and reads the bound patient attachment in both apps', async () => {
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_MAIL_MODE', 'no-clinic-reply')
  const fixture = syntheticInquiry()

  const result = await runInquiryAttachmentPreview(['--no-clinic-reply'])

  expect(result).toMatchObject({
    successful: true,
    report: { scope: 'partial', omitted: [{ check: 'clinic_reply', reason: 'can_queue_transactional_email' }] },
  })
  expect(fixture.attachments.get('501')?.byteLength).toBe(5_242_880)
  expect(fixture.attachments.get('502')?.byteLength).toBe(5_242_880)
  expect(fixture.calls).toContain('clinic:post:' + clinicPath + '/attachments/drafts/finalize')
  expect(fixture.calls).toContain('clinic:post:' + clinicPath + '/attachments/drafts/discard')
  expect(fixture.calls).toContain('foreign:get:' + foreignClinicPath + '/attachments/download?attachmentId=501')
  expect(fixture.calls).toContain('anonymous:get:' + patientPath + '/attachments/download?attachmentId=501')
  expect(fixture.calls).not.toContain('clinic:post:' + clinicPath + '/messages')
  expect(fixture.calls).toContain('patient:post:' + patientPath + '/messages')
  expect(fixture.calls).toContain('clinic:get:' + clinicPath + '/attachments/preview?attachmentId=502')
  expect(fixture.calls).toContain('foreign:get:' + foreignClinicPath + '/attachments/download?attachmentId=502')
  expect(fixture.calls).toContain('patient:get:' + patientPath + '/attachments/download?attachmentId=502')
})

it('keeps the Website protection credential off Dashboard and Storage requests', async () => {
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_PROTECTION', 'website-protection-test-value')
  syntheticInquiry()

  const result = await runInquiryAttachmentPreview(['--no-clinic-reply'])

  expect(result.successful).toBe(true)
  const contexts = vi.mocked(request.newContext).mock.calls.map(([options]) => options)
  expect(contexts).toHaveLength(4)
  const protectedContexts = contexts
    .map((options) => [options?.baseURL, options?.extraHTTPHeaders?.['x-vercel-protection-bypass']])
    .filter(([, header]) => header !== undefined)
  expect(protectedContexts).toEqual([
    ['https://preview.findmydoc.eu', 'website-protection-test-value'],
    ['https://preview.findmydoc.eu', 'website-protection-test-value'],
  ])
  const storageRequests = vi.mocked(fetch).mock.calls
  expect(storageRequests).toHaveLength(4)
  expect(storageRequests.every(([, options]) => !new Headers(options?.headers).has('x-vercel-protection-bypass'))).toBe(
    true,
  )
})

it.each([
  { args: [], marker: 'no-clinic-reply' },
  { args: ['--no-clinic-reply', '--unexpected'], marker: 'no-clinic-reply' },
  { args: ['--no-clinic-reply'], marker: 'unknown' },
  { args: ['--unknown'], marker: undefined },
])('fails closed before any HTTP for an incompatible mail mode and invocation', async ({ args, marker }) => {
  vi.stubEnv('INQUIRY_ATTACHMENT_PREVIEW_MAIL_MODE', marker)
  const fixture = syntheticInquiry()

  const result = await runInquiryAttachmentPreview(args)

  expect(result).toMatchObject({
    successful: false,
    report: { checks: [{ check: 'preview_configuration', outcome: 'failed' }] },
  })
  expect(request.newContext).not.toHaveBeenCalled()
  expect(fixture.calls).toEqual([])
})

it('stops the partial rehearsal when the Dashboard draft could not be discarded', async () => {
  const fixture = syntheticInquiry({ discardStatus: 503 })

  const result = await runInquiryAttachmentPreview(['--no-clinic-reply'])

  expect(result.successful).toBe(false)
  expect(result.report.checks).toContainEqual(
    expect.objectContaining({ check: 'dashboard_discards_unbound_test_draft', outcome: 'failed' }),
  )
  expect(fixture.calls).not.toContain('patient:post:' + patientPath + '/attachments/drafts')
})

it('keeps the existing full run and its report format when no partial restriction is requested', async () => {
  const fixture = syntheticInquiry()

  const result = await runInquiryAttachmentPreview()

  expect(result.successful).toBe(true)
  expect(Object.keys(result.report)).toEqual(['suite', 'checks'])
  expect(fixture.calls).toContain('clinic:post:' + clinicPath + '/messages')
  expect(fixture.calls).toContain('patient:post:' + patientPath + '/messages')
})
