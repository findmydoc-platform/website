import { createHash } from 'node:crypto'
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
          pagination: false,
          where: { id: { equals: Number(operationId) } },
        })
        if (!found || deletionEligible(found, Date.now())) return 'provider-event-unmatched'
        const record = found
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

        const fingerprint = createHash('sha256')
          .update(JSON.stringify([event.event, event.timestamp, messageId]))
          .digest('hex')
        await deadline.beforeOperation(internalReq, transactionID)
        const {
          docs: [existing],
        } = await req.payload.find({
          collection: 'transactionalEmailEvents',
          req: internalReq,
          depth: 0,
          limit: 1,
          pagination: false,
          select: {
            outbox: true,
            type: true,
            providerReplayFingerprint: true,
            providerEventType: true,
            providerMessageId: true,
            sourceOccurredAt: true,
          },
          where: { providerEventId: { equals: event.id } },
        })
        if (existing) {
          const matches =
            existing.type === 'provider.replay-receipt'
              ? existing.providerReplayFingerprint === fingerprint
              : existing.providerEventType === event.event &&
                existing.sourceOccurredAt === event.timestamp &&
                existing.providerMessageId === messageId
          return existing.outbox === record.id && matches ? 'provider-event-duplicate' : 'provider-event-mismatch'
        }

        let advancesCheckpoint =
          !record.latestProviderEventAt || Date.parse(event.timestamp) > Date.parse(record.latestProviderEventAt)
        if (advancesCheckpoint) {
          // Legacy rows can be newer after application rollback. They share the outbox retention deadline.
          await deadline.beforeOperation(internalReq, transactionID)
          const {
            docs: [latestLegacyEvent],
          } = await req.payload.find({
            collection: 'transactionalEmailEvents',
            req: internalReq,
            depth: 0,
            limit: 1,
            pagination: false,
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
          advancesCheckpoint =
            !latestLegacyEvent?.sourceOccurredAt ||
            Date.parse(event.timestamp) > Date.parse(latestLegacyEvent.sourceOccurredAt)
        }

        const recoversPreparedOperation = record.state === 'prepared'
        const rejected = type === 'provider.suppressed' || type === 'provider.policy-rejected'
        const internalEventTypes = recoversPreparedOperation
          ? ([rejected ? 'delivery.failed' : 'delivery.accepted', 'payload.scrubbed'] as const)
          : []
        const sequence = record.latestEventSequence
        const receiptSequence = sequence + internalEventTypes.length + 1
        const timestamp = new Date(Date.now()).toISOString()
        const checkpoint = advancesCheckpoint
          ? {
              latestProviderEventId: event.id,
              latestProviderEventType: event.event,
              latestProviderEventAt: event.timestamp,
            }
          : {}

        // The first allowed terminal transition is independent of provider timestamps.
        const terminalState =
          type === 'delivery.delivered'
            ? 'delivered'
            : type === 'delivery.bounced'
              ? 'bounced'
              : type === 'delivery.complained'
                ? 'complained'
                : undefined
        const state =
          record.state === 'accepted' || (recoversPreparedOperation && !rejected) ? terminalState : undefined
        const establishesMessage = !record.providerMessageId

        await deadline.beforeOperation(internalReq, transactionID)
        if (deletionEligible(record, Date.now())) return 'provider-event-unmatched'
        await req.payload.update({
          collection: 'transactionalEmailOutbox',
          req: internalReq,
          id: record.id,
          depth: 0,
          data: {
            ...checkpoint,
            ...(establishesMessage ? { providerMessageId: messageId } : {}),
            latestEventSequence: receiptSequence,
            ...(recoversPreparedOperation
              ? {
                  ...transientFields,
                  state: rejected ? 'failed' : 'accepted',
                  ...(!rejected ? { providerAcceptedAt: timestamp } : {}),
                  terminalAt: timestamp,
                  scrubbedAt: timestamp,
                }
              : state
                ? { state }
                : {}),
          },
        })
        if (recoversPreparedOperation && state) {
          await deadline.beforeOperation(internalReq, transactionID)
          await req.payload.update({
            collection: 'transactionalEmailOutbox',
            req: internalReq,
            id: record.id,
            depth: 0,
            data: { state },
          })
        }
        authorizeEventAppends(internalReq, record.id, [
          ...internalEventTypes.map((_, index) => sequence + index + 1),
          receiptSequence,
        ])
        for (const [index, eventType] of internalEventTypes.entries()) {
          await deadline.beforeOperation(internalReq, transactionID)
          await req.payload.create({
            collection: 'transactionalEmailEvents',
            req: internalReq,
            depth: 0,
            data: { type: eventType, source: 'provider', outbox: record.id, sequence: sequence + index + 1 },
          })
        }
        await deadline.beforeOperation(internalReq, transactionID)
        await req.payload.create({
          collection: 'transactionalEmailEvents',
          req: internalReq,
          depth: 0,
          data: {
            type: 'provider.replay-receipt',
            source: 'provider',
            outbox: record.id,
            sequence: receiptSequence,
            providerEventId: event.id,
            providerReplayFingerprint: fingerprint,
          },
        })
        return recoversPreparedOperation || advancesCheckpoint || state || establishesMessage
          ? 'provider-event-applied'
          : 'provider-event-stale'
      } finally {
        capability.close()
      }
    },
    deadline,
  )
}
