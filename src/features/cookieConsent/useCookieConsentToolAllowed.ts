'use client'

import * as React from 'react'

import { readCookieConsentFromDocument, subscribeToCookieConsentChanges } from './cookie'
import { isCookieConsentToolAllowed, type CookieConsentToolKey } from './toolConsent'
import type { CookieConsentConfig, CookieConsentState } from './types'

export function useCookieConsentToolAllowed(
  tool: CookieConsentToolKey,
  config: CookieConsentConfig | null | undefined,
  initialConsent: CookieConsentState | null | undefined,
): boolean {
  return React.useSyncExternalStore(
    subscribeToCookieConsentChanges,
    () =>
      isCookieConsentToolAllowed(tool, config, readCookieConsentFromDocument(config?.consentVersion ?? 0)?.categories),
    () => isCookieConsentToolAllowed(tool, config, initialConsent?.categories),
  )
}
