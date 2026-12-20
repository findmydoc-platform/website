import { isObject } from '@/utilities/deepMerge'
import { firstPayloadErrorMessage } from '../firstPayloadErrorMessage'

const outcomes = ['completed', 'prepared', 'inactive', 'ineligible', 'deferred'] as const
const retryGuidance = 'Preparation is unconfirmed. Retry the same person.'

export type PersonalInvitationContact = { email: string; firstName: string; lastName: string }
export type PersonalInvitationOutcome = (typeof outcomes)[number]

type InvitationResult = { invitation: PersonalInvitationOutcome } | { error: string }

export async function preparePersonalGroupInvitation(
  apiURL: string,
  contact: PersonalInvitationContact,
): Promise<InvitationResult> {
  try {
    const invitationURL = new URL(apiURL, window.location.origin)
    invitationURL.pathname = `${invitationURL.pathname.replace(/\/$/, '')}/personal-invitation`
    invitationURL.search = ''
    invitationURL.hash = ''
    const response = await fetch(invitationURL.href, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(contact),
    })
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) return { error: firstPayloadErrorMessage(body) ?? retryGuidance }
    if (!isObject(body) || 'errors' in body) return { error: retryGuidance }

    const invitation = outcomes.find((outcome) => outcome === body.invitation)
    return invitation ? { invitation } : { error: retryGuidance }
  } catch (error) {
    return { error: error instanceof Error ? error.message : retryGuidance }
  }
}
