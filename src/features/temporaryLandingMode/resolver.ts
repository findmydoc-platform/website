import {
  createPostHogHoldingEvaluationContext,
  evaluatePostHogFlags,
  resolvePostHogHoldingFlagActor,
  resolvePostHogHoldingRequestContext,
  type PostHogFlagEvaluation,
} from '@/posthog/api'
import { fallbackConsoleLogger } from '@/utilities/logging/consoleLogger'
import { createScopedLogger } from '@/utilities/logging/shared'

export type PublicSiteMode = 'full' | 'holding'

export type HoldingModeFallbackReason =
  | 'error'
  | 'invalid'
  | 'invalid-fallback-configuration'
  | 'invalid-output'
  | 'missing'
  | 'missing-fallback-configuration'
  | 'not-configured'
  | 'unsupported-runtime'

export type HoldingModeDecision =
  | { mode: PublicSiteMode; source: 'posthog' }
  | { mode: PublicSiteMode; reason: HoldingModeFallbackReason; source: 'deployment-fallback' }

type HoldingModeEnvironment = Record<string, string | undefined>

const FALLBACK_FLAG_KEY = 'temporary-landing-mode' as const
const logger = createScopedLogger(fallbackConsoleLogger, {
  component: 'temporary-landing-mode',
  scope: 'public-site.mode',
})

const resolveFallback = (env: HoldingModeEnvironment, reason: HoldingModeFallbackReason): HoldingModeDecision => {
  const configuredMode = env.PUBLIC_SITE_FALLBACK_MODE?.trim()
  const validMode = configuredMode === 'holding' || configuredMode === 'full'
  const mode: PublicSiteMode = validMode ? configuredMode : 'holding'
  const fallbackReason = !configuredMode
    ? 'missing-fallback-configuration'
    : validMode
      ? reason
      : 'invalid-fallback-configuration'

  logger.warn(
    {
      event: 'public_site.mode_fallback',
      mode,
      reason: fallbackReason,
      source: 'deployment-fallback',
    },
    'Public site mode uses deployment fallback',
  )

  return {
    mode,
    reason: fallbackReason,
    source: 'deployment-fallback',
  }
}

const resolveEvaluation = (evaluation: PostHogFlagEvaluation): HoldingModeDecision | null => {
  if (evaluation.status === 'unavailable') return null
  if (typeof evaluation.value !== 'boolean') return null

  return {
    mode: evaluation.value ? 'holding' : 'full',
    source: 'posthog',
  }
}

function holdingFlagEnvironment(url: Pick<URL, 'hostname' | 'href'>, env: HoldingModeEnvironment) {
  if (
    env.E2E_RUNTIME_POLICY === 'temporary-landing' &&
    env.NODE_ENV === 'development' &&
    env.DEPLOYMENT_ENVIRONMENT === 'test' &&
    env.NEXT_PUBLIC_DEPLOYMENT_ENV === 'test' &&
    env.VERCEL_ENV === 'test' &&
    env.VERCEL_TARGET_ENV === 'test' &&
    env.NEXT_PUBLIC_VERCEL_ENV === 'test' &&
    !env.PLAYWRIGHT_BASE_URL &&
    !env.VERCEL &&
    !env.VERCEL_DEPLOYMENT_ID &&
    env.RELEASE_VERSION === undefined &&
    env.HOSTNAME === 'localhost' &&
    url.hostname === 'localhost' &&
    env.PORT &&
    env.NEXT_PUBLIC_SERVER_URL === `http://localhost:${env.PORT}` &&
    url.href.startsWith(`${env.NEXT_PUBLIC_SERVER_URL}/`)
  )
    return { DEPLOYMENT_ENVIRONMENT: 'production' }
  return env
}

export const resolveHoldingMode = async (
  url: Pick<URL, 'hostname' | 'href' | 'pathname'>,
  env: HoldingModeEnvironment = process.env,
  headers?: Headers,
  getVerifiedUser?: () => Promise<{ id: string; app_metadata: Record<string, unknown> } | null>,
): Promise<HoldingModeDecision> => {
  const hostContext = createPostHogHoldingEvaluationContext({ url, env: holdingFlagEnvironment(url, env) })
  const { actor, context } = headers
    ? await resolvePostHogHoldingRequestContext({ context: hostContext, headers, getVerifiedUser })
    : { actor: resolvePostHogHoldingFlagActor(hostContext), context: hostContext }

  try {
    const flags = await evaluatePostHogFlags(actor, [FALLBACK_FLAG_KEY], { context })
    const decision = resolveEvaluation(flags.getEvaluation(FALLBACK_FLAG_KEY))
    if (decision) return decision

    const evaluation = flags.getEvaluation(FALLBACK_FLAG_KEY)
    const reason = evaluation.status === 'unavailable' ? evaluation.reason : 'invalid-output'
    return resolveFallback(env, reason)
  } catch {
    return resolveFallback(env, 'error')
  }
}
