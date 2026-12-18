# ADR: Serializable transactions for MCP Post draft changes

## Status

| Name | Content |
| --- | --- |
| Version | 1.0 |
| Date | 18.12.2026 |
| Status | Approved |
| Approved by | Sebastian Schütze |
| Approval evidence | Explicit approval in the implementation chat for [Website #2621](https://github.com/findmydoc-platform/website/issues/2621) |

## Background

The [MCP engineering spec](https://github.com/findmydoc-platform/website/issues/2621) requires MCP to edit or publish
the Post language that the operator reviewed. The revision identifies that language's content, publication status and
shared references. It is checked again when the operator's edit or publication request reaches the Website.

[ADR 033](./033-adr-auth-actions-owned-transactions.md) records separate Auth exceptions to the rule that
Payload-managed data uses native APIs. It requires explicit approval for each further exception.

## Problem description

A write can read a matching revision and then race with a second writer. With the default isolation, the check
can succeed even when a concurrent save changes the draft before Payload writes the version or publishes the Post.
The operator can then receive a success response for a change that did not use the draft they reviewed.

## Considerations

The pinned Payload 3.94.2 Local API has no supported expected-revision update. A `where` condition selects before
the final ID-based update. Draft saves create versions and update version metadata after selection. A hook that
compares the revision also runs before the write. Neither version history nor document locking binds the write
to the MCP revision.

PostgreSQL Serializable keeps the revision read and the native write in one transaction. It can reject a competing
write instead of proceeding from the earlier snapshot. The guarantee depends on the operations each writer performs
and their isolation levels. [PostgreSQL transaction isolation](https://www.postgresql.org/docs/15/transaction-iso.html)

## Decision with rationale

Approve one operation-owned Serializable transaction for each MCP **edit of an existing Post draft** and **publication
of one Post language**. The Website starts it through `payload.db.beginTransaction` and ends it through
`commitTransaction` or `rollbackTransaction`. Each MCP Local API call uses the original Payload request
and retains native access checks, document locks, validation and hooks. A hook that derives a request for a public
lookup carries the same transaction ID. A request that already carries a transaction is ineligible. A missing or
replaced transaction ID stops the write before mutation or commit. The Posts collection checks ownership
again after its existing collection hooks that run before the write. The MCP mutations omit the optional
virtual author projection so a missing avatar cannot detach the transaction when Payload reads the original Post.
[Payload transaction API](https://payloadcms.com/docs/database/transactions)

After a native mutation, the Website reads the same Post and language through the Local API with the owned
request. The read enforces native access checks. Locale fallback is disabled. The read detects a transaction
that PostgreSQL has aborted even when native version cleanup caught the original error.

The Website returns success only after the owned commit returns. A stale revision or a database-reported
serialization failure or deadlock returns a conflict. For a conflict the operator must review the current draft
again. A commit or rollback whose outcome cannot be established returns an indeterminate write result and asks the
operator to read the current Post. Neither case triggers automatic replay.

The approval covers only the two named operations. New drafts, other MCP writes, native Posts callers and the
default isolation retain their existing transaction rules. ADR 033 continues to govern its Auth exceptions.

### Eligibility for a separately approved exception

Each proposed exception needs its own explicit architecture approval. The proposal must:

1. Describe a concrete race, the affected records and the invariant that ordinary native transactions cannot enforce.
2. Show against the pinned Payload version why a supported Local API mechanism cannot enforce the invariant.
3. Name the operation that owns the transaction and define its start, end and refusal of a borrowed or detached
   transaction. Use only the documented transaction methods. Keep all data access and hooks on the same Payload request
   through the Local API. Raw SQL, direct adapter data operations, private session registries and global isolation
   changes are outside this approval path.
4. Distinguish stale state and confirmed database conflicts from unknown commit or rollback outcomes. An uncertain
   outcome cannot authorize automatic replay.
5. Provide repeatable real-database evidence for the claimed protection, including a coordinated conflict and a check of
   stored state. Exercise other writers at their existing isolation when the invariant depends on how they interact.

## Consequences

Two MCP edits based on the same Post revision can compete and one can be rejected. A native draft save that commits
before the tested MCP publication reaches its write can also cause that publication to abort. Native callers can
still make later changes under their existing rules. The exception provides no system-wide ordering guarantee for
mixed-isolation writers. [MCP Post regression tests](../../tests/integration/mcpPostDrafts.test.ts)

## Technical debt and risks

Payload 3.94.2 removes the transaction ID from the shared request when a native Local API operation aborts.
The documented commit method can return without reporting that a transaction was already gone. The Website checks
the request identity before mutation and commit and relies on native error cleanup to detach that request.
The post-mutation read detects a database transaction that still exists but rejects queries. Recheck both
failure paths and the real-database regressions when upgrading Payload or changing the Post write path.
