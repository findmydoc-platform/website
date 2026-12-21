import { getMessages } from 'next-intl/server'
import { z } from 'zod'
import { getPayload } from 'payload'
import config from '@payload-config'
import type { UiCopyLocale } from '@/i18n/requestLocale'
import { createClinicProfileTranslator } from '@/features/clinicDetail/overviewCopy'
import { getCachedPublicClinicDetailServerData } from '@/utilities/clinicDetail/serverData'
import { getClinicReviewPage } from '@/utilities/clinicDetail/serverData/reviewDirectory'

export type ReviewRouteContext = { params: Promise<{ slug: string }> }

const target = z.string().regex(/^(all|[1-9]\d{0,9})$/)
const maximumRequestBytes = 4096
const headers = { 'Cache-Control': 'private, no-store' }
const invalidRequest = (status: number) => new Response(null, { status, headers })
const requestBody = z.strictObject({
  page: z.int().positive().max(2147483647),
  query: z
    .string()
    .max(500)
    .trim()
    .refine((value) => !value.includes('\0')),
  doctor: target,
  treatment: target,
  rating: z.enum(['all', '1', '2', '3', '4', '5']),
  sort: z.enum(['newest', 'highest', 'lowest']),
})

async function readFilters(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
    return invalidRequest(415)
  }
  if (Number(request.headers.get('content-length')) > maximumRequestBytes) return invalidRequest(413)
  const reader = request.body?.getReader()
  if (!reader) return invalidRequest(400)
  const bytes = new Uint8Array(maximumRequestBytes)
  let size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (size + value.byteLength > maximumRequestBytes) {
        await reader.cancel().catch(() => undefined)
        return invalidRequest(413)
      }
      bytes.set(value, size)
      size += value.byteLength
    }
    const body = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))
    return requestBody.parse(JSON.parse(body))
  } catch {
    return invalidRequest(400)
  } finally {
    reader.releaseLock()
  }
}

export async function clinicReviewDirectory(request: Request, context: ReviewRouteContext, locale: UiCopyLocale) {
  const filters = await readFilters(request)
  if (filters instanceof Response) return filters
  const { slug } = await context.params
  const { website } = await getMessages({ locale })
  const t = createClinicProfileTranslator(locale, website.clinicProfile)
  const clinic = await getCachedPublicClinicDetailServerData(slug, locale, t)
  if (!clinic) return new Response(null, { status: 404, headers })

  const payload = await getPayload({ config })
  const result = await getClinicReviewPage(payload, clinic, filters, t)
  return Response.json(result, { headers })
}
