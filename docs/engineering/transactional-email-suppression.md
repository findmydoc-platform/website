# Transactional email suppression

Lettermint owns recipient suppressions for transactional email. A qualifying permanent delivery failure can block an
address across the Lettermint team. A spam complaint blocks mail to that address on the route that sent the original
message. A matching send produces a `message.suppressed` event for the blocked recipient. findmydoc keeps one
transactional route per environment and uses separate Lettermint teams for Preview and Production.
[Lettermint suppression rules](https://lettermint.co/docs/platform/emails/suppressions) and
[provider events](https://lettermint.co/docs/platform/webhooks/events#messagesuppressed) define the provider behavior.

## Application behavior

The worker submits eligible mail to Lettermint after checking the product's recipient and delivery rules and, in
Preview, the recipient allowlist. A definitive provider rejection ends the attempt without a retry or fallback.

The signed webhook records verified and correlated delivery, bounce, complaint, and suppression outcomes for
individual outbox operations. It checks the provider target and operation identity. Bounce and complaint events also
require recipient correlation against the retained versioned address digest. If the operation is gone, the webhook
acknowledges the event without recreating the outbox or its history.

## Key retirement

Use the key retirement command from the application version that matches the target database. Before applying the
suppression-table migration, use the [step 1 command](https://github.com/findmydoc-platform/website/pull/2551),
which also checks retained suppression records. After applying the migration, use the command in this release.
It keeps a previous recipient digest key in use while an outbox record or the Preview allowlist references that
version. The operator must obtain approval for a replacement activation preflight before deploying the new
configuration. Run the retirement command with
`pnpm exec tsx scripts/lettermint-digest-key-retirement.ts --environment <preview|production> --version <previous-version>`.

## Cache decision

The decision is `no-public-impact`. The worker and webhook write to the private outbox and event history.
No public cache, sitemap, discovery route, or seed flow depends on these records.

## History

[Website #1898](https://github.com/findmydoc-platform/website/issues/1898) introduced local suppression.
[Website #1907](https://github.com/findmydoc-platform/website/issues/1907) kept local entries effective across
digest-key rotation and outbox deletion. The application previously used those entries before sending.
