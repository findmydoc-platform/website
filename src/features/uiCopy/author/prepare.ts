import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { z } from 'zod'

import { readDraftCatalog } from '@/globals/UiCopyDelivery/catalog'
import { messageArguments } from '@/features/uiCopy/messageArguments'
import { readCopyDraftBase, type CopyDraftBase } from './base'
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

const keySchema = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+$/)
  .refine((key) => key.split('.').every((part) => !['__proto__', 'prototype', 'constructor'].includes(part)))
const messageSchema = z
  .string()
  .max(4000)
  .refine(
    (label) =>
      label.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim() && !/\p{Cc}/u.test(label.replace(/[\n\t]/g, '')),
  )
const mappedEdit = z.strictObject({
  expectedCommit: z.string().regex(copyCommitPattern),
  key: keySchema,
  locale: z.enum(copyLocales),
  label: messageSchema,
})
const legacyEdit = z.strictObject({
  expectedCommit: z.string().regex(copyCommitPattern),
  label: labelSchema,
  locale: z.enum(copyLocales).optional(),
  key: z.never().optional(),
})
export const copyEdit = z.union([mappedEdit, legacyEdit])

type PreparedFiles = { de: string; en: string }
type DraftEdit = CopyDraftBase & { id: string }
export function catalogDigests(files: PreparedFiles) {
  return {
    de: createHash('sha256').update(files.de).digest('hex'),
    en: createHash('sha256').update(files.en).digest('hex'),
  }
}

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

async function requestPreparation(
  origin: string,
  edit: DraftEdit &
    z.infer<typeof copyEdit> & {
      labels?: z.infer<typeof pilotLabelPair>
    },
) {
  const token = process.env.UI_COPY_EDITOR_SERVICE_TOKEN
  if (!token || token.length < 32) throw new Error('Product UI Copy editor service unavailable')
  const result = await fetch(new URL('/internal/prepare', origin), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ...edit, baseSource: undefined }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (result.status === 409 || result.status === 422) return result.status
  if (!result.ok) throw new Error('Could not prepare Product UI Copy')
  return prepared.parse(await result.json())
}

export async function prepareCopyDraft(
  origin: string,
  edit: DraftEdit & z.infer<typeof legacyEdit> & { labels?: z.infer<typeof pilotLabelPair> },
) {
  const bundle = await requestPreparation(origin, edit)
  if (typeof bundle === 'number') return bundle
  return (await originalLabelsForCopyEdit(edit.id, edit, edit.label, bundle.files, edit.labels)) ? bundle : 422
}

function messageSlot(data: unknown, key: string) {
  const path = key.split('.')
  const property = path.pop()!
  const record = (value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
  let owner = record(data)
  for (const segment of path) {
    owner = owner && Object.hasOwn(owner, segment) ? record(owner[segment]) : undefined
  }
  if (!owner || !Object.hasOwn(owner, property) || typeof owner[property] !== 'string') return null
  return { owner, property, value: owner[property] }
}

export async function prepareMappedCopyDraft(origin: string, edit: DraftEdit & z.infer<typeof mappedEdit>) {
  const { id, expectedCommit, baseCommit, key, locale, label } = edit
  const read = (language: (typeof copyLocales)[number]) =>
    expectedCommit === baseCommit
      ? readCopyDraftBase(id, edit, language)
      : readDraftCatalog(id, expectedCommit, language)
  const [de, en, entries] = await Promise.all([
    read('de'),
    read('en'),
    readAuthorCopyEntries(origin, expectedCommit, key),
  ])
  const { values } = entries.find((entry) => entry.key === key) ?? {}
  const german = messageSlot(de, key)
  const english = messageSlot(en, key)
  if (!values || !german || !english || values.de !== german.value || (values.en ?? values.de) !== english.value) {
    return 422
  }
  const slots = { de: german, en: english }
  const selected = slots[locale]
  try {
    if (!isDeepStrictEqual(messageArguments(label), messageArguments(selected.value))) return 422
  } catch {
    return 422
  }

  selected.owner[selected.property] = label
  if (locale === 'de' && values.en === null) english.owner[english.property] = label

  const result = await requestPreparation(origin, edit)
  if (typeof result === 'number') return result
  if (result.commit === expectedCommit && values[locale] !== label) return 422
  try {
    return isDeepStrictEqual(JSON.parse(result.files.de), de) && isDeepStrictEqual(JSON.parse(result.files.en), en)
      ? result
      : 422
  } catch {
    return 422
  }
}

export async function originalLabelsForCopyEdit(
  id: string,
  base: CopyDraftBase,
  label: string,
  files: { de: string; en: string },
  labels?: z.infer<typeof pilotLabelPair>,
) {
  const [de, en] = await Promise.all([readCopyDraftBase(id, base, 'de'), readCopyDraftBase(id, base, 'en')])
  const catalogs = { de, en }
  const original = { de: activeResetLabel(de), en: activeResetLabel(en) }
  const expected = labels ?? { de: label, en: original.en }
  try {
    for (const locale of copyLocales) {
      const comparable: unknown = JSON.parse(files[locale])
      if (activeResetLabel(comparable) !== expected[locale]) return null
      // Only the pilot's mapped field may differ, in either of the two prepared files.
      const candidate = comparable as z.infer<typeof recoveryCatalog>
      candidate.auth.passwordRecovery.request.submit = original[locale]
      if (!isDeepStrictEqual(candidate, catalogs[locale])) return null
    }
    return original
  } catch {
    return null
  }
}

export async function readAuthorCopyEntries(origin: string, commit: string, key?: string) {
  const token = process.env.UI_COPY_EDITOR_SERVICE_TOKEN
  if (!token || token.length < 32) throw new Error('Product UI Copy editor service unavailable')
  const response = await fetch(new URL('/internal/catalog', origin), {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ commit, key }),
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
