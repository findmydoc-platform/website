# Transactional email suppression

Lettermint owns recipient suppressions for transactional email. A qualifying permanent delivery failure can block an
address across the Lettermint team. A spam complaint blocks mail to that address on the route that sent the original
message. A matching send produces a `message.suppressed` event for the blocked recipient. findmydoc keeps one
transactional route per environment and uses separate Lettermint teams for Preview and Production.
[Lettermint suppression rules](https://lettermint.co/docs/platform/emails/suppressions) and
[provider events](https://lettermint.co/docs/platform/webhooks/events#messagesuppressed) define the provider behavior.

## Application behavior

The worker submits eligible mail to Lettermint after checking the product's recipient and delivery rules and, in
Preview, the recipient allowlist. It does not consult the retained local suppression records or poll Lettermint.
A definitive provider rejection ends the attempt without a retry or fallback.

The signed webhook still records verified and correlated delivery, bounce, complaint, and suppression outcomes for
individual outbox operations. It checks the provider target and operation identity. Bounce and complaint events also
require recipient correlation against the retained versioned address digest. If the operation is gone, the webhook
acknowledges the event without recreating the outbox or its history. Webhook events never create or update a local
suppression record.

## Retained data and rollback

The private `transactionalEmailSuppressions` table retains existing records and recipient digests. The retained records are available to the previous version
if the release is rolled back. The previous version cannot recover local entries for feedback processed while the
lookup and writer were inactive. Lettermint remains the source of provider suppressions during a rollback.

The retained collection allows only the digest-key retirement command's transaction-scoped count. The command keeps
the previous key when an outbox record, a retained suppression, or the Preview allowlist still refers to it.
Key removal still requires the reviewed replacement activation preflight. The supported retirement entry point is
`pnpm exec tsx scripts/lettermint-digest-key-retirement.ts --environment <preview|production> --version <previous-version>`.

## Cache decision

- Decision is `no-public-impact`.
- Retained suppression data and the worker and webhook operations are private. They have no public read, cache tag,
  invalidation event, sitemap, discovery, or seed dependency.

## History

[Website #1898](https://github.com/findmydoc-platform/website/issues/1898) introduced local suppression.
[Website #1907](https://github.com/findmydoc-platform/website/issues/1907) kept local entries effective across
digest-key rotation and outbox deletion. The application previously used those entries before sending.
