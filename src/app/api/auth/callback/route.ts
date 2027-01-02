import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { invitationBinding } from '@/auth/utilities/invitationSession'
import { verifyServerEmailOtp } from '@/auth/utilities/serverEmailOtp'
import { emailAccountAllowed } from '@/auth/workspace/staffPolicy'
import {
  applyPrivateAuthHeaders,
  clearPendingTokenHashCookie,
  decodePendingTokenHash,
  TOKEN_HASH_CALLBACK_COOKIE,
} from '@/auth/utilities/tokenHashCallback'

function jsonResponse(body: unknown, status: number) {
  return applyPrivateAuthHeaders(NextResponse.json(body, { status }))
}

function isDefinitiveVerificationRejection(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('status' in error)) return false

  const status = error.status
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 429
}

export async function POST(request: NextRequest) {
  if (
    request.headers.get('origin') !== request.nextUrl.origin ||
    !request.headers.get('content-type')?.toLowerCase().startsWith('application/json')
  ) {
    return jsonResponse({ code: 'REQUEST_REJECTED' }, 403)
  }

  const callback = decodePendingTokenHash(request.cookies.get(TOKEN_HASH_CALLBACK_COOKIE)?.value)
  if (!callback) return jsonResponse({ code: 'INVALID_OR_EXPIRED_LINK' }, 400)

  const confirmation = z.strictObject({ flowId: z.literal(callback.flowId) })
  try {
    if (!confirmation.safeParse(await request.json()).success)
      return jsonResponse({ code: 'INVALID_OR_EXPIRED_LINK' }, 400)
  } catch {
    return jsonResponse({ code: 'INVALID_OR_EXPIRED_LINK' }, 400)
  }

  const unavailable = () => jsonResponse({ code: 'VERIFICATION_TEMPORARILY_UNAVAILABLE' }, 503)
  const rejected = () => {
    const response = jsonResponse({ code: 'INVALID_OR_EXPIRED_LINK' }, 400)
    clearPendingTokenHashCookie(response)
    return response
  }
  try {
    const verification = await verifyServerEmailOtp(callback.tokenHash, callback.type)
    if (verification.error) return isDefinitiveVerificationRejection(verification.error) ? rejected() : unavailable()
    if (!(await emailAccountAllowed(verification.user.app_metadata?.user_type, request.headers))) {
      await verification.discardSession().catch(() => undefined)
      return rejected()
    }
    const response = jsonResponse(
      { redirectTo: callback.next, invitation: await invitationBinding(verification.proof) },
      200,
    )
    await verification.commitSession()
    clearPendingTokenHashCookie(response)
    return response
  } catch {
    return unavailable()
  }
}
