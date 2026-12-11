import { isDeepStrictEqual } from 'node:util'
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { z } from 'zod'

import { readApprovedCatalog } from '@/globals/UiCopyDelivery/catalog'
import { resetSubmitKey } from '@/features/uiCopy/usage/passwordRecovery'
import { copyCommitPattern, copyLocales } from './contract'
import type { pilotLabelPair } from './drafts'

const labelSchema = z
  .string()
  .max(200)
  .refine((label) => {
    if (!label.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim() || /\p{Cc}/u.test(label)) return false
    try {
      return parse(label).every((part) => part.type === TYPE.literal)
    } catch {
      return false
    }
  })

export const copyEdit = z.strictObject({
  expectedCommit: z.string().regex(copyCommitPattern),
  label: labelSchema,
  locale: z.enum(copyLocales).optional(),
  key: z.literal(resetSubmitKey).optional(),
})
const prepared = z.strictObject({
  commit: z.string().regex(copyCommitPattern),
  files: z.strictObject({ de: z.string().max(400_000), en: z.string().max(400_000) }),
})
const recoveryCatalog = z.object({
  auth: z.object({ passwordRecovery: z.object({ request: z.object({ submit: z.string() }) }) }),
})

export function activeResetLabel(catalog: unknown) {
  return recoveryCatalog.parse(catalog).auth.passwordRecovery.request.submit
}

export async function prepareCopyDraft(
  origin: string,
  edit: z.infer<typeof copyEdit> & { id: string; baseCommit: string; labels?: z.infer<typeof pilotLabelPair> },
) {
  const token = process.env.UI_COPY_EDITOR_SERVICE_TOKEN
  if (!token || token.length < 32) throw new Error('Product UI Copy editor service unavailable')
  const result = await fetch(new URL('/internal/prepare', origin), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(edit),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (result.status === 409 || result.status === 422) return result.status
  if (!result.ok) throw new Error('Could not prepare Product UI Copy')
  const bundle = prepared.parse(await result.json())
  return (await originalLabelsForCopyEdit(edit.baseCommit, edit.label, bundle.files, edit.labels)) ? bundle : 422
}

export async function originalLabelsForCopyEdit(
  baseCommit: string,
  label: string,
  files: { de: string; en: string },
  labels?: z.infer<typeof pilotLabelPair>,
) {
  const [de, en] = await Promise.all([readApprovedCatalog(baseCommit, 'de'), readApprovedCatalog(baseCommit, 'en')])
  const base = { de, en }
  const original = { de: activeResetLabel(de), en: activeResetLabel(en) }
  const expected = labels ?? { de: label, en: original.en }
  try {
    for (const locale of copyLocales) {
      const comparable: unknown = JSON.parse(files[locale])
      if (activeResetLabel(comparable) !== expected[locale]) return null
      // Only the pilot's mapped field may differ, in either of the two prepared files.
      const candidate = comparable as z.infer<typeof recoveryCatalog>
      candidate.auth.passwordRecovery.request.submit = original[locale]
      if (!isDeepStrictEqual(candidate, base[locale])) return null
    }
    return original
  } catch {
    return null
  }
}

export async function readAuthorCopyEntries(origin: string, commit: string) {
  const token = process.env.UI_COPY_EDITOR_SERVICE_TOKEN
  if (!token || token.length < 32) throw new Error('Product UI Copy editor service unavailable')
  const response = await fetch(new URL('/internal/catalog', origin), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ commit }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  const entries = z.object({
    commit: z.literal(commit),
    entries: z
      .array(
        z.object({
          key: z.string(),
          values: z.object({ de: z.string(), en: z.string().nullable() }),
          description: z.string(),
          placeholders: z.array(
            z.object({ name: z.string(), type: z.string().optional(), example: z.string().optional() }),
          ),
        }),
      )
      .max(5000),
  })
  if (!response.ok) throw new Error('Could not read Product UI Copy authoring entries')
  return entries.parse(await response.json()).entries
}
