# Transactional email event invariants

[Website #1857](https://github.com/findmydoc-platform/website/issues/1857) implements the event storage contract in
[the platform foundation](transactional-email-platform-foundation.md). The public command port is unchanged.

## Private provider storage

`POST /api/internal/transactional-email/lettermint/[environment]` verifies the raw signature and provider target before
projecting the closed envelope. `applyLettermintEvent` receives only those projected fields. It resolves the opaque
operation metadata, then checks the command, deployment environment, immutable team/project/route binding, and any
existing provider message reference. A provider message reference alone never selects an operation. An unmatched
or mismatched event returns success with only `provider-event-unmatched` or `provider-event-mismatch`, leaves storage
unchanged, and emits that fixed reconciliation code through the native logger.

The short serializable Payload transaction stores the latest relevant Lettermint event ID, event type, and normalized
source time on the outbox, alongside its provider message reference. It claims the globally unique event ID with a
private replay receipt in the same transaction. The receipt stores the event ID and a fingerprint of the normalized
callback fields used for replay comparison. Only the current outbox observation stores those fields as readable
provider details. Exact replays of a receipt are mutation-free. Reusing an event ID with
conflicting data returns a mismatch, including after a newer callback has replaced the outbox observation.

A callback with an older or equal source time leaves the latest result as it stands. When it has no allowed state
transition, it returns `provider-event-stale`. The first processed event wins a timestamp tie. Provider reasons,
subjects, recipients, SMTP responses, tags, and unapproved metadata never enter this transaction.

The webhook uses the absolute response and start-new-work deadline from
[ADR 030](../adrs/030-adr-bound-transactional-email-webhook-processing.md). Expiration stops new operations and commit
initiation and returns the fixed temporary `503`. Transaction-local controls bound statements and lock waits.
A commit already in progress may finish later with an outcome unknown to the caller. Its identical provider retry
either recognizes the committed event or applies the rolled-back event once. The response timer never turns an
unconfirmed commit into success. Conflicting replay remains a mutation-free mismatch.

Created, sent, delivered, hard-bounce, soft-bounce, complaint, and failed feedback establish provider acceptance for
a prepared operation. Acceptance clears transient fields and records acceptance and scrub events. A delivery,
hard-bounce, or complaint then follows the existing `accepted` transition in the same transaction. Provider suppression
and policy rejection fail a prepared operation without inventing a post-acceptance state. Accepted and terminal
records retain their original acceptance, retention, and scrub times. A newer conflicting terminal result can update
the latest provider observation. The delivery state retains the first allowed terminal outcome. Unsubscribed events
are acknowledged and emit `provider-event-ignored` without writing any records.

The transaction's private writer owns sequence allocation and appends. Worker completion and verified feedback
reread the outbox in separate serializable transactions. The outbox update takes PostgreSQL's row lock; a competing
write from an older snapshot fails and retries the complete transaction, including correlation and replay checks.
The first allowed terminal delivery state wins, regardless of provider timestamps. Internal acceptance and scrub
records share the operation's append sequence with replay receipts.

If feedback established acceptance before the synchronous worker result, matching worker acceptance succeeds without
requiring the cleared lease or writing another acceptance, scrub event, or provider reference. A conflicting worker
reference changes nothing and emits only `provider-event-mismatch` after its read transaction completes. Retryable,
ambiguous, and permanent worker results cannot overwrite feedback after it clears the lease.

For hard-bounce and complaint feedback, the signature boundary discards the recipient after digest calculation.
The event transaction compares that digest with the operation's recipient binding before any mutation. Lettermint
owns address suppressions. The webhook records verified provider outcomes on the operation. See
[transactional email suppression](transactional-email-suppression.md).

## Storage and retention

Only the verified delivery transaction can write the latest provider result or append a replay receipt. The outbox
update authorizes internal event appends through a transaction-bound, one-use permission. Direct internal event
updates, ordinary Payload calls, and forged context objects are denied. The 28-day retention clock uses the original
`terminalAt`. Expired feedback is acknowledged without a write. The sweep removes the operation, internal events,
and replay receipts together. Receipts reuse the existing unique provider event ID index.

The contract migration `20261210_083429_remove_legacy_lettermint_event_fields` removes the three history columns and
the obsolete provider event types. It locks the event table and stops before changing the schema if it finds legacy
provider records. The migration preserves outbox entries, replay receipts, and internal events. See
[Website #2558](https://github.com/findmydoc-platform/website/issues/2558).

The v0.59.1 application reads the removed columns. Restore the expanded schema with the down migration before
reinstating that application. The down migration restores the nullable columns and enum values. It cannot restore
historical values. The shared platform release records the backup and point-in-time recovery readiness and the scoped
before-and-after counts for the contract migration.

## Evidence

`tests/integration/transactionalEmail.webhook.test.ts` crosses the real Next.js request dispatcher and real Payload
with signed synthetic envelopes. It covers all nine mappings, ambiguous acceptance, identical replay, binding
mismatch, source-time ordering, field disposal, and immediate and deferred database failures. A PostgreSQL trigger
rejects the outbox update at UPDATE or COMMIT; independent observations prove complete rollback and successful
single application after recovery. Network guards prohibit external traffic. The request tests retain the signature,
rotation, byte-limit, target, and environment checks from #1896.

Deadline tests stall a real Payload hook, block PostgreSQL statements and locks, expire immediately before commit,
and delay deferred commit triggers beyond the HTTP deadline. Both late success and late failure return `503` before
the database completes and reconcile to one applied result on retry. Bridge tests reject unsupported adapter/session
capabilities and unsafe control results and constrain emitted SQL to the fixed transaction-local controls.

Coordinated request tests pause real Payload reads after the worker parses its controlled HTTP response, and let
either the worker or webhook commit first. Other barriers force overlapping identical, conflicting, and distinct
provider events to read the same snapshot. The tests prove complete retries, consecutive event sequences, stable
provider references, and first-terminal precedence. A two-operation race at READ COMMITTED isolates Payload's native
provider-ID unique-violation translation from serializable conflicts. Its losing transaction rolls back acceptance,
scrubbing, and every sequence before returning the winning event's mismatch result on retry. Deferred PostgreSQL
COMMIT failures prove successful whole-transaction retry and exhaustion after three attempts. Independent committed
observations remain unchanged during every failed attempt; a later provider retry applies at most once.

The cache decision is `no-public-impact`: the existing
`collection:private-operational` policy classifies both collections as `private-live`, without public readers,
discovery consumers, tag families, affected paths, or revalidation events. Collection privacy and cache architecture
contracts remain the boundary checks. A public delivery-status consumer requires a new cache decision.

`tests/integration/transactionalEmail.events.test.ts` uses real Payload and disposable Postgres. It covers sequence
rollback, direct update denial, the full forbidden state-transition matrix, private access, and PostgreSQL constraints on
retained event rows. Fresh test-database setup applies the generated migrations before these checks. Fetch and HTTP(S) guards
reject external traffic. The remaining mail acceptance, caller-transaction, worker, and retention suites cover their
existing boundaries together with these changes.
