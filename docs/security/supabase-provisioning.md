# Supabase Provisioning

Supabase creates and manages external identities. Payload stores the direct application principals and remains the authorization source.

## Staff Provisioning

For approved test environments, the trusted operations workflow creates and repairs platform staff. It checks that no patient or clinic
staff principal uses the Supabase ID, sets the Supabase classification to `platform` and creates or updates
the matching `platformStaff` document. The default role for this workflow is `support`.
Production rollout requires [Platform User Ensure](https://github.com/findmydoc-platform/ops/issues/196) to
perform read-only checks. It must report missing, ambiguous or mismatched identities without changing a record
or requesting access email. Deletion remains a separate operation.

### First Workspace sign-in

In Development, protected Preview and the approved [Google-only phase](authentication-system.md#production-staff-access)
of Production, the [Google sign-in handler](authentication-system.md#sign-in-and-role-check)
can provision platform staff after the server verifies the identity and selects a
[role from direct group memberships](authentication-system.md#workspace-role-changes).
Password sign-in, ordinary API requests and the shared authentication strategy cannot create platform staff.

The server checks the Supabase user ID and the [normalized email address](../../src/auth/utilities/emailNormalization.ts)
across `platformStaff`, `clinicStaff` and `patients`. It compares the full address after trimming whitespace and
converting it to lowercase. Aliases that deliver to the same inbox keep their own IDs, roles and passwords.

| Match | Result |
| --- | --- |
| Neither the ID nor the address is in use | The trusted server creates one staff record with the selected role and no additional capabilities. |
| One platform staff record matches both values | The server reuses the record, preserves its ID and content associations and applies the selected role when it approves the session. |
| A patient or clinic staff record matches either value | The server denies sign-in without converting the account. A clinic reservation for the address counts even before it has a Supabase ID. |
| Only one value matches a platform staff record or multiple records match | The server denies sign-in and leaves the records unchanged. |

If the staff record or Supabase classification is missing, the [provisioning handler](../../src/auth/workspace/provisioning.ts)
starts a Payload transaction. It [reserves two unique keys](../../src/auth/utilities/principalReservation.ts) in
[private Payload storage](../../src/auth/actions/protocol/storage.ts) using keyed digests of the Supabase user ID
and normalized address, in that order. The
[identity hook](../../src/auth/hooks/enforceSupabaseIdentityInvariant.ts) uses the same keys when a principal
claims either value. A competing write waits for the transaction to finish.

The handler [checks all three collections again](../../src/auth/utilities/principalBinding.ts) after it acquires
the reservations. It reuses a matching record if another sign-in created it. For an eligible unclassified
account, it sets `app_metadata.user_type` to `platform` in Supabase and verifies the change before creating
any missing staff record. The write must use the reserved identity and the original transaction.
The handler verifies the reservations and deletes the temporary rows before commit.

Before it [approves the session](authentication-system.md#session-lifetime), the server rereads the Supabase
identity. The original staff ID must still match. If the role changed during the check, the server
verifies the [concurrent Workspace decision](authentication-system.md#workspace-role-changes) against
the current record. These checks also apply when provisioning required no write. If the selected role
differs, the approval transaction updates it and
[clears both capabilities on a downgrade or a switch between specialist roles](authentication-system.md#workspace-role-changes).
A promotion or unchanged role preserves existing grants unless a previous removal is pending.

If a previous check confirmed the loss of every role group and [capability removal](authentication-system.md#revocation-and-capability-removal)
is still pending, Payload must finish that removal in the transaction that approves the session.
It clears each grant covered by a confirmed loss and preserves grants committed after the last applicable
database read, including a new grant of the same right. A separate downgrade or switch between specialist
roles still clears both capabilities.

If Supabase accepts a classification change but the response is lost, the classification can persist without
a Payload record. A staff record can also persist if session approval fails. A new sign-in repeats the identity
and Directory checks and reuses a matching record. Neither partial result authorizes a Google session.

### Clinic onboarding

An approved `clinicApplications` record authorizes Dashboard participation for the resulting clinic and its named
initial `clinicStaff` principal. The reusable provisioning service creates the clinic with `status: pending` and
`participationStatus: approved`, and the initial staff member with `status: approved`. Public publication remains the
separate completeness and quality decision on `clinics.status`. Additional staff retain their existing manual lifecycle.

The application stores resulting IDs in `linkedRecords`. The clinic has no `sourceApplication` relationship; a CRM
can replace the application trigger with the same stable onboarding command. New participants carry a private unique
`provisioningIdentity` derived from that command. Retries first resolve the existing onboarding key and refuse ambiguous,
rejected, deleted, disabled, offboarded, reassigned, or changed-email participants. Historical failed or waiting records
are not promoted automatically.

Website prepares or reconciles the Supabase identity without native invitation mail. The server-controlled
`app_metadata.onboarding_key` binds recovery to the original source. Ambiguous identities require operator repair.
Business approval survives a preparation failure. Website reserves an eligible [clinic invitation](auth-actions.md#initial-clinic-invitation-admission)
after binding and sends it through the transactional outbox and Lettermint. An earlier native invitation attempt
excludes automatic reinvitation.

Personal access requires current staff approval, synchronized identity and [activation evidence](clinic-participation.md)
bound to the person and subject. Delivery cannot establish readiness. Local or group assignments determine which
participating clinics the person can access. Authentication never creates clinic staff or grants another assignment.

## Clinic Staff Lifecycle

Payload is the lifecycle authority for clinic staff:

- `pending` can become `approved`, `rejected`, or `offboarded`;
- `approved` can become `disabled` or `offboarded`;
- `disabled` can become `approved` or `offboarded`;
- `rejected` can become `offboarded`;
- `offboarded` is terminal.

Approving or reactivating staff unbans the Supabase identity. Rejecting or disabling staff bans it. Offboarding
permanently deletes the Supabase identity while retaining the offboarded Payload row as the business record. Invalid
transitions are rejected server-side.

## Patient Provisioning

Patients retain ensure-on-auth. After Supabase confirms the browser identity, the strategy may create or update the matching `patients` principal idempotently. Patient creation does not create staff records or alter a staff classification.

## Failure Behavior

Clinic application provisioning records `not_started`, `failed`, or `completed` with a stable failure category.
Partial records retain their onboarding key. A changed provisioning input on a failed approved application retries
preparation against the same records. A changed contact email cannot replace the approved initial participant through
this technical retry. A new invitation or identity repair requires the owning trusted workflow.

Clinic staff auth synchronization records `pending`, `synced`, `failed`, or `deleted`. Saving a failed non-terminal
lifecycle state retries the same Supabase operation. Authorization fails closed whenever Supabase and Payload do not
resolve to the same eligible principal. No runtime path promises immediate invalidation of an already-issued Supabase
access token.

Only the existing administrator can use the Production [continuity trial](authentication-system.md#production-staff-access).
Regular Production onboarding starts after the Google-only cutover. The clinic onboarding service and Payload
lifecycle hooks continue to own clinic staff creation and synchronization.
