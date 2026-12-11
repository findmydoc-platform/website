import type { PayloadRequest } from 'payload'
import { countOutboxDigestVersionReferences } from './capability'
import { TransactionalEmailError } from './errors'
import {
  loadHostedLettermintBinding,
  requireVerifiedHostedBinding,
  type HostedLettermintBinding,
} from './hostedConfiguration'
import { normalizePreviewRecipients, validatePreviewDigests } from './previewRecipients'
import { runOwnedTransaction } from './transactions'

export type DigestKeyRetirementEvidence = Readonly<{
  environment: 'preview' | 'production'
  version: string
  outboxRecords: number
  previewAllowlistEntries: number
}>
export type DigestKeyRetirementApproval = Readonly<{
  environment: 'preview' | 'production'
  version: string
  fingerprint: Readonly<{ bindingId: string; sha256: string; version: string }>
}>

export class DigestKeyRetirementBlockedError extends TransactionalEmailError {
  constructor(readonly evidence: DigestKeyRetirementEvidence) {
    super('digest-key-retirement-blocked')
    this.name = 'DigestKeyRetirementBlockedError'
  }
}

function countPreviewAllowlistReferences(binding: HostedLettermintBinding, version: string) {
  if (binding.target.environment === 'production') {
    if (
      process.env.LETTERMINT_PREVIEW_RECIPIENT_DIGESTS !== undefined ||
      process.env.LETTERMINT_PREVIEW_RECIPIENTS !== undefined
    )
      throw new TransactionalEmailError('environment-unavailable')
    return 0
  }
  try {
    normalizePreviewRecipients(JSON.parse(process.env.LETTERMINT_PREVIEW_RECIPIENTS ?? '[]'))
    const legacy = validatePreviewDigests(
      JSON.parse(process.env.LETTERMINT_PREVIEW_RECIPIENT_DIGESTS ?? '[]'),
      binding.recipientDigestKeys,
    )
    return legacy.filter((digest) => digest.startsWith(version + ':')).length
  } catch {
    throw new TransactionalEmailError('environment-unavailable')
  }
}

/**
 * Returns only non-secret usage counts. Removing a key is permitted only when this proof succeeds.
 * There is deliberately no force option; forced retirement needs a separate approved migration.
 */
async function requireDigestKeyRetirementSafety(
  req: PayloadRequest,
  binding: HostedLettermintBinding,
  version: string,
): Promise<DigestKeyRetirementEvidence> {
  requireVerifiedHostedBinding(binding)
  if (!binding.recipientDigestKeys.slice(1).some((key) => key.version === version))
    throw new TransactionalEmailError('environment-unavailable')
  const previewAllowlistEntries = countPreviewAllowlistReferences(binding, version)
  const outboxRecords = await runOwnedTransaction(req, (transactionReq) =>
    countOutboxDigestVersionReferences(transactionReq, binding.target.environment, version),
  )
  const evidence = Object.freeze({
    environment: binding.target.environment,
    version,
    outboxRecords,
    previewAllowlistEntries,
  })
  if (outboxRecords || previewAllowlistEntries) throw new DigestKeyRetirementBlockedError(evidence)
  return evidence
}

/**
 * The only supported retirement path. It proves zero live references against the active hosted
 * configuration before allowing the caller to remove the reviewed fingerprint.
 */
export async function retireDigestKey(
  req: PayloadRequest,
  environment: 'preview' | 'production',
  version: string,
  retireConfiguration: (approval: DigestKeyRetirementApproval) => Promise<void> | void,
) {
  if (
    process.env.VERCEL_ENV !== environment ||
    process.env.DEPLOYMENT_ENVIRONMENT !== environment ||
    process.env.CI === 'true' ||
    process.env.NODE_ENV === 'test' ||
    typeof retireConfiguration !== 'function'
  )
    throw new TransactionalEmailError('environment-unavailable')
  const binding = loadHostedLettermintBinding(environment)
  const fingerprint = binding.credentialEvidence.previousDigestKeys.find((entry) => entry.version === version)
  if (!fingerprint) throw new TransactionalEmailError('environment-unavailable')
  const evidence = await requireDigestKeyRetirementSafety(req, binding, version)
  await retireConfiguration(Object.freeze({ environment, version, fingerprint }))
  return evidence
}
