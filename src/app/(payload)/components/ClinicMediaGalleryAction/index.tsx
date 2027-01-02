'use client'

import { useAuth, useDocumentInfo, useForm, useFormModified, useFormProcessing } from '@payloadcms/ui'
import { useCallback, useState } from 'react'
import { ClinicMediaGalleryActionPanel } from './Panel'
import { addImageToClinicGallery, galleryErrorFallback } from './addImageToClinicGallery'

const successKey = 'clinic-media-gallery-action-success'

export function ClinicMediaGalleryAction() {
  const { id, apiURL } = useDocumentInfo()
  const { user } = useAuth()
  const { setProcessing } = useForm()
  const dirty = useFormModified()
  const processing = useFormProcessing()
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<string>()

  const readGalleryFlash = useCallback(
    (feedback: HTMLParagraphElement | null) => {
      if (!feedback) return
      try {
        if (id && sessionStorage.getItem(successKey) === String(id)) {
          sessionStorage.removeItem(successKey)
          setStatus('Image added to the clinic gallery.')
        }
      } catch {}
    },
    [id],
  )

  if (!id || !apiURL || user?.collection !== 'platformStaff') return null

  const addImage = async () => {
    if (dirty || processing || saving) return
    setSaving(true)
    setProcessing(true)
    setError(undefined)
    setStatus(undefined)
    try {
      await addImageToClinicGallery(apiURL)
      try {
        sessionStorage.setItem(successKey, String(id))
      } catch {
        setStatus('Image added to the clinic gallery.')
      }
      window.location.reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : galleryErrorFallback)
    } finally {
      setSaving(false)
      setProcessing(false)
    }
  }

  return (
    <ClinicMediaGalleryActionPanel
      dirty={dirty}
      busy={processing || saving}
      error={error}
      status={status}
      statusRef={readGalleryFlash}
      onAdd={() => void addImage()}
    />
  )
}
