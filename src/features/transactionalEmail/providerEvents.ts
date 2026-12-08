import { createLocalReq, type PayloadRequest } from 'payload'
import { authorizeEventAppends, openStorageCapability } from './capability'
import { runOwnedTransaction } from './transactions'
import { lettermintEventMapping, requireVerifiedLettermintEvent, type VerifiedLettermintEvent } from './lettermintEvent'
import { deletionEligible, transientFields } from './retentionPolicy'
import type { WebhookDeadline } from './webhookDeadline'

/** Private verified-event transaction. Correlation, replay comparison and every effect share its commit. */
export async function applyLettermintEvent(
  req: PayloadRequest,
  verified: VerifiedLettermintEvent,
  deadline: WebhookDeadline,
) {
  requireVerifiedLettermintEvent(verified)
  deadline.check()
  const { envelope: event, environment } = verified
  const metadata = event.data.metadata
  const operationId = metadata?.operation_id
  // Payload's current operation identifiers are positive PostgreSQL int4 values.
  if (!operationId || !/^[1-9][0-9]*$/.test(operationId) || Number(operationId) > 2147483647)
    return 'provider-event-unmatched'
  return runOwnedTransaction(
    req,
    async (_, transactionID) => {
      const capability = openStorageCapability(transactionID, { kind: 'provider', token: '', now: Date.now })
      try {
        const internalReq = await createLocalReq(
          { context: capability.context, req: { transactionID: Promise.resolve(transactionID) } },
          req.payload,
        )
        await deadline.beforeOperation(internalReq, transactionID)
        const {
          docs: [found],
        } = await req.payload.find({
          collection: 'transactionalEmailOutbox',
          req: internalReq,
          depth: 0,
          limit: 1,
          where: { id: { equals: Number(operationId) } },
        })
        if (!found || deletionEligible(found, Date.now())) return 'provider-event-unmatched'
        let record = found
        const messageId = event.data.message_id
        if (
          record.runtimeEnvironment !== environment ||
          metadata?.environment !== environment ||
          record.commandType !== metadata.command_type ||
          record.providerTeamId !== event.context.team_id ||
          record.providerProjectId !== event.context.project_id ||
          record.providerRouteId !== event.context.route_id ||
          (verified.recipientDigestCandidates !== undefined &&
            (!record.providerRecipientDigest ||
              !verified.recipientDigestCandidates.includes(record.providerRecipientDigest))) ||
          (messageId && record.providerMessageId && record.providerMessageId !== messageId)
        )
          return 'provider-event-mismatch'
        if (!Object.hasOwn(lettermintEventMapping, event.event) || !messageId) return 'provider-event-ignored'
        const type = lettermintEventMapping[event.event as keyof typeof lettermintEventMapping]

        await deadline.beforeOperation(internalReq, transactionID)
        const {
          docs: [checkpointOwner],
        } = await req.payload.find({
          collection: 'transactionalEmailOutbox',
          req: internalReq,
          depth: 0,
          limit: 1,
          select: { latestProviderEventType: true, latestProviderEventAt: true, providerMessageId: true },
          where: { latestProviderEventId: { equals: event.id } },
        })
        if (checkpointOwner)
          return checkpointOwner.id === record.id &&
            checkpointOwner.latestProviderEventType === event.event &&
            checkpointOwner.latestProviderEventAt === event.timestamp &&
            checkpointOwner.providerMessageId === messageId
            ? 'provider-event-duplicate'
            : 'provider-event-mismatch'

        await deadline.beforeOperation(internalReq, transactionID)
        const {
          docs: [legacyReplay],
        } = await req.payload.find({
          collection: 'transactionalEmailEvents',
          req: internalReq,
          depth: 0,
          limit: 1,
          select: { outbox: true, providerEventType: true, providerMessageId: true, sourceOccurredAt: true },
          where: { providerEventId: { equals: event.id } },
        })
        if (legacyReplay)
          return legacyReplay.outbox === record.id &&
            legacyReplay.providerEventType === event.event &&
            legacyReplay.sourceOccurredAt === event.timestamp &&
            legacyReplay.providerMessageId === messageId
            ? 'provider-event-duplicate'
            : 'provider-event-mismatch'

        // Legacy rows can be newer after application rollback. They share the outbox retention deadline.
        await deadline.beforeOperation(internalReq, transactionID)
        const {
          docs: [latestLegacyEvent],
        } = await req.payload.find({
          collection: 'transactionalEmailEvents',
          req: internalReq,
          depth: 0,
          limit: 1,
          sort: '-sourceOccurredAt',
          select: { sourceOccurredAt: true },
          where: {
            outbox: { equals: record.id },
            providerEventType: { in: Object.keys(lettermintEventMapping) },
            sourceOccurredAt: record.latestProviderEventAt
              ? { greater_than: record.latestProviderEventAt }
              : { exists: true },
          },
        })
        const latestOccurredAt = latestLegacyEvent?.sourceOccurredAt ?? record.latestProviderEventAt
        const advancesCheckpoint = !latestOccurredAt || Date.parse(event.timestamp) > Date.parse(latestOccurredAt)

        const recoveredPreparedOperation = record.state === 'prepared'
        if (recoveredPreparedOperation) {
          const rejected = type === 'provider.suppressed' || type === 'provider.policy-rejected'
          const timestamp = new Date(Date.now()).toISOString()
          const sequence = record.latestEventSequence
          await deadline.beforeOperation(internalReq, transactionID)
          record = await req.payload.update({
            collection: 'transactionalEmailOutbox',
            req: internalReq,
            id: record.id,
            depth: 0,
            data: {
              ...transientFields,
              state: rejected ? 'failed' : 'accepted',
              providerMessageId: messageId,
              ...(!rejected ? { providerAcceptedAt: timestamp } : {}),
              terminalAt: timestamp,
              scrubbedAt: timestamp,
              latestEventSequence: sequence + 2,
            },
          })
          authorizeEventAppends(internalReq, record.id, [sequence + 1, sequence + 2])
          const types = [rejected ? 'delivery.failed' : 'delivery.accepted', 'payload.scrubbed'] as const
          for (const [index, eventType] of types.entries()) {
            await deadline.beforeOperation(internalReq, transactionID)
            await req.payload.create({
              collection: 'transactionalEmailEvents',
              req: internalReq,
              depth: 0,
              data: { type: eventType, source: 'provider', outbox: record.id, sequence: sequence + index + 1 },
            })
          }
        }

        // The first allowed terminal transition is independent of provider timestamps.
        const terminalState =
          type === 'delivery.delivered'
            ? 'delivered'
            : type === 'delivery.bounced'
              ? 'bounced'
              : type === 'delivery.complained'
                ? 'complained'
                : undefined
        const state = record.state === 'accepted' ? terminalState : undefined
        if (!advancesCheckpoint && !state && record.providerMessageId)
          return recoveredPreparedOperation ? 'provider-event-applied' : 'provider-event-stale'

        await deadline.beforeOperation(internalReq, transactionID)
        await req.payload.update({
          collection: 'transactionalEmailOutbox',
          req: internalReq,
          id: record.id,
          depth: 0,
          data: {
            ...(!record.providerMessageId ? { providerMessageId: messageId } : {}),
            ...(state ? { state } : {}),
            ...(advancesCheckpoint
              ? {
                  latestProviderEventId: event.id,
                  latestProviderEventType: event.event,
                  latestProviderEventAt: event.timestamp,
                }
              : {}),
          },
        })
        return 'provider-event-applied'
      } finally {
        capability.close()
      }
    },
    deadline,
  )
}
