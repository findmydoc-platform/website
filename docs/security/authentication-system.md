# Authentication System

Supabase owns identity and user sessions. Payload owns the current application principal and authorization data. Each
application surface establishes its own session boundary and then relies on Payload for current business authorization.

## Principals

| Principal | Payload collection | Payload Admin | Runtime behavior |
| --- | --- | --- | --- |
| Platform staff | `platformStaff` | Allowed | The first eligible Workspace sign-in can create the principal. A password requires an existing record and an environment that permits staff passwords. Payload checks the current role on every request. |
| Clinic staff | `clinicStaff` | Denied | A verified, eligible person can open the Dashboard through its BFF. Clinic data requires current local or group access. |
| Patient | `patients` | Denied | The strategy may idempotently ensure the patient principal after authentication. |

All three are direct Payload auth collections. Payload local passwords and Payload sessions are disabled. The shared Supabase strategy is registered once on `platformStaff`; Payload makes that strategy available across the auth collections.

## Application Surfaces

| Surface | Login and session boundary | Payload access |
| --- | --- | --- |
| Payload Admin | The website `/admin/login` accepts platform staff only. | Payload Admin uses the resolved `platformStaff` principal and current role. |
| Patient portal | The website owns patient login, public clinic registration, patient invitation completion, password reset, callback, and logout routes. | Website-owned API paths authenticate the current patient principal. |
| Clinic Dashboard | The standalone Dashboard owns server-side password login, explicitly confirmed TokenHash invite/recovery callbacks, refresh, and logout in secure, host-bound, `HttpOnly` cookies. The portal may link to it but transfers no session. | Browser application code calls only the Dashboard origin. The Dashboard BFF sends the current access token to Payload server-side. |

The [password sign-in form](../../src/components/organisms/Auth/LoginForm.tsx) for patients and staff and the
[patient registration form](../../src/components/organisms/Auth/RegistrationForm.tsx) keep inputs and submit
buttons disabled until the browser can run their validation and submission handlers. Both forms use `POST`
for native submission to keep credentials out of URLs.

The website contains no clinic role choice, clinic login form, or clinic access to Payload Admin. Server-generated
clinic invitation and password-reset links target the Clinic Dashboard origin configured through
`CLINIC_DASHBOARD_URL`; the website does not expose that value to browser code.

## Clinic Dashboard BFF Boundary

The Clinic Dashboard is a stateless Next.js application without a database. React Server Components use a server-only
Payload client directly. Browser-initiated application reads and mutations use capability-specific Route Handlers on
the Dashboard origin. Those routes validate session, input, origin, and CSRF before calling Payload. There is no generic
Payload proxy and no browser-to-Payload data path.

Dashboard browser code receives neither Supabase access nor refresh tokens and does not create a Supabase browser
client. The Dashboard uses only a publishable key. Payload CORS does not include Dashboard origins because all Payload
requests are server-to-server.

## Authorization and Integrity

For cookie and bearer requests the Website passes the same access token to Supabase `getUser` and `getClaims`.
The signed subject must match the current user. The token must identify an authenticated session with a valid
`session_id`. The Website checks the sign-in method in `amr`. Password and email methods use the existing principal
checks and the [staff policy](#production-staff-access) where applicable. Only
[the Workspace staff flow](#google-workspace-for-staff-sign-in) can authorize a Google session.
Unknown methods, mixed OAuth and email evidence, and refresh or second factors alone fail closed. Linking Google
to an account cannot turn a password session into a Google session. An invalid bearer credential cannot fall back to a cookie.

The generic code callback reads only the local PKCE verifier. Both the code exchange and the invitation TokenHash
confirmation stage cookies until the session passes these checks. Each pending invitation has a random identifier.
The confirmation tab must present the identifier that matches the current cookie before the server consumes the link.

For one-time email links, a fresh server client with no incoming session sends the token hash to the configured
Supabase project over HTTPS. It refuses redirects. The Website checks the returned user, session, issuer, expiry
and email sign-in evidence directly in that response. This avoids a second provider call between consuming the link
and saving the receipt. Only the server's verification adapter can supply that response. Browser tokens and all
subsequent requests still require independent verification with Supabase.

The browser client disables automatic URL sign-in. The invitation page removes the fragment before analytics starts.
Native links verify the access token before installing it. Server callbacks pass a fingerprint of the verified subject
and session in the fragment. The fingerprint alone grants no access. The form checks the signed session against the
original fingerprint when it opens and again when it submits. The [server action](<../../src/app/(frontend)/auth/invite/complete/invitation.ts>)
verifies the current Supabase user, email session, fingerprint and staff policy before the browser installs an older
fragment session, before the form becomes available and before writing the password with that exact token. A token
refresh within the same session works. A second tab that switches sessions cannot redirect the password change.
A temporary verification failure keeps the form available for a manual retry in the original tab.

`app_metadata.user_type` selects only `platform`, `clinic`, or `patient`. It never grants role, clinic, or approval. Payload reads those facts from the resolved principal for every request and rejects missing, duplicate, conflicting, or ineligible staff principals.

Platform roles are `admin`, `support` and `content-manager`. Trusted provisioning assigns the initial role.
The [Workspace sign-in handler](#sign-in-and-role-check) requires direct membership evidence even though the
collection defaults to `support`. Trusted operations or another platform administrator can change an
existing role. The next successful [Workspace role check](#workspace-role-changes) applies the group assignment.

Personal Dashboard access requires approved staff, synchronized identity and matching [activation evidence](clinic-participation.md). The [bootstrap](../integrations/clinic-dashboard-api.md#payload-bootstrap-contract) can return an empty clinic list. Each clinic operation checks the current assignment and participation. Rejected and deleted clinics remain inaccessible. Public publication is independent. A requested clinic ID never grants authority.

An identity invariant checks all three auth collections through the Payload Local API for every non-empty
Supabase user ID. Each collection also enforces uniqueness. The shared [authentication strategy](../../src/auth/strategies/supabaseStrategy.ts)
requires an existing staff principal. A Supabase identity alone grants no staff access.

Supabase refresh-token revocation does not invalidate already-issued access tokens immediately. A token remains usable only while it resolves to a currently eligible Payload principal; changed metadata appears only after the browser refreshes its session.

## Google Workspace for staff sign-in

The [Admin login](<../../src/app/(frontend)/admin/login/page.tsx>) offers the same Google and password forms in
Development and on the protected shared Preview. Each manual test alias keeps its own password and assigned
access, even when several aliases deliver mail to the same inbox. The primary Workspace account signs in to its
own staff record. In these two environments a missing [Google configuration](../../src/auth/workspace/configuration.ts)
leaves the password form available. Individual deployment URLs reject Google sessions. Production requires
a [separate release decision](#production-staff-access).
See [Test staff sign-in in Development](../setup.md#test-staff-sign-in-in-development) for the local server command.

| Environment | Admin origin | Directory reader identity |
| --- | --- | --- |
| Development | `http://localhost:3000` | Pass a fresh `VERCEL_OIDC_TOKEN` to the running server only. |
| Preview | `https://preview.findmydoc.eu` | The deployed function reads `x-vercel-oidc-token` for the current deployment. |
| Production | `https://findmydoc.eu` | The function needs a Production request token and an independently authorized, deployment-bound Production reader. |

`VERCEL_ENV` and `DEPLOYMENT_ENVIRONMENT` must select the same environment. Public deployment flags and
`VERCEL_TARGET_ENV` must agree when present. `NEXT_PUBLIC_SERVER_URL` and the request host must match the configured origin.
Preview also requires a Vercel deployment ID and `GOOGLE_WORKSPACE_PREVIEW_ENABLED=true`. The latter
selects the UI and sign-in route. Google must independently authorize the deployment to use the Preview
reader. The [protected Preview publisher](../deployment-runbook.md#publish-a-protected-workspace-preview)
binds the keyless reader to one verified deployment. A hostname check or a firewall rule alone cannot
restrict outbound Directory access.

Development and Preview use the approved Web client ID in `GOOGLE_WORKSPACE_CLIENT_ID` and the Staging Supabase
URL and publishable key. Register both exact JavaScript origins with Google Identity Services. The server
reads the same three groups from `GOOGLE_WORKSPACE_ADMIN_GROUP`, `GOOGLE_WORKSPACE_SUPPORT_GROUP` and
`GOOGLE_WORKSPACE_CONTENT_MANAGER_GROUP`. Use a separate `GOOGLE_WORKSPACE_SERVICE_ACCOUNT` and
`GOOGLE_WORKLOAD_IDENTITY_AUDIENCE` for each environment. Keep short-lived tokens out of files and logs.
The Website needs neither a Google client secret nor a service account key. Any change to the shared Staging provider requires separate Ops approval.
Before activation, verify that every reachable deployment rejects unapproved sessions.

In both Development and protected Preview, the [provisioning handler](../../src/auth/workspace/provisioning.ts)
needs the shared Supabase Staging project's `SUPABASE_SERVICE_ROLE_KEY` on the server for first classification.
For an eligible, unclassified Google account, it sets `app_metadata.user_type` to `platform` in that project
and reads the user again. A missing key, failed write or failed verification blocks sign-in and session approval.
Accounts already classified as `platform` skip the metadata write and still require the same identity and role checks.

### Production staff access

The [server policy](../../src/auth/workspace/staffPolicy.ts) reads the release decision and cutover record together
from protected Payload storage. Each Production staff decision adds one indexed read. The Website checks the
hosting environment, origin, deployment, commit, version and Supabase project. A missing, unreadable, inconsistent
or stale decision denies staff access. Preparing a provider, merging code and deploying a build cannot select a phase.
Follow the [joint release procedure](../deployment-runbook.md#production-staff-access) before routing traffic.

| Approved phase | Password and recovery | Google |
| --- | --- | --- |
| `password` | Existing staff keep access. | Disabled. |
| `continuity` | Existing staff keep access, including after the trial expires. | Only the designated existing administrator can sign in during the approved window of up to 30 minutes. |
| `google-only` | Denied, including previously issued sessions, links and in-progress resets. | The ordinary Workspace identity, eligibility, provisioning and role rules apply. |

During continuity the existing staff ID, Supabase subject, platform classification and Admin role must match.
The trial cannot provision a record, change roles or clear grants. A confirmed suspension, loss of eligibility or
different role invalidates earlier Google approvals for that identity. The trial never renews an expired approval.
If the window expires before cutover, the administrator needs another approved trial.

After cutover, use the primary Workspace account on `/admin/login`. Ask the Workspace administrator to restore
account or group access if necessary. A provider failure never reveals a password form or staff recovery link.
No manual alias, automation identity or prior password session receives an exception. Development and protected
Preview keep their separate test accounts and recovery paths.

The [password endpoint](../../src/app/api/auth/login/route.ts) buffers the new session. It checks the verified
account even when a caller requests several user types or uses the patient form. A denied attempt cannot replace
the current cookies. For a rejected staged staff session the server attempts to revoke that session alone.
Admin, Holding, draft and direct API requests enforce the same rule for existing cookies and bearer tokens,
including refreshed sessions. Patient and clinic staff authentication keep their own rules.

### Sign-in and role check

1. The [same-origin endpoint](../../src/app/api/auth/workspace/route.ts) starts an attempt with a five-minute
   signed, HTTP-only challenge cookie bound to the exact origin. Preview requires HTTPS and sets the Secure
   cookie attribute. Google Identity Services receives the SHA-256 digest of the random nonce.
   The form warns one minute before expiry. The user can request another five-minute window for the same
   unspent challenge. The server checks its signature, the browser's nonce digest and the original deadline.
   The window cannot end more than 55 minutes after the first request. The Google token must still be at most
   five minutes old.
   The server [verifies the Google ID token](../../src/auth/workspace/identity.ts), including the issuer, audience,
   lifetime, nonce, subject, verified email and hosted domain. It records each consumed challenge under a unique
   private key before contacting Supabase. The record covers all signed cookie versions through the original
   55-minute limit. Concurrent attempts cannot consume the same challenge twice.
2. The [sign-in handler](../../src/auth/workspace/signIn.ts) sends the original ID token and raw nonce to
   `signInWithIdToken`. It holds back the cookies. The verified session must use OAuth. The current Supabase user
   must have one matching Google identity and the same confirmed `@findmydoc.eu` address. The server accepts a
   platform identity or an unclassified account with Google as its only identity provider. A clinic onboarding
   marker or a conflicting classification blocks sign-in. Before contacting Directory, the server reads the
   account's [revocation marker](#revocation-and-capability-removal) and checks the Supabase user ID and email
   address across all three principal collections. A newer revocation blocks the pending sign-in.
3. [Workload Identity Federation](../../src/auth/workspace/credentials.ts) supplies a short-lived Directory reader
   independently of the staff login. The [Directory check](../../src/auth/workspace/directory.ts) reads the
   account by Google ID and all three direct group lists in parallel. It verifies the primary address and follows
   pagination. A metadata-only first page requires an explicit negative membership check for that account.
   The [eligibility rule](../../src/auth/workspace/eligibility.ts) requires an active, unarchived account and
   a [unique role decision](#workspace-role-changes). An indirect membership cannot grant access.
   All Directory reads share one ten-second deadline. An incomplete result or a timeout denies sign-in.
4. The server [creates or reuses the staff record](supabase-provisioning.md#first-workspace-sign-in)
   before it approves the session. A new record gets the selected role and no additional capabilities.
   An identity conflict blocks access. An existing record keeps its ID and content associations.

If a pending Supabase session exists when sign-in fails or the request is canceled, the server attempts to
revoke only that session with a separate six-second timeout.

### Workspace role changes

At sign-in and at renewal, the server checks all three groups. It selects a matching role only when
its [permissions](./permission-matrix.md#platform-staff-roles) are a subset of every other match.

| Confirmed active direct memberships | Result for an active account |
| --- | --- |
| Admin, Support or Content Manager alone | Apply that role. |
| Admin and Support | Apply Support. |
| Admin and Content Manager | Apply Content Manager. |
| Support and Content Manager, with or without Admin | Deny access and revoke earlier Google approvals in this environment. Keep the existing role and grants. |
| None | Revoke earlier Google approvals and [clear the affected grants](#revocation-and-capability-removal). |

The server logs `auth.workspace.role_overlap` with only the matching role names on every confirmed overlap.
It keeps email addresses, group addresses, user IDs, requests and credentials out of the warning.

Payload keeps the additional capabilities on an unchanged role or a promotion to Admin.
A downgrade from Admin or a switch between Support and Content Manager in either direction clears both
`conversation-moderation` and `inquiry-retention`. A later promotion never restores cleared grants.

The [approval transaction](../../src/auth/workspace/approvals.ts) checks the original staff ID,
Supabase user and primary address again. If the role changed during the check, the server requires
proof that another Workspace check set the current role for the same identity in the same
[eligibility period](#revocation-and-capability-removal). A manual role edit supplies no such proof.
Payload takes the same lock as a grant update, writes the role and any capability changes together
and verifies the saved values. A failure rolls back the changes.

Before contacting Directory, the server obtains a sequence ID for the consumed challenge or renewal claim
from private Payload storage. It stores the latest confirmed ID per user and environment separately from
session validity. The higher sequence ID decides between conflicting role confirmations, even when
both checks share a timestamp. Concurrent confirmations of the same role can keep their own sessions.
Normal requests within the [30-minute window](#workspace-eligibility-during-a-session) need no extra lookup.

A role change advances the revision and invalidates earlier Google sessions even if the original role
returns. A concurrent renewal can still apply a newer role decision if it owns the check and verifies
the original signed approval. It cannot reopen the invalidated session. The staff member must sign in
again. A fresh sign-in can receive its own approval in the transaction that applies the new role.

### Session lifetime

The server stores a [private approval](../../src/auth/workspace/approvals.ts) in `payload-kv` before it releases
Google session cookies. Sign-in responses are private and cannot be cached. Development, Preview and Production use separate
keys for challenges, approvals and per-user write locks. The [storage scope](../../src/auth/workspace/storageScope.ts)
derives all three prefixes from the validated runtime. A keyed digest binds each approval to the environment,
origin, configuration, Google identity, Supabase user and session, staff record, role and expiry.
The record contains no email address, tokens or raw provider identifiers. Two sessions for the same
account need separate approvals.

On every protected staff request, Payload checks the [current staff record](../../src/auth/utilities/userLookup.ts)
and applies its role and additional capabilities. Admin pages and direct API calls use the same
[Google session check](../../src/auth/workspace/access.ts) for cookies and bearer tokens. A valid Supabase
OAuth session still requires a matching approval. The Website reads that approval and the account's
revocation marker in one indexed lookup. If the approval check fails because Payload is unavailable, the
Website denies access. It reports the service failure without exposing the underlying query or parameters.

Where permitted, password sessions skip both the approval lookup and Directory. Each test alias keeps its assigned access
while its password session is valid, even after 30 minutes.

### Workspace eligibility during a session

The 30-minute window starts when the Website receives the last positive Directory result.
Ordinary requests and Supabase token refreshes leave the deadline unchanged. At or after that deadline,
the first protected request must pass a fresh [Directory check](../../src/auth/workspace/directory.ts)
before access resumes. Concurrent requests for the same session share the check. Another server can take
over an unfinished check ten seconds after the first server acquired it. The original owner can still
commit a timely suspension until a successor takes over or the ownership record expires. A takeover
invalidates the original owner's result, even if the successor has already finished.
The Website [matches the Supabase user ID and primary address](../../src/auth/utilities/principalBinding.ts)
across all three principal collections before the Directory request. It repeats that check in the transaction
that renews or revokes the approval. A recheck cannot create a staff record.
The Website does not poll idle sessions. Google can take time to publish a change, and a change reversed
between checks can go undetected.

The Website keeps only the latest signed proof per session. After 30 minutes it can use that proof to
start a recheck, but the proof grants no access. The [approval reader](../../src/auth/workspace/approvals.ts)
requires a new sign-in once the proof reaches the default cookie lifetime in `@supabase/ssr`, currently
400 days after the last successful check. Missing, invalid or revoked proof also requires a new sign-in.
Physical deletion can happen later. A server releases its ownership record when it finishes the check.
An abandoned record expires one cookie lifetime after acquisition. Before approving a new sign-in, the
Website deletes up to eight inactive sessions and eight expired ownership records in that environment.
Reaching the takeover deadline alone never removes an ownership record.

| Directory result at sign-in or recheck | Effect on existing staff |
| --- | --- |
| Active account with a unique [role decision](#workspace-role-changes) | Payload applies the latest confirmed role. A successful sign-in or renewal starts a new 30-minute window for that session. |
| Verified account with confirmed absence from all three direct role groups | The Website starts [revocation and capability removal](#revocation-and-capability-removal). This also applies to suspended and archived accounts. |
| Confirmed suspension or archival without confirmed loss of every group | The Website revokes existing Google approvals and keeps additional capabilities. A failed or timed-out group lookup does not invalidate a suspension verified before the deadline. |
| Active account in both specialist groups | The Website revokes earlier Google approvals for this account in this environment and leaves the role and additional capabilities unchanged. |
| Ambiguous or late account response, unavailable reader or incomplete group evidence for an active account | The Website denies access without extending the approval or clearing capabilities. An existing session can retry the check on a later request. |

The ten-second limit for a recheck includes the time it takes to acquire the claim. The Website discards
late membership evidence. If the caller cancels a sign-in during the Directory check, the Website discards
the entire result.

[Signing out](../../src/auth/workspace/signOut.ts) revokes only the current session's approval. A delayed
positive result cannot restore it. If a check in progress confirms suspension, both specialist groups or
group loss, the Website still revokes the user's other Google approvals in that environment. It first verifies that the check
still owns the claim, the [revocation marker](#revocation-and-capability-removal) permits the decision
and the staff identity still matches.
If Supabase cannot confirm sign-out, the Website still clears the local cookies and reports the error.

The [Workspace SSO standard](https://app.notion.com/p/3a0283c73e6181fcb477d2349d88b9e2) requires a current
group decision on every protected request. It specifies no reuse interval. Before production rollout,
confirm whether the standard permits the 30-minute window and record any required exception in the standard.

### Revocation and capability removal

The Website keeps one private revocation marker per affected Supabase user and environment. An HMAC
identifies the marker without storing the raw user ID. Session cleanup leaves the marker in place.
Each approval binds to the marker revision in effect when the Website saves the approval.

A confirmed suspension, membership in both specialist groups or loss of all role groups advances the
revision and blocks older positive checks, including sign-ins still awaiting confirmation. This applies
even when the staff member has no additional capabilities or all grants are newer than the removal evidence.
The marker also identifies the period since the last reactivation. A keyed digest binds that
period to the environment, Supabase user, Google identity, staff record, role and configuration.
A role change keeps the same period. For example, a suspension confirmed during a promotion
revokes the new Admin approval even if the promotion commits first. Overlapping checks can still
prove group loss after a role change, repeated suspensions or a completed capability removal.

When Payload commits the first session approval after revocation, a new period and a new revision
begin, even if the role changes at the same time. Other valid sign-ins that read the same last
revocation can complete if the role stayed the same.
A delayed denial from before reactivation cannot revoke these sessions or clear new grants.

After the privilege guard accepts an update, the [staff change hook](../../src/collections/PlatformStaff/hooks/guardRoleChange.ts)
locks the staff record's grants and reads the current role and capabilities in the same transaction.
If either differs from the original record Payload loaded for this update, the request fails with
HTTP 409. Reload the record before retrying. This check also applies to profile edits because Payload
can save previously loaded capabilities even when the request omitted them.

The hook records a new version for each added capability in the grant transaction. One private entry
per staff record holds the latest versions. Development and Preview share those versions when they share
the Payload database. Each environment still checks its own Google session approvals. The hook covers
administrators signed in with a password and trusted Ops updates even when Google sign-in is disabled.

1. Immediately after Directory confirms loss of all direct role groups, the Website reads the committed
   capability versions. This database read determines which grants the loss covers. A grant committed
   before the read is in scope. A grant committed after the read survives, even if the caller is still
   waiting for the result. Server clocks and the order in which requests finish play no part in this
   decision. A sign-in requires a final Supabase identity check after the read. Suspension alone
   supplies no evidence for removing capabilities.
2. The Website verifies that the Google account, Supabase user and current Payload staff record still
   match. It then commits a new marker revision in a [Payload transaction](../../src/auth/actions/protocol/storage.ts).
   The commit invalidates all earlier Google approvals for that user in this environment. When the staff
   member holds capabilities, the Website records the grant versions observed at group loss. Only merging
   two pending removals requires the grant lock at this step. The Website then keeps a current grant
   version covered by either check. An uncertain Directory result cannot cancel or extend a pending removal.
3. A second transaction checks that removal is still pending for the same identity and period. An
   intervening suspension advances the revision without cancelling that work. The transaction takes
   the same staff lock as a grant, verifies the identity again and removes each capability whose
   current version matches the recorded version. The revocation stays in force. If an administrator
   grants the same capability again, only a new confirmed loss that covers that version can remove it.

If the database cannot save the marker, the Website denies the triggering request. It cannot record a
pending removal or clear capabilities. A younger session can still use its approval until it expires or
the Website commits a later revocation.

If the second transaction fails, the revocation and pending removal remain in force. At the next eligible
Google sign-in, Payload must complete the pending removal and save the new approval in one transaction.
If either step fails, Payload rolls back both changes and keeps the pending removal. The Website withholds
the new session cookies. The staff member keeps the original record and content associations.
Regaining eligibility does not restore cleared capabilities.

### Drafts and Holding mode

The [draft reader](<../../src/app/(frontend)/_data/resolveDraftPayload.ts>) checks current Payload staff access
before reading unpublished pages, posts or clinic profiles. A draft cookie alone cannot reveal those records.
Page rendering and metadata share the result within one render. Public reads skip this staff check.

The [Holding check](../../src/auth/workspace/holding.ts) verifies an OAuth session and its current staff role
before allowing platform navigation. Site-mode evaluation never requests a Workspace approval. The proxy
leaves the Admin access check to Payload. It removes any incoming view header. The header it sets controls
navigation only. A draft request in Holding passes both the proxy and the independent Payload check at render
time. Both checks follow the same [eligibility rules](#workspace-eligibility-during-a-session).

## Provisioning and Recovery

The trusted operations workflow can provision platform staff, including the first administrator. Payload rejects
platform staff writes outside `@findmydoc.eu`, and platform sign-in rejects other domains before looking up the
Payload principal. Public first-admin bootstrap returns `404`. Staff category changes require explicit
reprovisioning.

Approving a clinic application authorizes the resulting clinic and its named initial staff member to participate in the
Dashboard. It does not publish the clinic or complete the account. The existing invitation targets the Dashboard.
The reusable provisioning service resumes the same participants after technical failures. Public publication still
requires the existing clinic profile and quality checks. The [private completion contract](clinic-participation.md)
describes durable evidence and the bounded transition for existing authorized principals.

Clinic staff transitions are enforced server-side. Rejected and disabled identities are banned in Supabase, approved
and reactivated identities are unbanned, and offboarded identities are deleted from Supabase while the Payload row is
retained. Synchronization failures remain visible and retryable without granting access.

### Runtime admin recovery

`/admin/login` stays available when no platform staff account exists. The login route logs distinct warnings for
missing platform staff, missing platform admin roles, and missing staff records with a linked identity. It treats a
non-empty `supabaseUserId` in a local Payload staff record as a readiness signal and checks for an admin role
separately. A stored ID establishes only the local link. This check makes no Supabase Admin API call and does not
verify the identity or a successful sign-in. The logs leave remediation to the private operations workflow.
[Admin login route](<../../src/app/(frontend)/admin/login/page.tsx>) ·
[Local readiness check](../../src/auth/utilities/firstAdminCheck.ts)

### Renew an expired initial clinic invitation

An authorized platform administrator or support operator can renew an expired local clinic-application invitation with
the privileged Website command below. Run it only in an approved operator environment for the named target, with its
existing Website database and AuthAction protocol configuration. Local Lettermint secrets are not required.
Local database credentials are administrative authority; the operator ID is additionally resolved against current clinic-trust permissions and recorded in structured audit logs.

```sh
pnpm exec tsx scripts/renew-clinic-invitation.ts --environment preview --staff-id <staff-id> --expired-action-id <action-id> --operator-id <platform-staff-id> --mode dry-run
pnpm exec tsx scripts/renew-clinic-invitation.ts --environment preview --staff-id <staff-id> --expired-action-id <action-id> --operator-id <platform-staff-id> --mode apply
```

Use `production` only under the corresponding Production authorization. Dry-run performs no business or protocol-KV
writes and sends no mail. The command skips mutating Website startup and installs the protected AuthAction KV guards
explicitly. It refuses schema-push mode. Apply preserves the staff ID, Supabase subject,
approval source, original invitation timestamp, and assignment. It expires the old action and prepares one new invitation action, returning `prepared` without accepting
a mail command. Retrying the same still-live renewal reuses that action. The ordinary Production or Preview scheduler
accepts and delivers the invitation with its existing managed-email credentials and full runtime configuration checks.
A temporary acceptance failure retains the action for scheduler retry; mail-command deduplication prevents duplicate
commands. The operator never clears trust evidence or rolls back a potentially accepted email. `prepared` confirms only
the durable action; verify managed-email acceptance and delivery separately.

The replacement uses a fresh Supabase recovery OTP as transport because an already confirmed identity cannot receive
another Supabase invite. Its signed business flow remains `clinic-invitation`; the recipient must still finish the normal
initial-password ceremony. Recovery alone grants no completion evidence. The Dashboard validates the requested OTP
transport against the persisted Website action before consuming it. Ship Website support first, then the matching
Dashboard support, and do not execute renewal until both are deployed. Existing invitation and recovery links are unchanged.

Renewal refuses changed identities or original application links, revoked approval, completed or activation-ready staff,
wrong or revoked actions, and unresolved password claims or success evidence. The same protected subject claim excludes
concurrent renewal and password writers. An interrupted process can leave a claim that requires investigation; do not
delete it as a workaround. This command excludes group-manager invitations and actions already removed by retention.

Website resolves recovery from current Payload principals. Eligible clinic accounts receive a Dashboard link.
Eligible patients and platform staff receive a Website link. Unknown, ambiguous and ineligible addresses receive
the same neutral response without an AuthAction or email.

Patient provisioning remains the established ensure-on-auth flow. Staff deletion first removes the Payload principal, so a later Supabase deletion failure cannot leave an authorized principal. The trusted operations path can safely retry cleanup.

Invite and recovery email templates use `TokenHash`, not browser hash tokens. The callback `GET` validates the fixed
flow and internal destination but does not consume the token. A same-origin confirmation `POST` performs `verifyOtp`.
Website patient and platform recovery require the matching private AuthAction and a signed ten-minute context.
Platform recovery also requires [current staff password access](#production-staff-access) at every stage.
Patient verification and recovery bind confirmed receipts to the verified session ID. A retry or password change
requires the same session, even for the same account. Local cleanup can still finish after a confirmed sign-out.
Password completion updates Supabase before completing the action, then revokes all refresh-token sessions and clears
the Website session. It returns the fixed patient or platform sign-in route. Already-issued access JWTs can remain
valid until expiry. [The completion contract](auth-actions.md#website-recovery-completion) describes technical retries.
Completion excludes competing requests with a bounded transaction-scoped try-lock on the existing Payload pool.
Provider requests abort on connection loss or deadline; this does not prove distributed exactly-once execution.
Website owns patient and platform recovery. Clinic invitations and recovery use the [Dashboard protocol](../integrations/auth-action-protocol.md).
Website sends links through Lettermint with [native Supabase mail suppressed](supabase-native-mail-suppression.md).

## Related References

The [authentication flows](auth-flow-diagram.md) show how each application checks requests.
[ADR 025](../adrs/025-adr-direct-staff-auth-collections.md) records the direct principal collections.
[Draft ADR 048](../adrs/048-adr-workspace-first-sign-in.md) covers the exception for first Workspace sign-in.
ADR 026 records the standalone Clinic Dashboard BFF, session, callback, API, error, and cache boundaries.

Password recovery delivery uses the Website-owned `auth.password-recovery` command described in
[Auth actions](auth-actions.md#recovery-email-command). The Website reset route acknowledges every valid address neutrally
and sends no native Supabase email. The [registry](../../src/features/transactionalEmail/activationRegistry.json) declares recovery for both hosted environments. Successful delivery requires separate evidence.
