# ADR: Public Payload cache compatibility across releases

## Status

| Name    | Content    |
| ------- | ---------- |
| Version | 1.0        |
| Date    | 27.12.2026 |
| Status  | Approved   |

## Context

[ADR 023](./023-adr-public-website-cache-and-revalidation-strategy.md) assigns responsibility for refreshing public content after writes. A deployment can change which fields a page needs or which fields visitors may see without anyone editing the content. The write hooks then have no event to process.

For example, a release may restrict a previously public field. A fresh Payload read applies the new access rules. A cache hit can return the earlier result without running that check. Waiting for the next edit could expose the field in the meantime.

## Decision

For every public Payload read, a release may reuse a cached result only if it can interpret the result correctly and its access rules allow public use of the data. Otherwise, exclude incompatible entries before the first affected read. Version the affected key when old and new readers need separate results during a rollout.

If access narrows, enforce the restriction across all versions still serving traffic. A new key protects only readers that use it. Check previously rendered pages as well.

Check stored records independently. A backfill can repair a record while an older result remains cached. Conversely, changing a key forces a fresh read but leaves missing values in the database. The reader must handle those values safely until the data meets its requirements.

## Alternatives and consequences

An older instance can repopulate a shared key after a one-time purge during deployment. Changing every key on every schema edit would discard compatible results and increase database reads. Each loader owner therefore checks which keys need to change so that unaffected reads can keep using the cache.

This decision supplements ADR 023. Its cache classes and invalidation owners still apply. The [runtime guide](../engineering/cache-revalidation-runtime.md#schema-changes-and-cache-compatibility) covers content edits, migrations and key changes.
