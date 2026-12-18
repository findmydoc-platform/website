'use client'

import { useState, useSyncExternalStore } from 'react'
import {
  consumeAuthFlash,
  getAuthFlashMessage,
  type AuthFlashKind,
  type AuthFlashPayload,
} from '@/auth/utilities/authFlash'
import { Alert } from '@/components/atoms/alert'

export function AuthFlashStatus({ messages }: { messages?: Record<AuthFlashKind, string> }) {
  const [reader] = useState(createAuthFlashReader)
  const flash = useSyncExternalStore(reader.subscribe, reader.getSnapshot, () => null)

  if (!flash) return null
  const message = messages?.[flash.kind] ?? getAuthFlashMessage(flash)

  return (
    <div className="mb-4">
      <Alert variant="success" role="status" aria-live="polite" aria-atomic="true" className="text-left break-words">
        {message}
      </Alert>
    </div>
  )
}

function createAuthFlashReader() {
  let flash: AuthFlashPayload | null = null
  let consumed = false

  return {
    getSnapshot: () => flash,
    subscribe(onFlashReady: () => void) {
      if (!consumed) {
        consumed = true
        flash = consumeAuthFlash()
        if (flash) onFlashReady()
      }

      return () => {}
    },
  }
}
