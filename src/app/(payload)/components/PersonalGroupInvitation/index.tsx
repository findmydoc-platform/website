'use client'

import { useState } from 'react'
import { useAuth, useDocumentInfo, useForm, useFormModified, useFormProcessing } from '@payloadcms/ui'
import { isObject } from '@/utilities/deepMerge'
import { firstPayloadErrorMessage } from '../firstPayloadErrorMessage'
import { PersonalGroupInvitationPanel, type PersonalInvitationContact } from './Panel'

const retryGuidance = 'Preparation is unconfirmed. Retry the same person.'

function invitationResult(body: unknown): string | undefined {
  if (!isObject(body) || 'errors' in body) return undefined

  switch (body.invitation) {
    case 'completed':
      return 'This person has already completed their personal invitation.'
    case 'prepared':
      return 'The personal invitation is prepared for delivery.'
    case 'inactive':
      return 'The personal account is prepared. Invitation delivery is inactive in this environment.'
    case 'ineligible':
      return 'No new invitation was prepared. Use the existing invitation or the separate recovery workflow.'
    case 'deferred':
      return 'The personal account is prepared. Invitation delivery awaits the existing Auth scheduler.'
  }
}

export function PersonalGroupInvitation() {
  const { id, apiURL } = useDocumentInfo()
  const { user } = useAuth()
  const { setProcessing } = useForm()
  const dirty = useFormModified()
  const processing = useFormProcessing()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [result, setResult] = useState<string>()
  if (!id || !apiURL || user?.collection !== 'platformStaff' || !['admin', 'support'].includes(String(user.role)))
    return null
  const invite = async (contact: PersonalInvitationContact) => {
    if (dirty || processing || busy) return
    setBusy(true)
    setProcessing(true)
    setError(undefined)
    setResult(undefined)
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
      if (!response.ok) throw new Error(firstPayloadErrorMessage(body) ?? retryGuidance)
      const message = invitationResult(body)
      if (!message) throw new Error(retryGuidance)
      setResult(message)
    } catch (error) {
      setError(error instanceof Error ? error.message : retryGuidance)
    } finally {
      setBusy(false)
      setProcessing(false)
    }
  }
  return (
    <PersonalGroupInvitationPanel
      onInvite={invite}
      busy={busy || processing}
      dirty={dirty}
      error={error}
      result={result}
    />
  )
}
