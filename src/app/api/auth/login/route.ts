import { NextRequest, NextResponse } from 'next/server'
import { createVerificationClient, revokePendingSession } from '@/auth/utilities/supaBaseServer'
import { staffPasswordAllowed } from '@/auth/workspace/staffPolicy'
import { getSupabaseLogger } from '@/auth/utilities/supabaseLogger'
import { z } from 'zod'
import { toLoggedError } from '@/utilities/logging/shared'
import { readPreparationBinding } from '@/features/inquiryPreparations/context'
import { continueInquiryPreparationAfterPasswordSignIn } from '@/auth/actions/inquiryPreparationSignIn'

const loginSchema = z.object({
  email: z.string(),
  password: z.string(),
  allowedUserTypes: z.array(z.enum(['patient', 'platform'])).min(1),
})

export async function POST(request: NextRequest) {
  if (readPreparationBinding(request.headers) && request.headers.get('origin') !== new URL(request.url).origin)
    return NextResponse.json({ error: 'Request rejected.' }, { status: 403 })
  const logger = await getSupabaseLogger({
    headers: request.headers,
    request,
    bindings: {
      component: 'login-route',
    },
  })

  try {
    const body = await request.json()

    const validation = loginSchema.safeParse(body)
    if (!validation.success) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
    }

    const { email, password, allowedUserTypes } = validation.data
    const denied = () => NextResponse.json({ error: 'Sign-in unavailable.' }, { status: 403 })
    if (!allowedUserTypes.includes('patient') && !(await staffPasswordAllowed(undefined, request.headers)))
      return denied()
    const supabase = createVerificationClient()

    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (authError || !authData.user || !authData.session?.access_token) {
      return NextResponse.json(
        {
          error: authError?.message || 'Authentication failed',
        },
        { status: 401 },
      )
    }

    const tokenUserType = authData.user.app_metadata?.user_type
    if (
      !allowedUserTypes.includes(tokenUserType) ||
      (tokenUserType === 'platform' && !(await staffPasswordAllowed(undefined, request.headers)))
    ) {
      await revokePendingSession(authData.session.access_token).catch(() => undefined)
      if (tokenUserType === 'platform') return denied()

      const allowedTypesText = allowedUserTypes.join(' or ')
      return NextResponse.json(
        {
          error: `This login is for ${allowedTypesText} users only. Please use the correct login page.`,
        },
        { status: 403 },
      )
    }

    if (!(await supabase.commitSession())) return denied()
    const redirectUrl = tokenUserType === 'patient' ? '/patient/inquiries' : '/admin'

    if (tokenUserType === 'patient' && authData.session) {
      try {
        await continueInquiryPreparationAfterPasswordSignIn(request.headers, authData.user)
      } catch {
        logger.warn(
          { event: 'auth.inquiry_preparation.continuation_unavailable' },
          'Prepared inquiry continuation is unavailable.',
        )
      }
    }

    return NextResponse.json({
      success: true,
      redirectUrl,
      user: {
        id: authData.user.id,
        email: authData.user.email,
        userType: tokenUserType,
      },
    })
  } catch (error) {
    logger.error(
      {
        err: toLoggedError(error),
        event: 'auth.supabase.login_route.failed',
      },
      'Login API error',
    )
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
