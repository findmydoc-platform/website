import { isInvitationBinding } from '@/auth/utilities/invitationSession'
import { tokenHashDestinations, type TokenHashFlow } from '@/auth/utilities/tokenHashDestinations'
import { isObject } from '@/utilities/deepMerge'

export async function confirmTokenHash(type: TokenHashFlow): Promise<string | null> {
  try {
    const flow = new URLSearchParams(type === 'invite' ? window.location.hash.slice(1) : '')
    const flowId = flow.get('flow')
    if (type === 'invite' && (!flowId || flow.size !== 1)) return null
    const response = await fetch('/api/auth/callback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: type === 'invite' ? JSON.stringify({ flowId }) : '{}',
      redirect: 'error',
    })
    if (!response.ok) return null

    const body: unknown = await response.json()
    if (!isObject(body) || body.redirectTo !== tokenHashDestinations[type]) return null
    if (type !== 'invite') return tokenHashDestinations[type]
    return isInvitationBinding(body.invitation) ? `${tokenHashDestinations.invite}#invitation=${body.invitation}` : null
  } catch {
    return null
  }
}
