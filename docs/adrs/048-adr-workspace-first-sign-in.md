# ADR: Platform staff provisioning at first Workspace sign-in

## Status

| Name | Content |
| --- | --- |
| Author | Codex |
| Version | 0.1 |
| Date | 31.12.2026 |
| Status | Draft |

## Background

[ADR 025](./025-adr-direct-staff-auth-collections.md#authorization-and-lifecycle) requires staff records to exist
before sign-in. Supabase owns identity and sessions. Each Supabase identity can map to at most one Payload
principal across `platformStaff`, `clinicStaff` and `patients`.

## Problem description

A new staff member with an active Workspace account and a direct role assignment still needs an operator
to create a Payload record under ADR 025. [Website #2511](https://github.com/findmydoc-platform/website/issues/2511)
requires the first eligible Google sign-in to create that record without changing existing principals.

## Considerations

Manual provisioning preserves the extra operator step. The shared authentication strategy handles ordinary
requests that lack a fresh Workspace sign-in. The Website's Google sign-in handler can verify the identity
and role before it asks Payload to create a record. It can also withhold the session if those checks fail.

## Decision with rationale

This draft would narrow two rules in ADR 025 for the first eligible Workspace sign-in in Development and
protected Preview. The Website may create the staff record during sign-in. The initial role may exceed the
least-privileged default when verified direct group membership authorizes it.

The Website server verifies the Google identity, the corresponding Supabase OAuth session and the active Workspace
account's primary `@findmydoc.eu` address. It requires direct membership in exactly one configured role group.
The server uses trusted provisioning to create the `platformStaff` record as Support, Content Manager or Admin
according to that group. It grants no additional capabilities. The caller cannot choose a role or create a staff
record directly. Other provisioning paths keep their existing initial role defaults.

The server checks the Supabase subject and the complete normalized email address across all three collections.
It serializes competing writes so that concurrent sign-ins produce at most one principal. It reuses a single
matching staff record only when its role agrees with the group. A conflict, an ambiguous match or an existing
patient or clinic staff binding blocks sign-in. The server never converts accounts, reassigns identities or
changes an existing role during this flow.

Password sign-in still requires an existing staff record. Ordinary protected requests cannot provision staff.
Payload continues to authorize each operation. The other rules in ADR 025 remain in force.

## Consequences

Eligible staff can start work without a separate provisioning request. Returning staff keep their identifiers
and content associations. Provisioning leaves existing capabilities unchanged. The session approval transaction
must complete any [pending capability removal](../security/authentication-system.md#revocation-and-capability-removal)
after confirmed loss of all role groups. Payload preserves grants committed after the last applicable
read of capability versions. An unresolved identity conflict requires operator review.

## Technical debt

Supabase and Payload cannot commit their changes together. A failed sign-in can leave a Supabase classification
or a staff record behind. Neither grants Google access on its own. A fresh sign-in must repeat the checks and
reuse any matching record before the server can [approve the session](../security/authentication-system.md#session-lifetime).
