import type { SupabaseClient } from '@supabase/supabase-js'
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

export async function hydrateSessionFromHash(supabase: SupabaseClient): Promise<string | undefined> {
  if (typeof window === 'undefined') return

  const params = consumeSupabaseAuthHashParams()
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
  if (proof.status !== 'verified') throw invalidInvitationSession()
  const { data, error } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
  if (error || data.session?.user.id !== proof.subject || data.session.access_token !== accessToken) {
    throw invalidInvitationSession()
  }
  return invitationBinding(proof)
}
