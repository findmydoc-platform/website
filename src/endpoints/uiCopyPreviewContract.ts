import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import packagedGerman from '@findmydoc-platform/ui-copy/de.json' with { type: 'json' }
import packagedEnglish from '@findmydoc-platform/ui-copy/en.json' with { type: 'json' }
import { type MessageFormatElement, parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { AbstractIntlMessages } from 'next-intl'
import type { PayloadRequest } from 'payload'
import { z } from 'zod'

const issuer = 'https://token.actions.githubusercontent.com'
const githubKeys = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks'))
const subject = 'repo:findmydoc-platform@182466520/ui-copy@1463808616:ref:refs/heads/main'
const commitPattern = /^[a-f0-9]{40}$/

const workflow = z.object({
  repository: z.literal('findmydoc-platform/ui-copy'),
  repository_id: z.literal('1463808616'),
  repository_owner_id: z.literal('182466520'),
  ref: z.literal('refs/heads/main'),
  event_name: z.literal('workflow_dispatch'),
  workflow_ref: z.literal('findmydoc-platform/ui-copy/.github/workflows/initialize-preview.yml@refs/heads/main'),
  environment: z.never().optional(),
  run_attempt: z.literal('1'),
})

const catalog = z.strictObject({
  commit: z.string().regex(commitPattern),
  files: z.strictObject({ de: z.string(), en: z.string() }),
})

function placeholders(message: string): Set<string> {
  const inputs = new Set<string>()
  function visit(elements: MessageFormatElement[]) {
    for (const element of elements) {
      if (element.type === TYPE.literal || element.type === TYPE.pound) continue
      const kind = element.type === TYPE.plural ? element.pluralType : element.type
      inputs.add(`${kind}:${element.value}`)
      if (element.type === TYPE.tag) visit(element.children)
      if (element.type === TYPE.plural || element.type === TYPE.select) {
        for (const option of Object.values(element.options)) visit(option.value)
      }
    }
  }
  visit(parse(message, { requiresOtherClause: true }))
  return inputs
}

function compatible<T extends AbstractIntlMessages | string>(value: unknown, packaged: T): value is T {
  if (typeof packaged === 'string') {
    return (
      typeof value === 'string' &&
      value.trim().length > 0 &&
      (value === packaged || isDeepStrictEqual(placeholders(value), placeholders(packaged)))
    )
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const entries = Object.entries(packaged)
  return (
    Object.keys(value).length === entries.length &&
    entries.every(
      ([key, child]) => Object.hasOwn(value, key) && compatible((value as Record<string, unknown>)[key], child),
    )
  )
}

function visibleLabel(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

export async function authorizeUiCopyPreview(req: PayloadRequest): Promise<Response | z.infer<typeof catalog>> {
  // Bearer credentials go through the Website's Supabase authentication strategy.
  const token = req.headers.get('authorization')?.match(/^GitHubOIDC (\S+)$/)?.[1]
  const workflowSha = process.env.UI_COPY_PREVIEW_WORKFLOW_SHA
  const operatorId = process.env.UI_COPY_PREVIEW_OPERATOR_ID
  if (!token || !workflowSha || !commitPattern.test(workflowSha) || !operatorId || !/^[1-9]\d*$/.test(operatorId)) {
    return new Response(null, { status: 403 })
  }

  const verified = await jwtVerify(token, githubKeys, {
    algorithms: ['RS256'],
    issuer,
    subject,
    requiredClaims: ['exp', 'iat', 'aud'],
  }).catch(() => null)
  if (
    !verified ||
    !workflow.safeParse(verified.payload).success ||
    verified.payload.sha !== workflowSha ||
    verified.payload.workflow_sha !== workflowSha ||
    verified.payload.actor_id !== operatorId
  ) {
    return new Response(null, { status: 403 })
  }

  const parsed = catalog.safeParse(await req.json?.().catch(() => undefined))
  if (!parsed.success) return new Response(null, { status: 400 })

  const {
    commit,
    files: { de, en },
  } = parsed.data
  const digest = createHash('sha256')
    .update(JSON.stringify({ commit, files: { de, en } }))
    .digest('hex')
  if (verified.payload.aud !== 'findmydoc:ui-copy:initialize-preview:' + digest) {
    return new Response(null, { status: 403 })
  }

  if (!compatibleWithPreviewBuild({ de, en })) return new Response(null, { status: 422 })
  const german: typeof packagedGerman = JSON.parse(de)
  const label = visibleLabel(german.auth.passwordRecovery.request.submit)
  if (!label || label === visibleLabel(packagedGerman.auth.passwordRecovery.request.submit)) {
    return new Response(null, { status: 422 })
  }

  return parsed.data
}

export function compatibleWithPreviewBuild({ de, en }: { de: string; en: string }) {
  try {
    const german: unknown = JSON.parse(de)
    const english: unknown = JSON.parse(en)
    // The shared layout keeps the consent controls mounted when visitors leave the reset route.
    return (
      compatible(german, packagedGerman) &&
      compatible(english, packagedEnglish) &&
      isDeepStrictEqual(german.cookieConsent, packagedGerman.cookieConsent) &&
      isDeepStrictEqual(english.cookieConsent, packagedEnglish.cookieConsent)
    )
  } catch {
    return false
  }
}
