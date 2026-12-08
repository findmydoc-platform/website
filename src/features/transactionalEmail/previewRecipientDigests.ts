import { z } from 'zod'
import { TransactionalEmailError } from './errors'

export const additionalPreviewRecipientDigestsKey = 'PREVIEW_LETTERMINT_ADDITIONAL_RECIPIENT_DIGESTS'

const digestList = z.array(z.string().regex(/^[A-Za-z0-9_-]{1,128}:[a-f0-9]{64}$/))

function parseConfiguredDigests(value: string | undefined): unknown {
  if (value === undefined) return undefined
  try {
    return JSON.parse(value)
  } catch {
    throw new TransactionalEmailError('environment-unavailable')
  }
}

export function readPreviewRecipientDigestConfiguration(env: Record<string, string | undefined>) {
  return [
    parseConfiguredDigests(env.LETTERMINT_PREVIEW_RECIPIENT_DIGESTS),
    parseConfiguredDigests(env[additionalPreviewRecipientDigestsKey]),
  ] as const
}

export function resolvePreviewRecipientDigests(
  digestKeys: readonly { version: string }[],
  primary: unknown,
  additional: unknown,
) {
  if (primary === undefined && additional !== undefined) throw new TransactionalEmailError('environment-unavailable')
  const supportedVersions = new Set(digestKeys.map(({ version }) => version))
  const validate = (input: unknown) => {
    const list = digestList.safeParse(input === undefined ? [] : input)
    if (
      !list.success ||
      new Set(list.data).size !== list.data.length ||
      list.data.some((digest) => !supportedVersions.has(digest.slice(0, digest.indexOf(':'))))
    )
      throw new TransactionalEmailError('environment-unavailable')
    return list.data
  }
  return new Set([...validate(primary), ...validate(additional)])
}
