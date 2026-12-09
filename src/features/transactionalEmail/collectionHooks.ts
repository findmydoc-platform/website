import type { CollectionBeforeDeleteHook, CollectionAfterReadHook, CollectionBeforeChangeHook } from 'payload'
import {
  consumeRetentionDelete,
  consumeEventAppend,
  requireStorageCapability,
  storageWorkerAuthority,
  storageSuppressedAcceptance,
  consumeSuppressedAcceptanceCreate,
  consumeSuppressedAcceptanceEvent,
} from './capability'
import { needsScrubbing, outgoingTerminalStates, transientFields } from './retentionPolicy'
import { commandOperationReference, validateCommand } from './commands'
import { TransactionalEmailError } from './errors'
import { providerBindingFields, validateProviderPreparation } from './providerPreparation'
import { lettermintEventMapping } from './lettermintEvent'

const providerCheckpointFields = ['latestProviderEventId', 'latestProviderEventType', 'latestProviderEventAt'] as const

export const validateStoredCommand: CollectionAfterReadHook = async ({ doc, req }) => {
  await requireStorageCapability(req)
  if (doc.commandPayload !== null && typeof doc.commandPayload !== 'undefined') validateCommand(doc.commandPayload)
  return doc
}

export const guardOutboxWrite: CollectionBeforeChangeHook = async ({ data, originalDoc, operation, req }) => {
  await requireStorageCapability(req)
  const merged = { ...originalDoc, ...data }
  const terminal = outgoingTerminalStates.includes(merged.state)
  validateProviderPreparation(merged)
  if (!terminal) {
    const command = validateCommand(merged.commandPayload)
    if (
      command.type !== merged.commandType ||
      commandOperationReference(command) !== merged.operationReference ||
      !merged.recipientAddress
    ) {
      throw new TransactionalEmailError('invalid-command')
    }
  }
  if (
    merged.state === 'prepared' &&
    ['preparedSubject', 'preparedHtml', 'preparedText', 'preparedAt'].some(
      (key) => typeof merged[key] !== 'string' || !merged[key],
    )
  )
    throw new TransactionalEmailError('access-denied')
  if (operation === 'update') {
    for (const field of [
      'commandType',
      'operationReference',
      'providerIdempotencyKey',
      'createdAt',
      'recipientDigest',
      'runtimeEnvironment',
      'deliveryDeadline',
    ]) {
      if (field in data && data[field] !== originalDoc?.[field]) throw new TransactionalEmailError('access-denied')
    }
    const authority = storageWorkerAuthority(req)
    if (!authority) throw new TransactionalEmailError('access-denied')
    if (
      providerCheckpointFields.some((field) => merged[field] !== originalDoc[field]) &&
      (authority.kind !== 'provider' ||
        !merged.providerMessageId ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(merged.latestProviderEventId ?? '') ||
        !Object.hasOwn(lettermintEventMapping, merged.latestProviderEventType ?? '') ||
        !Number.isFinite(Date.parse(merged.latestProviderEventAt ?? '')) ||
        (originalDoc.latestProviderEventAt &&
          Date.parse(merged.latestProviderEventAt) <= Date.parse(originalDoc.latestProviderEventAt)))
    )
      throw new TransactionalEmailError('access-denied')
    for (const field of [...providerBindingFields, 'providerRecipientDigest'] as const) {
      if (originalDoc[field] != null && merged[field] !== originalDoc[field])
        throw new TransactionalEmailError('access-denied')
    }
    if (
      originalDoc.preparedProviderRequest != null &&
      !terminal &&
      merged.preparedProviderRequest !== originalDoc.preparedProviderRequest
    )
      throw new TransactionalEmailError('access-denied')
    if (
      originalDoc.preparedProviderRequest == null &&
      merged.preparedProviderRequest != null &&
      (authority.kind !== 'worker' || originalDoc.attemptCount || originalDoc.scrubbedAt || merged.state !== 'prepared')
    )
      throw new TransactionalEmailError('access-denied')
    if (authority.kind === 'claim') {
      if (
        !['queued', 'prepared'].includes(originalDoc.state) ||
        (originalDoc.leaseExpiresAt && Date.parse(originalDoc.leaseExpiresAt) > authority.now()) ||
        data.leaseToken !== authority.token
      )
        throw new TransactionalEmailError('access-denied')
      if (
        Object.keys(data).some(
          (key) =>
            !['leaseToken', 'leaseExpiresAt', 'latestEventSequence', 'updatedAt'].includes(key) &&
            JSON.stringify(data[key]) !== JSON.stringify(originalDoc[key]),
        )
      )
        throw new TransactionalEmailError('access-denied')
    } else if (authority.kind === 'provider') {
      if (
        Object.keys(data).some(
          (key) =>
            ![
              'state',
              'latestEventSequence',
              'updatedAt',
              'providerMessageId',
              ...providerCheckpointFields,
              'providerAcceptedAt',
              'terminalAt',
              'scrubbedAt',
              ...Object.keys(transientFields),
            ].includes(key) && JSON.stringify(data[key]) !== JSON.stringify(originalDoc[key]),
        )
      )
        throw new TransactionalEmailError('access-denied')
      if (
        (originalDoc.providerMessageId && merged.providerMessageId !== originalDoc.providerMessageId) ||
        (originalDoc.providerAcceptedAt && merged.providerAcceptedAt !== originalDoc.providerAcceptedAt) ||
        (originalDoc.scrubbedAt && merged.scrubbedAt !== originalDoc.scrubbedAt)
      )
        throw new TransactionalEmailError('access-denied')
    } else if (authority.kind === 'sweep') {
      if (
        !needsScrubbing(originalDoc, authority.now()) ||
        merged.state !== (outgoingTerminalStates.includes(originalDoc.state) ? originalDoc.state : 'expired') ||
        Object.keys(data).some(
          (key) =>
            ![
              ...Object.keys(transientFields),
              'state',
              'terminalAt',
              'scrubbedAt',
              'latestEventSequence',
              'updatedAt',
            ].includes(key) && JSON.stringify(data[key]) !== JSON.stringify(originalDoc[key]),
        )
      )
        throw new TransactionalEmailError('access-denied')
    } else if (
      originalDoc.leaseToken !== authority.token ||
      !(Date.parse(originalDoc.leaseExpiresAt) > authority.now())
    ) {
      throw new TransactionalEmailError('access-denied')
    }
    if (originalDoc.terminalAt && merged.terminalAt !== originalDoc.terminalAt)
      throw new TransactionalEmailError('access-denied')
    if (originalDoc.firstAmbiguousAt && merged.firstAmbiguousAt !== originalDoc.firstAmbiguousAt)
      throw new TransactionalEmailError('access-denied')
    if (
      !Number.isInteger(merged.attemptCount) ||
      merged.attemptCount < originalDoc.attemptCount ||
      merged.attemptCount > 6 ||
      merged.attemptCount > originalDoc.attemptCount + 1
    )
      throw new TransactionalEmailError('access-denied')
    const allowed: Record<string, string[]> = {
      queued: ['prepared', 'suppressed', 'failed', 'expired'],
      prepared: ['accepted', 'suppressed', 'failed', 'expired'],
      accepted: authority.kind === 'provider' ? ['delivered', 'bounced', 'complained'] : [],
    }
    if (merged.state !== originalDoc.state && !allowed[originalDoc.state]?.includes(merged.state))
      throw new TransactionalEmailError('access-denied')
    if (originalDoc.preparedAt && merged.preparedAt !== originalDoc.preparedAt)
      throw new TransactionalEmailError('access-denied')
    if (
      authority.kind === 'worker' &&
      !terminal &&
      !(merged.nextAttemptAt && merged.leaseToken === null && merged.leaseExpiresAt === null) &&
      (merged.leaseToken !== originalDoc.leaseToken || merged.leaseExpiresAt !== originalDoc.leaseExpiresAt)
    )
      throw new TransactionalEmailError('access-denied')
    if (!terminal && merged.recipientAddress !== originalDoc.recipientAddress)
      throw new TransactionalEmailError('access-denied')
    if (originalDoc.preparedAt && !terminal) {
      for (const field of ['recipientAddress', 'preparedSubject', 'preparedHtml', 'preparedText', 'preparedAt']) {
        if (field in data && data[field] !== originalDoc[field]) throw new TransactionalEmailError('access-denied')
      }
    }
  } else {
    if (storageSuppressedAcceptance(req)) consumeSuppressedAcceptanceCreate(req, merged)
    else if (merged.state !== 'queued') throw new TransactionalEmailError('access-denied')
    if (
      merged.preparedProviderRequest != null ||
      providerBindingFields.some((field) => merged[field] != null) ||
      merged.providerRecipientDigest != null ||
      providerCheckpointFields.some((field) => merged[field] != null)
    )
      throw new TransactionalEmailError('access-denied')
  }
  if (
    terminal &&
    ([
      'commandPayload',
      'recipientAddress',
      'preparedSubject',
      'preparedHtml',
      'preparedText',
      'preparedProviderRequest',
      'leaseToken',
      'leaseExpiresAt',
      'nextAttemptAt',
    ].some((key) => merged[key] != null) ||
      !merged.scrubbedAt ||
      !merged.terminalAt)
  ) {
    throw new TransactionalEmailError('access-denied')
  }
  return data
}

export const guardEventWrite: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  await requireStorageCapability(req)
  if (operation !== 'create') throw new TransactionalEmailError('access-denied')
  const authority = storageWorkerAuthority(req)
  if (data.type === 'provider.replay-receipt') {
    if (
      authority?.kind !== 'provider' ||
      typeof data.providerEventId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(data.providerEventId) ||
      typeof data.providerReplayFingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/.test(data.providerReplayFingerprint) ||
      ['providerEventType', 'providerMessageId', 'sourceOccurredAt', 'attemptNumber', 'outcomeCode'].some(
        (field) => data[field] != null,
      )
    )
      throw new TransactionalEmailError('access-denied')
  } else if (data.providerReplayFingerprint != null) throw new TransactionalEmailError('access-denied')
  if (storageSuppressedAcceptance(req)) consumeSuppressedAcceptanceEvent(req, data)
  else if (authority || data.source !== 'command') {
    if (data.source !== (authority?.kind === 'provider' ? 'provider' : 'worker'))
      throw new TransactionalEmailError('access-denied')
    consumeEventAppend(req, data.outbox, data.sequence)
  } else if (data.type !== 'command.accepted' || data.sequence !== 1 || data.providerEventId != null)
    throw new TransactionalEmailError('access-denied')
  return data
}

export const guardStorageDelete: CollectionBeforeDeleteHook = async ({ req, collection, id }) => {
  await requireStorageCapability(req)
  consumeRetentionDelete(req, collection.slug, id)
}
