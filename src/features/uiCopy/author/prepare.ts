import { isDeepStrictEqual } from 'node:util'
import { parse, TYPE } from '@formatjs/icu-messageformat-parser'
import { z } from 'zod'

import { readApprovedCatalog } from '@/globals/UiCopyDelivery/catalog'
import { copyCommitPattern } from './contract'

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

export const copyEdit = z.strictObject({ expectedCommit: z.string().regex(copyCommitPattern), label: labelSchema })
const prepared = z.strictObject({
  commit: z.string().regex(copyCommitPattern),
  files: z.strictObject({ de: z.string().max(400_000), en: z.string().max(400_000) }),
})
const germanResetLabel = z.object({
  auth: z.object({ passwordRecovery: z.object({ request: z.object({ submit: z.string() }) }) }),
})

export function activeResetLabel(catalog: unknown) {
  return germanResetLabel.parse(catalog).auth.passwordRecovery.request.submit
}

export async function prepareCopyDraft(
  origin: string,
  edit: z.infer<typeof copyEdit> & { id: string; baseCommit: string },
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
  return (await originalLabelForCopyEdit(edit.baseCommit, edit.label, bundle.files)) !== null ? bundle : 422
}

export async function originalLabelForCopyEdit(baseCommit: string, label: string, files: { de: string; en: string }) {
  const [german, english] = await Promise.all([
    readApprovedCatalog(baseCommit, 'de'),
    readApprovedCatalog(baseCommit, 'en'),
  ])
  const baseLabel = activeResetLabel(german)
  try {
    const editedGerman: unknown = JSON.parse(files.de)
    const editedEnglish: unknown = JSON.parse(files.en)
    if (activeResetLabel(editedGerman) !== label || !isDeepStrictEqual(editedEnglish, english)) return null

    // The pilot may change exactly one German field. Retain the approved catalog structure.
    const comparable = editedGerman as { auth: { passwordRecovery: { request: { submit: string } } } }
    comparable.auth.passwordRecovery.request.submit = baseLabel
    return isDeepStrictEqual(comparable, german) ? baseLabel : null
  } catch {
    return null
  }
}
