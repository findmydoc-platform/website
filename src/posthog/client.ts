import posthog from 'posthog-js'

import type {
  ClinicProfileViewedProperties,
  PostHogEventName,
  PostHogEventPropertiesByName,
  PostHogScalarProperty,
} from './events'

// Initialization, the site's consent decision, and SDK readiness have separate lifetimes.
let isInitialized = false
let isLoaded = false
let desiredConsent = false
let isCapturingEnabled = false
const readinessListeners = new Set<() => void>()

function setReadiness(ready: boolean): void {
  if (isCapturingEnabled === ready) return
  isCapturingEnabled = ready
  for (const listener of readinessListeners) listener()
}

export function subscribePostHogReadiness(listener: () => void): () => void {
  readinessListeners.add(listener)
  return () => readinessListeners.delete(listener)
}

export function getPostHogReadiness(): boolean {
  return isCapturingEnabled
}

function hasConfirmedConsent(): boolean {
  return Boolean(
    isInitialized &&
    isLoaded &&
    posthog.config.token === process.env.NEXT_PUBLIC_POSTHOG_KEY &&
    posthog.has_opted_in_capturing() &&
    !posthog.has_opted_out_capturing(),
  )
}

function applyDesiredConsent(): boolean {
  if (!isInitialized || !isLoaded) return false
  if (isCapturingEnabled && desiredConsent) return true
  try {
    if (desiredConsent) {
      posthog.opt_in_capturing({ captureEventName: false })
      setReadiness(hasConfirmedConsent())
    } else {
      posthog.opt_out_capturing()
      setReadiness(false)
    }
  } catch {
    setReadiness(false)
    console.warn('PostHog consent could not be confirmed.')
  }
  return isCapturingEnabled
}

export function initializePostHog(): boolean {
  if (typeof window === 'undefined') return false
  if (isInitialized) return true

  const posthogKey = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!posthogKey) {
    console.warn('PostHog initialization is unavailable.')
    return false
  }

  try {
    posthog.init(posthogKey, {
      api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
      defaults: '2025-05-24',
      opt_out_capturing_by_default: true,
      disable_session_recording: false,
      session_recording: {
        maskCapturedNetworkRequestFn: (request) =>
          /\/api\/reviews\/\d+\/report(?:[/?#]|$)/.test(request.name) ? null : request,
      },
      capture_exceptions: true,
      // Server code owns feature flag evaluation.
      advanced_disable_feature_flags: true,
      capture_pageview: true,
      capture_pageleave: true,
      mask_all_text: false,
      mask_all_element_attributes: false,
      // These reporting events need clinic context and technical browser identity
      // only. SDK URL/referrer, superproperties and person updates can contain
      // search selections, so project the final SDK payload before transport.
      before_send: (capture) => {
        if (capture.event !== 'clinic_search_result_viewed' && capture.event !== 'clinic_inquiry_started')
          return capture
        const allowedProperties = [
          'clinic_id',
          'token',
          'distinct_id',
          '$device_id',
          '$session_id',
          '$window_id',
          '$lib',
          '$lib_version',
          '$process_person_profile',
        ]
        return {
          event: capture.event,
          uuid: capture.uuid,
          timestamp: capture.timestamp,
          properties: Object.fromEntries(
            allowedProperties
              .filter((key) => capture.properties[key] !== undefined)
              .map((key) => [key, capture.properties[key]]),
          ),
        }
      },
      loaded: () => {
        isLoaded = true
        applyDesiredConsent()
      },
    })
    isInitialized = posthog.config.token === posthogKey
    return isInitialized
  } catch {
    isLoaded = false
    setReadiness(false)
    console.warn('PostHog initialization failed.')
    return false
  }
}

export function enablePostHog(): boolean {
  desiredConsent = true
  if (!initializePostHog()) return false
  return applyDesiredConsent()
}

export function disablePostHog(): void {
  desiredConsent = false
  resetPostHogIdentity()
}

export function resetPostHogIdentity(): boolean {
  setReadiness(false)
  // Do not let the SDK write consent for its uninitialized, empty token.
  if (!isInitialized || !isLoaded) return true

  try {
    // reset() clears SDK consent. Reapply the site's decision after identity reset.
    posthog.reset()
  } catch {
    try {
      posthog.opt_out_capturing()
    } catch {
      // The application capture gate remains closed even if SDK storage fails.
    }
    console.warn('PostHog identity reset failed.')
    return false
  }

  applyDesiredConsent()
  return desiredConsent ? isCapturingEnabled : !isCapturingEnabled
}

export function getPostHogSessionId(): string | undefined {
  if (typeof window === 'undefined' || !isInitialized || !isCapturingEnabled) return undefined

  try {
    const sessionId = posthog.get_session_id()
    return typeof sessionId === 'string' && /^[A-Za-z0-9_-]{1,128}$/u.test(sessionId) ? sessionId : undefined
  } catch {
    return undefined
  }
}

export function getPostHogBrowserDiagnostics(): {
  analyticsAllowed: boolean
  sdkReady: boolean
  sessionAvailable: boolean
  reason:
    'consent_required' | 'sdk_unavailable' | 'sdk_loading' | 'sdk_consent_unconfirmed' | 'session_unavailable' | 'ready'
} {
  const sessionAvailable = Boolean(getPostHogSessionId())
  return {
    analyticsAllowed: desiredConsent,
    sdkReady: isCapturingEnabled,
    sessionAvailable,
    reason: !desiredConsent
      ? 'consent_required'
      : !isInitialized
        ? 'sdk_unavailable'
        : !isLoaded
          ? 'sdk_loading'
          : !isCapturingEnabled
            ? 'sdk_consent_unconfirmed'
            : !sessionAvailable
              ? 'session_unavailable'
              : 'ready',
  }
}

const toDefinedScalarProperties = <Name extends PostHogEventName>(
  value: PostHogEventPropertiesByName[Name],
): Record<string, PostHogScalarProperty> => {
  const properties: Record<string, PostHogScalarProperty> = {}

  for (const [propertyName, propertyValue] of Object.entries(
    value as Record<string, PostHogScalarProperty | undefined>,
  )) {
    if (propertyValue !== undefined) {
      properties[propertyName] = propertyValue
    }
  }

  return properties
}

function captureBrowserPostHogEvent<Name extends PostHogEventName>(
  event: Name,
  properties: PostHogEventPropertiesByName[Name],
): boolean {
  if (typeof window === 'undefined' || !isInitialized || !isCapturingEnabled) {
    return false
  }

  try {
    return Boolean(posthog.capture(event, toDefinedScalarProperties(properties)))
  } catch {
    console.warn('PostHog browser event capture failed.')
    return false
  }
}

export type ClinicInquiryStartedProperties = PostHogEventPropertiesByName['clinic_inquiry_started']

export interface PostHogBrowserEventInterface {
  clinicSearchResultViewed(properties: PostHogEventPropertiesByName['clinic_search_result_viewed']): boolean
  clinicInquiryStarted(properties: ClinicInquiryStartedProperties): boolean
  clinicProfileViewed(properties: ClinicProfileViewedProperties): boolean
}

export const postHogBrowserEvents: PostHogBrowserEventInterface = {
  clinicSearchResultViewed: (properties) =>
    captureBrowserPostHogEvent('clinic_search_result_viewed', { clinic_id: properties.clinic_id }),
  clinicInquiryStarted: (properties) => captureBrowserPostHogEvent('clinic_inquiry_started', properties),
  clinicProfileViewed: (properties) => captureBrowserPostHogEvent('clinic_profile_viewed', properties),
}
