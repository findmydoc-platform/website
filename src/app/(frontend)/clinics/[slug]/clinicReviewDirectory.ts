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

export async function clinicReviewDirectory(request: Request, context: ReviewRouteContext, locale: UiCopyLocale) {
  const headers = { 'Cache-Control': 'private, no-store' }
  if (request.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
    return new Response(null, { status: 415, headers })
  }
  if (Number(request.headers.get('content-length')) > 4096) return new Response(null, { status: 413, headers })
  const parsed = requestBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return new Response(null, { status: 400, headers })
  const { slug } = await context.params
  const { website } = await getMessages({ locale })
  const t = createClinicProfileTranslator(locale, website.clinicProfile)
  const clinic = await getCachedPublicClinicDetailServerData(slug, locale, t)
  if (!clinic) return new Response(null, { status: 404, headers })

  const payload = await getPayload({ config })
  const result = await getClinicReviewPage(payload, clinic, parsed.data, t)
  return Response.json(result, { headers })
}
