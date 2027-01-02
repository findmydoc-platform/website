import { type NextRequest, NextResponse } from 'next/server'
import { getPayload } from 'payload'
import { z } from 'zod'
import config from '@payload-config'
import { applyPrivateAuthHeaders } from '@/auth/utilities/tokenHashCallback'
import { workspaceConfiguration, workspaceRuntime } from '@/auth/workspace/configuration'
import { challengeCookie, createChallenge, extendChallenge } from '@/auth/workspace/nonce'
import { challengeLifetimeSeconds } from '@/auth/workspace/timing'
import { challengeConsumed } from '@/auth/workspace/approvals'
import { signInWithWorkspace } from '@/auth/workspace/signIn'
import { staffLoginMethods } from '@/auth/workspace/staffPolicy'

const action = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('start') }),
  z.strictObject({ action: z.literal('extend'), nonce: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ action: z.literal('complete'), credential: z.string().min(1).max(12288) }),
])

const requestLimit = 16 * 1024

async function readAction(request: NextRequest) {
  if (Number(request.headers.get('content-length')) > requestLimit) return 413
  const reader = request.body?.getReader()
  if (!reader) return 400
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let data = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > requestLimit) {
        await reader.cancel()
        return 413
      }
      data += decoder.decode(value, { stream: true })
    }
    const body = action.safeParse(JSON.parse(data + decoder.decode()))
    return body.success ? body.data : 400
  } catch {
    return 400
  } finally {
    reader.releaseLock()
  }
}

function respond(body: unknown, status = 200) {
  return applyPrivateAuthHeaders(NextResponse.json(body, { status }))
}

function deny(status = 403) {
  return respond({ ok: false }, status)
}

function challengeResponse(response: NextResponse, value: string) {
  response.cookies.set(challengeCookie, value, {
    httpOnly: true,
    secure: workspaceRuntime()?.environment !== 'development',
    sameSite: 'strict',
    path: '/api/auth/workspace',
    maxAge: value ? challengeLifetimeSeconds : 0,
  })
  return response
}

export async function POST(request: NextRequest) {
  const target = workspaceRuntime()
  if (!target) return deny(404)
  const site = request.headers.get('sec-fetch-site')
  if (
    request.nextUrl.origin !== target.origin ||
    request.headers.get('origin') !== target.origin ||
    (site !== null && site !== 'same-origin') ||
    request.headers.has('authorization') ||
    request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json'
  )
    return deny()
  const body = await readAction(request)
  if (typeof body === 'number') return deny(body)
  try {
    if (!workspaceConfiguration(request.headers)) return deny(404)
    const payload = await getPayload({ config })
    const { google: settings, trial } = await staffLoginMethods(payload, request.headers)
    if (!settings) return deny(404)
    if (body.action === 'start') {
      const { nonce, cookie } = createChallenge(payload.secret, settings.clientId)
      return challengeResponse(respond({ clientId: settings.clientId, nonce }), cookie)
    }
    const cookie = request.cookies.get(challengeCookie)?.value
    if (body.action === 'extend') {
      const extension = extendChallenge(cookie, payload.secret, settings.clientId, body.nonce)
      if (!extension || (await challengeConsumed(payload, body.nonce))) return deny()
      return challengeResponse(respond({ ok: true, canExtend: extension.canExtend }), extension.cookie)
    }
    const accepted = await signInWithWorkspace(
      payload,
      settings,
      cookie,
      body.credential,
      request.signal,
      request.headers.get('x-vercel-oidc-token'),
      trial,
    )
    return accepted ? challengeResponse(respond({ ok: true }), '') : deny()
  } catch {
    return deny(503)
  }
}
