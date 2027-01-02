# ADR: Platform staff provisioning at first Workspace sign-in

## Status

| Name | Content |
| --- | --- |
| Author | Codex |
| Version | 0.4 |
| Date | 01.01.2027 |
| Status | Draft |

## Background

[ADR 025](./025-adr-direct-staff-auth-collections.md#authorization-and-lifecycle) requires staff records to exist
before sign-in. Supabase owns identity and sessions. Each Supabase identity can map to at most one Payload
principal across `platformStaff`, `clinicStaff` and `patients`.

## Problem description

A new staff member with an active Workspace account and a direct role assignment still needs an operator
to create a Payload record under ADR 025. [Website #2511](https://github.com/findmydoc-platform/website/issues/2511)
requires the first eligible Google sign-in to create that record. For returning staff,
[Website #2513](https://github.com/findmydoc-platform/website/issues/2513) requires each successful check
to apply the current group assignment without replacing the staff record.

## Considerations

Manual provisioning preserves the extra operator step. The shared authentication strategy handles ordinary
requests that lack a fresh Workspace sign-in. The Website's Google sign-in handler can verify the identity
and role before it asks Payload to create a record. It can also withhold the session if those checks fail.

[Support and Content Manager](../security/permission-matrix.md#platform-staff-roles) each have permissions the
other lacks. Choosing either role by a fixed priority could give access to operations the other role excludes.

## Decision with rationale

This draft would narrow two rules in ADR 025 for the first eligible Workspace sign-in in Development,
protected Preview and Production after an [authorized cutover](../deployment-runbook.md#production-staff-access).
The Website may create the staff record during sign-in. The initial role may exceed the
least-privileged default when verified direct group membership authorizes it.

The Website server verifies the Google identity, the corresponding Supabase OAuth session and the active Workspace
account's primary `@findmydoc.eu` address. Among the active direct memberships it selects the
[role whose permissions are a subset of every other match](../security/authentication-system.md#workspace-role-changes).
Both specialist groups together block Google access, even if the account also belongs to Admin.
The server uses trusted provisioning to create the `platformStaff` record with the selected role and no
additional capabilities. The caller cannot choose a role or create a staff record directly. Other provisioning
paths keep their existing initial role defaults.

The server checks the Supabase subject and the complete normalized email address across all three collections.
It serializes competing writes so that concurrent sign-ins produce at most one principal. It reuses a single
matching staff record. A conflict, an ambiguous identity or an existing patient or clinic staff binding
blocks sign-in. The server never converts accounts or reassigns identities.

The same trusted server applies a changed role when it approves a new Google session or
[renews an existing approval](../security/authentication-system.md#workspace-eligibility-during-a-session).
Payload verifies the original identity, staff ID and current role. It applies the latest confirmed role
and any capability changes in the same transaction as the approval decision. A role change invalidates
earlier Google approvals in that environment. Concurrent checks for the same identity can still revoke
access or apply a newer role without reopening those sessions. Only a successful sign-in after revocation
starts a new [eligibility period](../security/authentication-system.md#revocation-and-capability-removal).

Where permitted, password sign-in requires an existing staff record. Ordinary protected requests and the
Production continuity trial cannot provision staff. After the [Production switch](https://github.com/findmydoc-platform/website/issues/2514)
staff must use Google. Payload continues to authorize each operation. The other rules in ADR 025 remain in force.

## Consequences

Eligible staff can start work without a separate provisioning request. Returning staff keep their identifiers
and content associations. Payload clears both additional capabilities on an Admin downgrade or a switch
between specialist roles. An unchanged role or a promotion preserves existing grants without restoring
cleared grants. The session approval transaction must complete any
[pending capability removal](../security/authentication-system.md#revocation-and-capability-removal)
after confirmed loss of all role groups. Payload preserves grants committed after the last applicable
read of capability versions unless the role change itself clears both capabilities. An unresolved identity
conflict requires operator review.

## Technical debt

Supabase and Payload cannot commit their changes together. A failed sign-in can leave a Supabase classification
or a staff record behind. Neither grants Google access on its own. A fresh sign-in must repeat the checks and
reuse any matching record before the server can [approve the session](../security/authentication-system.md#session-lifetime).
