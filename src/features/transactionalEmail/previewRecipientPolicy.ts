import { z } from 'zod'
import type { HostedLettermintBinding } from './hostedConfiguration'
import { TransactionalEmailError } from './errors'
import { normalizePreviewRecipients, validatePreviewDigests } from './previewRecipients'
import { recipientAddressDigest } from './recipientBinding'

const query = z.strictObject({
  recipients: z.array(z.string()),
  legacyDigests: z.array(z.string()),
  address: z.string().optional(),
})

export function parsePreviewRecipientQuery(input: unknown) {
  const { recipients, legacyDigests, address } = query.parse(input)
  return {
    recipients: normalizePreviewRecipients(recipients),
    legacyDigests: validatePreviewDigests(legacyDigests),
    address: address === undefined ? undefined : normalizePreviewRecipients([address])[0],
  }
}

export type PreviewRecipientQuery = ReturnType<typeof parsePreviewRecipientQuery>

export function previewRecipientPolicy(binding: HostedLettermintBinding, env: Record<string, string | undefined>) {
  const keys = binding.recipientDigestKeys
  function digest(address: string, key = keys[0]!) {
    const value = recipientAddressDigest(address, key)
    if (!value) throw new TransactionalEmailError('environment-unavailable')
    return value
  }

  function approvals(recipients: string[], legacyDigests: unknown) {
    const addresses = new Set(recipients)
    const legacy = new Set(validatePreviewDigests(legacyDigests, keys))
    const digests = new Set(legacy)
    for (const address of addresses) digests.add(digest(address))
    return { addresses, legacy, digests }
  }

  const active = approvals(
    normalizePreviewRecipients(JSON.parse(env.LETTERMINT_PREVIEW_RECIPIENTS ?? '[]')),
    JSON.parse(env.LETTERMINT_PREVIEW_RECIPIENT_DIGESTS ?? '[]'),
  )
  return {
    digests: [...active.digests],
    compare({ recipients, legacyDigests, address }: PreviewRecipientQuery) {
      const saved = approvals(recipients, legacyDigests)
      const activeUnknown = new Set(active.legacy)
      const savedUnknown = new Set(saved.legacy)
      let unresolvedLegacyCount = saved.legacy.size
      let activeUnresolvedLegacyCount = active.legacy.size
      let matches = true
      for (const candidate of new Set([...saved.addresses, ...active.addresses])) {
        const variants = keys.map((key) => digest(candidate, key))
        if (variants.some((value) => active.digests.has(value)) !== variants.some((value) => saved.digests.has(value)))
          matches = false
        for (const value of variants) {
          if (activeUnknown.delete(value) && active.addresses.has(candidate)) activeUnresolvedLegacyCount--
          if (savedUnknown.delete(value) && saved.addresses.has(candidate)) unresolvedLegacyCount--
        }
      }
      if (
        matches &&
        (savedUnknown.size !== activeUnknown.size || [...savedUnknown].some((value) => !activeUnknown.has(value)))
      ) {
        // Unmatched digests under different keys could still represent the same recipient.
        const versions = new Set([...savedUnknown, ...activeUnknown].map((value) => value.split(':')[0]))
        if (savedUnknown.size && activeUnknown.size && versions.size > 1)
          throw new TransactionalEmailError('environment-unavailable')
        matches = false
      }
      const result = { matches, unresolvedLegacyCount, activeUnresolvedLegacyCount }
      if (address === undefined) return result
      const variants = keys.map((key) => digest(address, key))
      return {
        ...result,
        active: variants.some((value) => active.digests.has(value)),
        configured: variants.some((value) => saved.digests.has(value)),
        legacyBlocked: variants.some((value) => saved.legacy.has(value)),
      }
    },
  }
}
