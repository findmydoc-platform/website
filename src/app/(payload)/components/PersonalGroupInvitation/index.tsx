'use client'

import { useState } from 'react'
import { useAuth, useDocumentInfo, useForm, useFormModified, useFormProcessing } from '@payloadcms/ui'
import type { PersonalInvitationContact } from './contracts'
import { PersonalGroupInvitationPanel } from './Panel'
import { preparePersonalGroupInvitation, type PersonalInvitationOutcome } from './preparePersonalGroupInvitation'

const invitationMessages: Record<PersonalInvitationOutcome, string> = {
  completed: 'This person has already completed their personal invitation.',
  prepared: 'The personal invitation is prepared for delivery.',
  inactive: 'The personal account is prepared. Invitation delivery is inactive in this environment.',
  ineligible: 'No new invitation was prepared. Use the existing invitation or the separate recovery workflow.',
  deferred: 'The personal account is prepared. Invitation delivery awaits the existing Auth scheduler.',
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
      const outcome = await preparePersonalGroupInvitation(apiURL, contact)
      if ('error' in outcome) setError(outcome.error)
      else setResult(invitationMessages[outcome.invitation])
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
