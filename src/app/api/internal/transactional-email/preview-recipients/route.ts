import { createHash, timingSafeEqual } from 'node:crypto'

import { parsePreviewRecipientQuery } from '@/features/transactionalEmail/previewRecipientPolicy'
import { comparePreviewRecipients } from '@/features/transactionalEmail/environment'

export const runtime = 'nodejs'

const headers = { 'Cache-Control': 'private, no-store' }

function authenticated(request: Request) {
  const secret = process.env.PREVIEW_EMAIL_STATUS_SECRET
  if (!secret || secret.length < 32 || !/^[A-Za-z0-9._~+/-]+=*$/.test(secret) || secret === process.env.CRON_SECRET)
    return false
  const supplied = createHash('sha256')
    .update(request.headers.get('authorization') ?? '')
    .digest()
  const expected = createHash('sha256').update(`Bearer ${secret}`).digest()
  return timingSafeEqual(supplied, expected)
}

export async function POST(request: Request) {
  if (!authenticated(request)) return new Response(null, { status: 401, headers })
  const deploymentId = process.env.VERCEL_DEPLOYMENT_ID
  if (process.env.VERCEL_ENV !== 'preview' || !deploymentId || !/^dpl_[A-Za-z0-9_-]{1,128}$/.test(deploymentId))
    return new Response(null, { status: 503, headers })
  if (
    new URL(request.url).search ||
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  )
    return new Response(null, { status: 400, headers })
  let input
  try {
    input = parsePreviewRecipientQuery(await request.json())
  } catch {
    return new Response(null, { status: 400, headers })
  }
  try {
    if (deploymentId !== process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_ENV !== 'preview')
      return new Response(null, { status: 503, headers })
    if (!authenticated(request)) return new Response(null, { status: 401, headers })
    const comparison = comparePreviewRecipients(input)
    return Response.json({ deploymentId, ...comparison }, { headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
