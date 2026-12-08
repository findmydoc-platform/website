// Run with Next Preview aliases pinned and authentication state files for synthetic actors.
// Invoke with `node --import tsx scripts/inquiry-attachments-preview.ts`.
// Add --no-clinic-reply to run the partial rehearsal without queuing a clinic message email.
import { createHash, randomUUID } from 'node:crypto'
import { request, type APIRequestContext, type APIResponse } from '@playwright/test'
import { z } from 'zod'

import { createInquiryAttachmentLimitPdf } from '../tests/fixtures/inquiryAttachmentPdf'

const websiteOrigin = 'https://preview.findmydoc.eu'
const dashboardOrigin = 'https://clinics.preview.findmydoc.eu'
const syntheticRequest = 'Synthetic media migration #2523 attachment acceptance.'
const fileName = 'Synthetic attachment limit.pdf'
const sizeBytes = 5_242_880
const mimeType = 'application/pdf'
const patientPath = '/api/patient/inquiries'
const draftSchema = z.object({
  draftId: z.string().regex(/^\d+$/u),
  upload: z.object({ headers: z.record(z.string(), z.string()), method: z.literal('PUT'), url: z.string().url() }),
})
const attachmentProjection = z
  .object({ id: z.string(), mimeType: z.literal(mimeType), sizeBytes: z.literal(sizeBytes) })
  .strict()
const patientDetail = z.object({
  inquiry: z.object({
    actions: z.object({ canReply: z.literal(true) }),
    clinic: z.object({ id: z.string() }),
    originalRequest: z.object({ message: z.literal(syntheticRequest) }),
    revision: z.number().int().nonnegative(),
  }),
})
const dashboardDetail = z.object({
  inquiry: z.object({
    actions: z.object({ canReply: z.literal(true) }),
    originalRequest: z.literal(syntheticRequest),
    revision: z.number().int().nonnegative(),
  }),
})

class CheckFailure extends Error {}

const required = (name: string) => {
  const value = process.env[name]?.trim()
  if (!value) throw new CheckFailure(`Missing ${name}.`)
  return value
}

const fixtureId = (name: string) => {
  const id = required(name)
  if (!/^\d+$/u.test(id)) throw new CheckFailure(`Invalid ${name}.`)
  return id
}

function check(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new CheckFailure(detail)
}

function expectStatus(response: APIResponse, ...allowed: number[]) {
  check(allowed.includes(response.status()), `Unexpected HTTP ${response.status()}.`)
}

function expectPrivateResponse(response: APIResponse) {
  const headers = response.headers()
  const cacheControl = headers['cache-control']
    ?.toLowerCase()
    .split(',')
    .map((part) => part.trim())
  check(cacheControl?.includes('private') && cacheControl.includes('no-store'), 'Expected private, no-store.')
  check(!headers.location && !headers['content-location'] && !headers.link, 'Unexpected redirect or link header.')
}

function client(origin: string, storageState?: string) {
  const protection = process.env.INQUIRY_ATTACHMENT_PREVIEW_PROTECTION
  return request.newContext({
    baseURL: origin,
    extraHTTPHeaders: protection && origin === websiteOrigin ? { 'x-vercel-protection-bypass': protection } : undefined,
    maxRedirects: 0,
    storageState,
    timeout: 15_000,
  })
}

async function post(context: APIRequestContext, path: string, data: object, dashboard = false) {
  if (!dashboard) return context.post(path, { data, headers: { origin: websiteOrigin } })
  const { cookies } = await context.storageState()
  const csrf = cookies.find(
    ({ name, domain }) => name === 'clinic_dashboard_csrf' && domain === new URL(dashboardOrigin).hostname,
  )
  check(csrf, 'Missing the synthetic Dashboard session CSRF cookie.')
  return context.post(path, { data, headers: { origin: dashboardOrigin, 'x-csrf-token': csrf.value } })
}

function allowedByCors(headers: Headers, origin: string) {
  const allowed = headers.get('access-control-allow-origin')
  return allowed === '*' || allowed === origin
}

function registeredStageUploadOrigins(base: URL) {
  const projectRef = process.env.INQUIRY_ATTACHMENT_PREVIEW_STORAGE_PROJECT_REF
  if (projectRef === undefined) return undefined

  check(/^[a-z0-9]{20}$/u.test(projectRef), 'Invalid registered Stage Supabase project reference.')
  const project = `https://${projectRef}.supabase.co`
  const storage = `https://${projectRef}.storage.supabase.co`
  check(
    base.origin === project || base.origin === storage,
    'Expected the bucket of the registered Stage Supabase project.',
  )
  return { project, storage }
}

function storageDraftUrl(
  rawUrl: string,
  base: URL,
  stageOrigins: ReturnType<typeof registeredStageUploadOrigins>,
  clinicId: string,
  inquiryId: string,
) {
  const signedUrl = new URL(rawUrl)
  const stageOrigin =
    signedUrl.origin === stageOrigins?.project
      ? 'supabase_project_origin'
      : signedUrl.origin === stageOrigins?.storage
        ? 'supabase_storage_origin'
        : undefined
  check(
    signedUrl.protocol === 'https:' &&
      (signedUrl.origin === base.origin || stageOrigin !== undefined) &&
      !signedUrl.username &&
      !signedUrl.password,
    'Unexpected upload origin.',
  )
  const draftPrefix = `${base.pathname.replace(/\/$/u, '')}/inquiry-communication/${clinicId}/${inquiryId}/`
  const suffix = signedUrl.pathname.slice(draftPrefix.length)
  const signatures = signedUrl.searchParams.getAll('X-Amz-Signature')
  check(
    signedUrl.pathname.startsWith(draftPrefix) &&
      /^[a-f0-9]{24}\/draft\/[a-f0-9-]{36}$/u.test(suffix) &&
      signatures.length === 1 &&
      Boolean(signatures[0]?.trim()) &&
      !signedUrl.hash,
    'Expected the synthetic inquiry draft upload location.',
  )
  return { url: signedUrl, stageOrigin }
}

export async function runInquiryAttachmentPreview(args: string[] = []) {
  const noClinicReply = args.length === 1 && args[0] === '--no-clinic-reply'
  const contexts: APIRequestContext[] = []
  const result: Array<{ check: string; outcome: 'passed' | 'failed'; detail?: string }> = []
  let currentCheck = 'preview_configuration'
  let successful = true
  const passed = (name: string) => result.push({ check: name, outcome: 'passed' })
  try {
    const mailMode = process.env.INQUIRY_ATTACHMENT_PREVIEW_MAIL_MODE
    check(args.length === 0 || noClinicReply, 'Expected no arguments or --no-clinic-reply.')
    check(mailMode === undefined || mailMode === 'no-clinic-reply', 'Unexpected Preview mail mode.')
    check(mailMode === undefined || noClinicReply, 'This Preview fixture requires --no-clinic-reply.')
    const storageBase = new URL(required('INQUIRY_ATTACHMENT_PREVIEW_STORAGE_BASE'))
    check(
      storageBase.protocol === 'https:' &&
        /\.(?:storage\.)?supabase\.co$/u.test(storageBase.hostname) &&
        /^\/storage\/v1\/s3\/[a-zA-Z0-9_.-]+\/?$/u.test(storageBase.pathname) &&
        !storageBase.search &&
        !storageBase.hash &&
        !storageBase.username &&
        !storageBase.password,
      'Expected the configured Preview Supabase S3 bucket base.',
    )
    const stageOrigins = registeredStageUploadOrigins(storageBase)
    const inquiryId = fixtureId('INQUIRY_ATTACHMENT_PREVIEW_INQUIRY_ID')
    const clinicId = fixtureId('INQUIRY_ATTACHMENT_PREVIEW_CLINIC_ID')
    const foreignClinicId = fixtureId('INQUIRY_ATTACHMENT_PREVIEW_FOREIGN_CLINIC_ID')
    check(clinicId !== foreignClinicId, 'The fixture requires two distinct clinics.')
    const patient = await client(websiteOrigin, required('INQUIRY_ATTACHMENT_PREVIEW_PATIENT_STATE'))
    contexts.push(patient)
    const clinic = await client(dashboardOrigin, required('INQUIRY_ATTACHMENT_PREVIEW_CLINIC_STATE'))
    contexts.push(clinic)
    const foreignClinic = await client(dashboardOrigin, required('INQUIRY_ATTACHMENT_PREVIEW_FOREIGN_CLINIC_STATE'))
    contexts.push(foreignClinic)
    const anonymous = await client(websiteOrigin)
    contexts.push(anonymous)
    const clinicPath = `/api/dashboard/clinics/${clinicId}/inquiries`
    const foreignClinicPath = `/api/dashboard/clinics/${foreignClinicId}/inquiries`
    const detailQuery = `detail?inquiryId=${encodeURIComponent(inquiryId)}`
    const denyAttachmentReads = async (attachmentQuery: string) => {
      const foreignRead = await foreignClinic.get(`${foreignClinicPath}/attachments/download?${attachmentQuery}`)
      expectStatus(foreignRead, 404)
      expectPrivateResponse(foreignRead)
      const anonymousRead = await anonymous.get(`${patientPath}/attachments/download?${attachmentQuery}`)
      expectStatus(anonymousRead, 401)
      expectPrivateResponse(anonymousRead)
    }
    const runId = randomUUID()
    const digest = (body: Buffer) => createHash('sha256').update(body).digest('hex')

    const patientState = async () => {
      const response = await patient.get(`${patientPath}/${detailQuery}`)
      expectStatus(response, 200)
      expectPrivateResponse(response)
      const detail = patientDetail.safeParse(await response.json())
      check(detail.success && detail.data.inquiry.clinic.id === clinicId, 'Expected the synthetic patient inquiry.')
      return detail.data.inquiry.revision
    }
    const clinicState = async () => {
      const response = await clinic.get(`${clinicPath}/${detailQuery}`)
      expectStatus(response, 200)
      expectPrivateResponse(response)
      const detail = dashboardDetail.safeParse(await response.json())
      check(detail.success, 'Expected the synthetic Dashboard inquiry.')
      return detail.data.inquiry.revision
    }
    currentCheck = 'synthetic_scope'
    await patientState()
    await clinicState()
    const deniedInquiry = await foreignClinic.get(`${foreignClinicPath}/${detailQuery}`)
    expectStatus(deniedInquiry, 404)
    expectPrivateResponse(deniedInquiry)
    passed(currentCheck)

    for (const actor of [
      { context: clinic, path: clinicPath, state: clinicState, name: 'dashboard', dashboard: true },
      { context: patient, path: patientPath, state: patientState, name: 'website_patient', dashboard: false },
    ]) {
      if (!successful) break
      const pdf = createInquiryAttachmentLimitPdf(`${runId}:${actor.name}`)
      const expectedDigest = digest(pdf)
      check(pdf.byteLength === sizeBytes, 'Unexpected synthetic file size.')
      const drafts = `${actor.path}/attachments/drafts`
      const file = { fileName, inquiryId, mimeType, sizeBytes }
      currentCheck = `${actor.name}_rejects_unsupported_and_oversized`
      for (const invalid of [{ mimeType: 'text/plain' }, { sizeBytes: sizeBytes + 1 }]) {
        const rejected = await post(actor.context, drafts, { ...file, ...invalid }, actor.dashboard)
        expectStatus(rejected, 400)
        expectPrivateResponse(rejected)
      }
      passed(currentCheck)

      currentCheck = `${actor.name}_creates_draft`
      const created = await post(actor.context, drafts, file, actor.dashboard)
      expectStatus(created, actor.dashboard ? 200 : 201)
      expectPrivateResponse(created)
      const parsed = draftSchema.safeParse(await created.json())
      check(parsed.success, 'Unexpected draft response.')
      const { draftId, upload } = parsed.data
      let bound = false
      try {
        currentCheck = `${actor.name}_uploads_5_mib_to_supabase`
        const { url, stageOrigin } = storageDraftUrl(upload.url, storageBase, stageOrigins, clinicId, inquiryId)
        if (stageOrigin) {
          result.push({
            check: `${actor.name}_matches_registered_stage_upload_origin`,
            outcome: 'passed',
            detail: stageOrigin,
          })
        }
        const uploadHeaders = new Headers(upload.headers)
        for (const name of uploadHeaders.keys()) {
          check(name === 'content-type' || name === 'x-amz-checksum-sha256', 'Unexpected draft upload header.')
        }
        check(uploadHeaders.get('content-type') === mimeType, 'Unexpected draft MIME.')
        const origin = actor.dashboard ? dashboardOrigin : websiteOrigin
        const headerNames = [...uploadHeaders.keys()]
        const cors = await fetch(url, {
          headers: {
            'Access-Control-Request-Headers': headerNames.join(','),
            'Access-Control-Request-Method': 'PUT',
            Origin: origin,
          },
          method: 'OPTIONS',
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        })
        const methods = cors.headers
          .get('access-control-allow-methods')
          ?.split(',')
          .map((part) => part.trim())
        const allowedHeaders = cors.headers
          .get('access-control-allow-headers')
          ?.toLowerCase()
          .split(',')
          .map((part) => part.trim())
        check(
          cors.ok &&
            allowedByCors(cors.headers, origin) &&
            (methods?.includes('PUT') || methods?.includes('*')) &&
            (allowedHeaders?.includes('*') || headerNames.every((name) => allowedHeaders?.includes(name))),
          `Supabase did not accept the browser upload preflight (HTTP ${cors.status}).`,
        )
        await cors.body?.cancel()
        uploadHeaders.set('Origin', origin)
        const uploaded = await fetch(url, {
          body: pdf,
          headers: uploadHeaders,
          method: 'PUT',
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
        })
        check(uploaded.ok, `Supabase rejected the synthetic upload with HTTP ${uploaded.status}.`)
        check(allowedByCors(uploaded.headers, origin), 'Supabase did not expose the upload response to the browser.')
        await uploaded.body?.cancel()
        passed(currentCheck)

        currentCheck = `${actor.name}_verifies_and_replays_finalize`
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const finalized = await post(actor.context, `${drafts}/finalize`, { draftId, inquiryId }, actor.dashboard)
          expectStatus(finalized, 200)
          expectPrivateResponse(finalized)
          check(z.object({ finalized: z.literal(true) }).safeParse(await finalized.json()).success, 'Finalize failed.')
        }
        const attachmentQuery = `attachmentId=${encodeURIComponent(draftId)}`
        const previewPath = `${clinicPath}/attachments/preview?${attachmentQuery}`
        const unsent = await clinic.get(previewPath)
        expectStatus(unsent, 404)
        expectPrivateResponse(unsent)
        passed(currentCheck)

        if (noClinicReply && actor.dashboard) {
          currentCheck = 'dashboard_denies_anonymous_and_foreign_draft_reads'
          await denyAttachmentReads(attachmentQuery)
          passed(currentCheck)
          continue
        }

        currentCheck = `${actor.name}_binds_message`
        const expectedRevision = await actor.state()
        const sent = await post(
          actor.context,
          `${actor.path}/messages`,
          {
            attachmentDraftId: draftId,
            expectedRevision,
            idempotencyKey: randomUUID(),
            inquiryId,
            text: syntheticRequest,
          },
          actor.dashboard,
        )
        expectStatus(sent, 200)
        bound = true
        expectPrivateResponse(sent)
        const fileField = actor.dashboard ? 'name' : 'fileName'
        const projection = attachmentProjection.extend({ [fileField]: z.literal(fileName) })
        const sentSchema = z.object({
          inquiry: z.object({ timeline: z.array(z.object({ attachment: z.unknown().optional() })) }),
        })
        const parsedMessage = sentSchema.safeParse(await sent.json())
        check(
          parsedMessage.success &&
            parsedMessage.data.inquiry.timeline.some(({ attachment }) => {
              const dto = projection.safeParse(attachment)
              return dto.success && dto.data.id === draftId
            }),
          'Expected a bound attachment projection without a storage locator.',
        )
        passed(currentCheck)

        const downloadPath = `${patientPath}/attachments/download?${attachmentQuery}`
        for (const [label, context, path, disposition] of [
          ['dashboard_preview', clinic, previewPath, 'inline'],
          ['dashboard_download', clinic, `${clinicPath}/attachments/download?${attachmentQuery}`, 'attachment'],
          ['website_download', patient, downloadPath, 'attachment'],
        ] as const) {
          currentCheck = `${actor.name}_${label}_bytes`
          const response = await context.get(path)
          expectStatus(response, 200)
          expectPrivateResponse(response)
          check(response.headers()['content-type'] === mimeType, 'Unexpected attachment MIME.')
          check(response.headers()['content-disposition']?.startsWith(`${disposition};`), 'Unexpected disposition.')
          const body = await response.body()
          check(body.byteLength === sizeBytes && digest(body) === expectedDigest, 'Attachment bytes did not match.')
          passed(currentCheck)
        }
        currentCheck = `${actor.name}_denies_anonymous_and_foreign_clinic_reads`
        await denyAttachmentReads(attachmentQuery)
        passed(currentCheck)
      } finally {
        if (!bound) {
          try {
            const discarded = await post(actor.context, `${drafts}/discard`, { draftId, inquiryId }, actor.dashboard)
            expectStatus(discarded, 200)
            if (noClinicReply) expectPrivateResponse(discarded)
            passed(`${actor.name}_discards_unbound_test_draft`)
          } catch {
            if (noClinicReply && actor.dashboard) successful = false
            result.push({ check: `${actor.name}_discards_unbound_test_draft`, outcome: 'failed' })
          }
        }
      }
    }
  } catch (error) {
    result.push({
      check: currentCheck,
      outcome: 'failed',
      detail: error instanceof CheckFailure ? error.message : 'Expected request or response check failed.',
    })
    successful = false
  } finally {
    await Promise.allSettled(contexts.map((context) => context.dispose()))
  }
  return {
    report: {
      suite: 'inquiry-attachments-preview',
      ...(noClinicReply && {
        scope: 'partial',
        omitted: [{ check: 'clinic_reply', reason: 'can_queue_transactional_email' }],
      }),
      checks: result,
    },
    successful,
  }
}

if (import.meta.main) {
  const { report, successful } = await runInquiryAttachmentPreview(process.argv.slice(2))
  console.log(JSON.stringify(report, null, 2))
  if (!successful) process.exitCode = 1
}
