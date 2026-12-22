import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthData } from '@/auth/types/authTypes'

const fakeEvaluations = vi.hoisted(() => ({
  getFlag: vi.fn(),
  getFlagPayload: vi.fn(),
  only: vi.fn(),
  onlyAccessed: vi.fn(),
}))

const fakeClient = vi.hoisted(() => ({
  capture: vi.fn(),
  evaluateFlags: vi.fn(),
  flush: vi.fn(),
  getAllFlagsAndPayloads: vi.fn(),
  identify: vi.fn(),
}))

const runtimeCache = vi.hoisted(() => ({
  get: vi.fn(),
  set: vi.fn(),
}))

const getCache = vi.hoisted(() => vi.fn(() => runtimeCache))

const posthogNodeMocks = vi.hoisted(() => ({
  PostHog: vi.fn(),
}))

vi.mock('@vercel/functions', () => ({
  getCache,
}))

vi.mock('posthog-node', async (importOriginal) => ({
  ...(await importOriginal<typeof import('posthog-node')>()),
  ...posthogNodeMocks,
}))

vi.mock('@/posthog/serverConsent', () => ({
  postHogServerConsent: { resolveAnalyticsConsent: vi.fn(async () => ({ isAllowed: true })) },
}))

vi.mock('@/auth/utilities/jwtValidation', () => ({
  extractSupabaseUserData: vi.fn(),
}))

describe('PostHog API facade', () => {
  const oldEnv = process.env

  const authData: AuthData = {
    supabaseUserId: 'user-123',
    userEmail: 'clinic@example.com',
    userType: 'clinic',
    firstName: 'Ada',
    lastName: 'Lovelace',
  }

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    fakeEvaluations.getFlag.mockReturnValue(undefined)
    fakeEvaluations.getFlagPayload.mockReturnValue(undefined)
    fakeEvaluations.only.mockReturnValue(fakeEvaluations)
    fakeEvaluations.onlyAccessed.mockReturnValue(fakeEvaluations)
    fakeClient.evaluateFlags.mockResolvedValue(fakeEvaluations)
    fakeClient.flush.mockResolvedValue(undefined)
    fakeClient.getAllFlagsAndPayloads.mockResolvedValue({ featureFlagPayloads: {}, featureFlags: {} })
    runtimeCache.get.mockResolvedValue(null)
    runtimeCache.set.mockResolvedValue(undefined)
    posthogNodeMocks.PostHog.mockImplementation(function (this: Record<string, unknown>) {
      Object.assign(this, fakeClient)
    })
    process.env = {
      ...oldEnv,
      NEXT_PUBLIC_POSTHOG_HOST: 'https://eu.i.posthog.com',
      NEXT_PUBLIC_POSTHOG_KEY: 'phc_test',
      POSTHOG_FEATURE_FLAGS_SECURE_API_KEY: 'feature-flags-secure-key-for-test',
    }
  })

  afterEach(async () => {
    const { resetPostHogServerForTests } = await import('@/posthog/server')
    const { resetPostHogClientForTests } = await import('@/posthog/api')
    resetPostHogServerForTests()
    resetPostHogClientForTests()
    process.env = oldEnv
  })

  it('uses an eligible browser identifier for request targeting while keeping the host actor', async () => {
    const { createPostHogHoldingEvaluationContext, resolvePostHogHoldingRequestContext } = await import('@/posthog/api')
    const context = createPostHogHoldingEvaluationContext({ url: new URL('https://findmydoc.eu') })
    const cookie = encodeURIComponent(JSON.stringify({ distinct_id: 'selected-browser' }))
    const result = await resolvePostHogHoldingRequestContext({
      context,
      headers: new Headers({ cookie: `ph_phc_test_posthog=${cookie}` }),
    })
    expect(result.actor.distinctId).toBe('holding:findmydoc.eu')
    expect(result.context.feature_flag_browser_id).toBe('selected-browser')
  })

  it('resolves authenticated actors with stable person and group properties', async () => {
    const { resolvePostHogActor } = await import('@/posthog/api')

    const actor = await resolvePostHogActor({ authData, clinicId: 42 })

    expect(actor).toEqual({
      distinctId: 'user-123',
      email: 'clinic@example.com',
      groupProperties: { clinic: { id: '42' } },
      groups: { clinic: '42' },
      isAuthenticated: true,
      personProperties: {
        email: 'clinic@example.com',
        first_name: 'Ada',
        is_authenticated: 'true',
        last_name: 'Lovelace',
        user_type: 'clinic',
      },
      userType: 'clinic',
    })
  })

  it('exposes raw evaluation provenance without changing the default flag contract', async () => {
    const { evaluatePostHogFlags } = await import('@/posthog/api')
    const actor = {
      distinctId: 'holding:findmydoc.eu',
      isAuthenticated: false,
      personProperties: { is_authenticated: 'false', user_type: 'anonymous' },
      userType: 'anonymous' as const,
    }

    fakeClient.getAllFlagsAndPayloads.mockResolvedValueOnce({
      featureFlagPayloads: {},
      featureFlags: { 'temporary-landing-mode': false },
    })
    const evaluatedFalse = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])
    expect(evaluatedFalse.isEnabled('temporary-landing-mode')).toBe(false)
    expect(evaluatedFalse.getEvaluation('temporary-landing-mode')).toEqual({ status: 'evaluated', value: false })

    fakeClient.getAllFlagsAndPayloads.mockResolvedValueOnce({ featureFlagPayloads: {}, featureFlags: {} })
    const unavailable = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])
    expect(unavailable.isEnabled('temporary-landing-mode')).toBe(false)
    expect(unavailable.getEvaluation('temporary-landing-mode')).toEqual({ status: 'unavailable', reason: 'missing' })

    fakeClient.getAllFlagsAndPayloads.mockResolvedValueOnce({
      featureFlagPayloads: {},
      featureFlags: { 'temporary-landing-mode': 1 },
    })
    const invalid = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])
    expect(invalid.isEnabled('temporary-landing-mode')).toBe(false)
    expect(invalid.getEvaluation('temporary-landing-mode')).toEqual({ status: 'unavailable', reason: 'invalid' })

    fakeClient.getAllFlagsAndPayloads.mockRejectedValueOnce(new Error('provider response contains synthetic details'))
    const failed = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])
    expect(failed.isEnabled('temporary-landing-mode')).toBe(false)
    expect(failed.getEvaluation('temporary-landing-mode')).toEqual({ status: 'unavailable', reason: 'error' })
  })

  it('creates stable host-only identity and context for Holding evaluations', async () => {
    const { createPostHogHoldingEvaluationContext, resolvePostHogHoldingFlagActor } = await import('@/posthog/api')
    const context = createPostHogHoldingEvaluationContext({
      url: new URL('https://FindMyDoc.eu/posts/example?x=1'),
      env: { NODE_ENV: 'test' },
    })

    expect(context).toEqual({
      feature_flag_site_host: 'findmydoc.eu',
      feature_flag_environment: 'test',
      feature_flag_browser_id: '',
      feature_flag_user_id: '',
      feature_flag_user_type: '',
    })
    expect(resolvePostHogHoldingFlagActor(context).distinctId).toBe('holding:findmydoc.eu')
  })

  it('uses code defaults when local evaluation is not configured', async () => {
    delete process.env.POSTHOG_FEATURE_FLAGS_SECURE_API_KEY

    const { evaluatePostHogFlags, resolvePostHogActor } = await import('@/posthog/api')
    const actor = await resolvePostHogActor({ authData })
    const flags = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])

    expect(flags.isEnabled('temporary-landing-mode')).toBe(false)
    expect(flags.getEvaluation('temporary-landing-mode')).toEqual({
      status: 'unavailable',
      reason: 'not-configured',
    })
    expect(fakeClient.evaluateFlags).not.toHaveBeenCalled()
    expect(fakeClient.getAllFlagsAndPayloads).not.toHaveBeenCalled()
  })

  it('evaluates requested flags locally and exposes a stable snapshot', async () => {
    fakeClient.getAllFlagsAndPayloads.mockResolvedValue({
      featureFlagPayloads: { 'temporary-landing-mode': { message: 'enabled' } },
      featureFlags: { 'temporary-landing-mode': true },
    })

    const { evaluatePostHogFlags, resolvePostHogActor } = await import('@/posthog/api')
    const actor = await resolvePostHogActor({ authData })
    const flags = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])

    expect(flags.isEnabled('temporary-landing-mode')).toBe(true)
    expect(flags.getPayload('temporary-landing-mode', { message: 'fallback' })).toEqual({ message: 'enabled' })
    expect(fakeClient.getAllFlagsAndPayloads).toHaveBeenCalledWith('user-123', {
      disableGeoip: true,
      flagKeys: ['temporary-landing-mode'],
      groupProperties: undefined,
      groups: undefined,
      onlyEvaluateLocally: true,
      personProperties: {
        email: 'clinic@example.com',
        first_name: 'Ada',
        is_authenticated: 'true',
        last_name: 'Lovelace',
        user_type: 'clinic',
      },
    })
    expect(fakeClient.evaluateFlags).not.toHaveBeenCalled()
    expect(fakeClient.capture).not.toHaveBeenCalled()
  })

  it('passes strict request context into local flag evaluation', async () => {
    const { evaluatePostHogFlags, resolvePostHogActor } = await import('@/posthog/api')
    const actor = await resolvePostHogActor({ authData })

    await evaluatePostHogFlags(actor, ['temporary-landing-mode'], {
      context: {
        feature_flag_site_host: 'preview.findmydoc.eu',
      },
    })

    expect(fakeClient.getAllFlagsAndPayloads).toHaveBeenCalledWith('user-123', {
      disableGeoip: true,
      flagKeys: ['temporary-landing-mode'],
      groupProperties: undefined,
      groups: undefined,
      onlyEvaluateLocally: true,
      personProperties: {
        email: 'clinic@example.com',
        feature_flag_site_host: 'preview.findmydoc.eu',
        first_name: 'Ada',
        is_authenticated: 'true',
        last_name: 'Lovelace',
        user_type: 'clinic',
      },
    })
  })

  it('separates in-flight flag evaluations by host context', async () => {
    const pendingResolutions: Array<
      (value: { featureFlagPayloads: Record<string, unknown>; featureFlags: Record<string, unknown> }) => void
    > = []
    fakeClient.getAllFlagsAndPayloads.mockImplementation(
      () =>
        new Promise((resolve) => {
          pendingResolutions.push(resolve)
        }),
    )

    const { evaluatePostHogFlags, resolvePostHogActor } = await import('@/posthog/api')
    const actor = await resolvePostHogActor({ authData })
    const firstEvaluation = evaluatePostHogFlags(actor, ['temporary-landing-mode'], {
      context: {
        feature_flag_site_host: 'findmydoc.eu',
      },
    })
    const secondEvaluation = evaluatePostHogFlags(actor, ['temporary-landing-mode'], {
      context: {
        feature_flag_site_host: 'preview.findmydoc.eu',
      },
    })

    expect(fakeClient.getAllFlagsAndPayloads).toHaveBeenCalledTimes(2)
    pendingResolutions.forEach((resolve) => resolve({ featureFlagPayloads: {}, featureFlags: {} }))

    await Promise.all([firstEvaluation, secondEvaluation])
  })

  it('keeps the regular PostHog server client free of local-evaluation polling', async () => {
    const { getPostHogServer } = await import('@/posthog/server')

    getPostHogServer()

    expect(posthogNodeMocks.PostHog).toHaveBeenCalledWith(
      'phc_test',
      expect.not.objectContaining({
        enableLocalEvaluation: true,
        personalApiKey: 'feature-flags-secure-key-for-test',
      }),
    )
  })

  it('configures the PostHog feature flag client for 120 second local-evaluation polling', async () => {
    const {
      getPostHogFeatureFlagServer,
      POSTHOG_FEATURE_FLAGS_IDLE_SHUTDOWN_MS,
      POSTHOG_FEATURE_FLAGS_POLLING_INTERVAL_MS,
    } = await import('@/posthog/server')

    getPostHogFeatureFlagServer()

    expect(POSTHOG_FEATURE_FLAGS_POLLING_INTERVAL_MS).toBe(120_000)
    expect(POSTHOG_FEATURE_FLAGS_IDLE_SHUTDOWN_MS).toBe(150_000)
    expect(posthogNodeMocks.PostHog).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({
        enableLocalEvaluation: true,
        featureFlagsPollingInterval: 120_000,
        personalApiKey: 'feature-flags-secure-key-for-test',
        strictLocalEvaluation: true,
      }),
    )
  })

  it('attaches the Vercel runtime cache provider to the feature flag client on Vercel', async () => {
    process.env.VERCEL = '1'

    const { getPostHogFeatureFlagServer } = await import('@/posthog/server')

    getPostHogFeatureFlagServer()

    expect(getCache).toHaveBeenCalledWith({ namespace: 'posthog-feature-flags' })
    expect(posthogNodeMocks.PostHog).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({
        flagDefinitionCacheProvider: expect.objectContaining({
          getFlagDefinitions: expect.any(Function),
          onFlagDefinitionsReceived: expect.any(Function),
          shouldFetchFlagDefinitions: expect.any(Function),
        }),
      }),
    )
  })

  it('registers business events with static snake_case names', async () => {
    const { POSTHOG_EVENT_REGISTRY } = await import('@/posthog/events')

    const eventNames = Object.keys(POSTHOG_EVENT_REGISTRY)

    expect(eventNames).toEqual(expect.arrayContaining(['clinic_profile_viewed', 'clinic_search_result_viewed']))
    expect(eventNames.every((eventName) => /^[a-z0-9_]+$/.test(eventName))).toBe(true)
  })

  it('derives the clinic reporting query catalog from the registered event taxonomy', async () => {
    const { CLINIC_DASHBOARD_REPORTING_QUERY_CATALOG } = await import('@/posthog/api')
    const { POSTHOG_EVENT_REGISTRY } = await import('@/posthog/events')

    const events = CLINIC_DASHBOARD_REPORTING_QUERY_CATALOG.events

    expect(events).toMatchObject({
      profileViewed: 'clinic_profile_viewed',
      searchResultViewed: 'clinic_search_result_viewed',
    })
    expect(Object.values(events).every((eventName) => Object.hasOwn(POSTHOG_EVENT_REGISTRY, eventName))).toBe(true)
    expect(Object.isFrozen(CLINIC_DASHBOARD_REPORTING_QUERY_CATALOG)).toBe(true)
    expect(Object.isFrozen(CLINIC_DASHBOARD_REPORTING_QUERY_CATALOG.events)).toBe(true)
  })

  it('captures server events through the typed event interface with the already evaluated flag snapshot', async () => {
    fakeClient.getAllFlagsAndPayloads.mockResolvedValue({
      featureFlagPayloads: {},
      featureFlags: { 'temporary-landing-mode': true },
    })

    const { evaluatePostHogFlags, postHogServerEvents, resolvePostHogActor } = await import('@/posthog/api')
    const { POSTHOG_EVENT_REGISTRY } = await import('@/posthog/events')
    const actor = await resolvePostHogActor({ authData })
    const flags = await evaluatePostHogFlags(actor, ['temporary-landing-mode'])
    const onboardingEvent = Object.entries(POSTHOG_EVENT_REGISTRY).find(([, definition]) =>
      definition.description.includes('clinic partner contact request'),
    )?.[0]

    await postHogServerEvents.clinicOnboardingInterestCreated({
      actor,
      analyticsConsent: { isAllowed: true },
      flush: true,
      flagKeys: ['temporary-landing-mode'],
      flags,
      properties: {
        form_slug: 'public-contact',
        page_path: '/partners/clinics',
        source_route: 'clinic_partners',
      },
    })

    const capturedFlags = fakeClient.capture.mock.calls[0]?.[0]?.flags
    expect(capturedFlags?._getEventProperties()).toEqual({
      $active_feature_flags: ['temporary-landing-mode'],
      '$feature/temporary-landing-mode': true,
    })
    expect(fakeClient.capture).toHaveBeenCalledWith({
      distinctId: 'user-123',
      event: onboardingEvent,
      flags: capturedFlags,
      groups: undefined,
      properties: {
        form_slug: 'public-contact',
        page_path: '/partners/clinics',
        source_route: 'clinic_partners',
      },
    })
    expect(fakeClient.flush).toHaveBeenCalledTimes(1)
  })

  it('skips server business events without analytics consent', async () => {
    const { postHogServerEvents, resolvePostHogActor } = await import('@/posthog/api')
    const actor = await resolvePostHogActor({ authData })

    await postHogServerEvents.clinicOnboardingInterestCreated({
      actor,
      analyticsConsent: { isAllowed: false },
      flush: true,
      properties: {
        form_slug: 'public-contact',
        page_path: '/partners/clinics',
        source_route: 'clinic_partners',
      },
    })

    expect(fakeClient.capture).not.toHaveBeenCalled()
    expect(fakeClient.flush).not.toHaveBeenCalled()
  })
})
