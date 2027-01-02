import type { SupabaseClient } from '@supabase/supabase-js'
import { isTemporarySupabaseAuthError } from './supabaseAuthPolicy'
import { invitationBinding, isInvitationBinding } from './invitationSession'
import { callbackErrorKeys, verifyEmailSession } from './sessionAuthentication'

const supabaseAuthHashKeys = new Set([
  'access_token',
  'invitation',
  ...callbackErrorKeys,
  'expires_at',
  'expires_in',
  'refresh_token',
  'type',
])

function hasSupabaseAuthHash(params: URLSearchParams): boolean {
  for (const key of supabaseAuthHashKeys) {
    if (params.has(key)) return true
  }

  return false
}

function clearUrlHash(): void {
  window.history.replaceState({}, document.title, window.location.pathname + window.location.search)
}

let capturedSupabaseAuthHash: string | null = null

const invalidInvitationSession = () => new Error('Invalid invitation session')

function readSupabaseAuthHashFromUrl(): string | null {
  const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash
  if (!hash) return null

  const params = new URLSearchParams(hash)
  if (!hasSupabaseAuthHash(params)) return null

  return hash
}

export function captureSupabaseAuthHashFromUrl(): boolean {
  if (typeof window === 'undefined') return false

  const hash = readSupabaseAuthHashFromUrl()
  if (!hash) return false

  capturedSupabaseAuthHash = hash
  clearUrlHash()

  return true
}

function consumeSupabaseAuthHashParams(): URLSearchParams | null {
  captureSupabaseAuthHashFromUrl()

  if (!capturedSupabaseAuthHash) return null

  const params = new URLSearchParams(capturedSupabaseAuthHash)
  capturedSupabaseAuthHash = null

  return params
}

export class InvitationVerificationUnavailable extends Error {}

type AuthorizeInvitation = (input: { token: string; binding: string }) => Promise<string>

export function prepareInvitationSession(supabase: SupabaseClient, authorize: AuthorizeInvitation) {
  let params = consumeSupabaseAuthHashParams()
  let session: Promise<string | undefined> | undefined
  return () => {
    session ??= hydrateSessionFromHash(supabase, authorize, params)
      .then((binding) => {
        params = null
        return binding
      })
      .catch((error: unknown) => {
        if (error instanceof InvitationVerificationUnavailable || isTemporarySupabaseAuthError(error)) {
          session = undefined
          throw new InvitationVerificationUnavailable()
        }
        params = null
        throw error
      })
    return session
  }
}

export async function hydrateSessionFromHash(
  supabase: SupabaseClient,
  authorize: AuthorizeInvitation,
  params = typeof window === 'undefined' ? null : consumeSupabaseAuthHashParams(),
): Promise<string | undefined> {
  if (!params) return

  if (params.has('invitation')) {
    const binding = params.get('invitation')
    if (params.size !== 1 || !isInvitationBinding(binding)) throw invalidInvitationSession()
    return binding
  }

  const accessToken = params.get('access_token')
  const refreshToken = params.get('refresh_token')

  if (
    !accessToken ||
    !refreshToken ||
    params.getAll('access_token').length !== 1 ||
    params.getAll('refresh_token').length !== 1 ||
    callbackErrorKeys.some((key) => params.has(key))
  )
    throw invalidInvitationSession()

  const proof = await verifyEmailSession(supabase.auth, accessToken)
  if (proof.status === 'unavailable') throw new InvitationVerificationUnavailable()
  if (proof.status !== 'verified') throw invalidInvitationSession()
  const binding = await invitationBinding(proof)
  const status = await authorize({ token: accessToken, binding }).catch(() => 'unavailable')
  if (status === 'unavailable') throw new InvitationVerificationUnavailable()
  if (status !== 'verified') throw invalidInvitationSession()
  const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
  if (isTemporarySupabaseAuthError(error)) throw new InvitationVerificationUnavailable()
  if (error || data.session?.user.id !== proof.subject || data.session.access_token !== accessToken) {
    throw invalidInvitationSession()
  }
  return binding
}
