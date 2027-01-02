# Focused mutation testing

The Website uses StrykerJS and its Vitest runner to check how well existing tests detect changes to critical rules. Use the repository's supported Node and pnpm versions and install its locked dependencies. The exact Babel development dependency keeps the existing Babel 7 peer resolution for Next.js and styled-jsx when Stryker installs Babel 8 for its own use.

| Target | Rule |
| --- | --- |
| `patient-access` | Patients can access their own record. The result limits requests without an ID to the patient's record. |
| `patient-identity` | A patient profile edit cannot reassign the email address or Supabase user ID. Platform staff retain access to both fields. |
| `password-reset` | The recovery flow selects an action for a single eligible patient, clinic staff member, or platform staff member. The selected action determines the Website or Clinic Dashboard callback. |
| `post-author-fallback` | The optional author lookup keeps the current Payload request and tolerates a missing post so permanent deletion can commit. |
| `publication` | Locale-specific publication status controls public read access. |
| `session-browser`, `session-fragment` | The browser does not sign in automatically from a URL. An invitation fragment needs verified email session evidence. |
| `session-code`, `session-verifier` | The callback reads only the local verifier and withholds new cookies until the exchange is verified. |
| `invitation-link`, `invitation-claim`, `invitation-browser`, `invitation-binding` | Each tab must confirm its own invitation and the password change must use that verified session. |
| `email-otp`, `session-password` | Only an eligible Supabase verification response can establish the email session. A password change uses its checked bearer token and disallows redirects. |
| `password-rejection`, `protocol-password` | Only a definitive password rejection allows correction. An unknown write outcome must not release the Dashboard's password lock. |
| `recovery-session`, `recovery-receipt`, `patient-session` | Confirmation and recovery receipts cannot be transferred between sessions. |
| `offer-price-contribution`, `treatment-average-price` | Only changes to eligible offers trigger a calculation. The hook locks affected treatments before reading prices, includes zero prices and writes only changed means. |
| `offer-treatment-move` | A change of treatment locks the old and new catalogue entries together before validating the destination. |
| `session-method`, `session-transport`, `session-bearer` | The token must identify the same user and carry an accepted sign-in method. A malformed bearer request cannot use an unrelated cookie. |
| `session-holding`, `session-principal` | Holding exceptions require a verified session. A second principal for the subject prevents staff access. |
| `workspace-runtime`, `workspace-browser`, `workspace-request` | Only the configured Development, protected Preview or approved Production origin can exchange its own challenge. Navigation requires an approved response. |
| `staff-deployment`, `staff-release`, `staff-policy` | Production requires an explicit decision for one deployment. Trial expiry preserves only existing password access. Cutover closes passwords and prevents a downgrade. |
| `staff-password`, `staff-invitation` | A wrong login surface or stale invitation cannot install a barred staff session or change its password. |
| `staff-recovery`, `staff-action`, `staff-queue`, `staff-completion` | Staff password eligibility applies to new actions, existing links, password changes and queued work. Patient and clinic staff recovery remain available. |
| `workspace-identity`, `workspace-challenge`, `workspace-provider` | The signed Google identity, single-use challenge and verified Supabase identity must agree. |
| `workspace-timing`, `workspace-extend`, `workspace-renewal`, `workspace-spent` | Only an unexpired, unspent challenge in the same browser can receive more time. The original upper bound covers all versions of that challenge. |
| `workspace-staff`, `workspace-holding`, `workspace-drafts` | A Google session must be approved for the current staff role in Holding. Draft reads also require a live staff session. |
| `workspace-credentials`, `workspace-directory` | The reader requires a fresh workload identity for its environment and, on Preview and Production, its deployment. If a group lookup times out, a suspension confirmed before the deadline still applies. Caller cancellation invalidates the whole check. |
| `workspace-candidate`, `workspace-provision` | An unclassified account must have Google as its only provider and no clinic onboarding marker. After setting `user_type` to `platform`, the server checks the Supabase response and rereads the account. |
| `workspace-expected-staff` | A staff record matched before the Directory check must still have the same ID after reservation. A missing or replaced record blocks classification. |
| `workspace-binding`, `workspace-invariant`, `workspace-reservation` | A new binding reserves the Supabase ID and Workspace address when present. A write can reuse a reservation only for the same identity and transaction. A returning staff member must match one record by both ID and address. |
| `workspace-confirmation` | Before session approval, the server rechecks the Google identity and staff ID. A changed role requires a new revision and proof of a concurrent Workspace decision. A classified account with no staff record still needs provisioning. |
| `workspace-sign-in`, `workspace-cancel`, `session-commit`, `session-oauth` | The browser receives new cookies only after staff approval. A canceled sign-in revokes only the pending session. Email flows reject OAuth credentials. |
| `workspace-grant`, `workspace-protocol`, `workspace-principal`, `workspace-sign-out` | Only the matching session can use a valid signed approval. Expiry blocks access until a fresh check succeeds. Sign-out revokes that session's approval. |
| `workspace-storage`, `workspace-writer` | The trusted runtime determines the challenge, approval and write lock prefixes. A writer needs the subject digest and can change sessions only in that environment. |
| `workspace-decision` | A complete role check selects the only match or one specialist alongside Admin. Both specialists together deny Google access. Each overlap warning lists only the matching roles. Confirmed absence from every group triggers removal even for suspended accounts. Incomplete membership evidence cannot establish removal. |
| `workspace-recheck` | The first protected request at or after the 30-minute deadline needs a fresh approval. Ordinary requests leave the deadline unchanged. |
| `workspace-lease`, `workspace-claim` | A peer can take over after ten seconds. An unrelated sign-in leaves the current owner's check intact. Only that owner can renew or revoke access. Signing out blocks renewal while the check can still revoke other sessions after verified suspension, an ambiguous overlap or group loss. |
| `workspace-revision`, `workspace-revocation` | Role changes invalidate earlier approvals. A concurrent check can revoke access or apply a newer role without reopening an invalidated session. Revocation blocks older positive checks. Parallel sign-ins with the same role can complete after reactivation. Older denials cannot revoke their approvals. |
| `workspace-grant-hook`, `workspace-new-grants`, `workspace-capabilities` | After the privilege guard, the grant hook checks the current role and capabilities under the staff lock. It rejects stale edits and versions each new grant in the same transaction, even when Google sign-in is disabled. |
| `workspace-cleanup` | Approval requires the correct staff ID, role and grants. An Admin downgrade or a change between specialist roles clears both grants. A promotion or unchanged role preserves them unless a pending removal covers an existing grant. Cleanup preserves grants committed after the confirmed loss. |
| `review-projection-completeness`, `review-detail-scope`, `review-doctor-rating-impact`, `review-unknown-dependencies` | A visible review change refreshes the previous and current clinics and any affected doctor's practice. Missing public fields or unresolved relations require the broader refresh. |

## Check and report changes

```sh
pnpm test:mutation:check
pnpm test:mutation:report
pnpm test:mutation:report --pr-body ./pr-body.md
```

Run the check before handing off changes. Both commands select targets from the working tree, including staged, unstaged, and untracked changes, against the merge base with `origin/main`. Use `--base <ref>` when the intended comparison has a different base, `--push <revision>` to select a committed revision, or `--all` to check all registered targets.

The Git pre-push hook evaluates each outgoing branch tip. A push to `main` compares against its remote tip when available. For a required new run, check out the outgoing commit and install its locked dependencies. Stryker uses an isolated snapshot of that commit, so staged and unstaged edits stay out of the run. For an affected revision that is not checked out, the hook can reuse matching evidence or prints the checkout and validation commands. Unrelated changes and pushes produce a skip reason.

A checkout from before the rollout can lack the hook or the mutation command. Use a checkout that includes the workflow to validate outgoing branches. If an affected revision lacks the workflow, include it before validating that revision.

The report command reads existing results and prints the Markdown row for the PR template. `--pr-body` replaces that row in a Markdown file. The report lists each selected target, baseline outcome, killed mutants, accepted equivalent mutants and deferred gaps. The registry links each target to its test files. Decision references name the relevant entry in the adjacent decision file. Keep full Stryker results in the ignored `coverage/mutation/` directory.

## Diagnose one rule

```sh
pnpm test:mutation --mutate src/collections/common/localizedPublicationAccess.ts \
  --testFiles tests/unit/collections/localizedPublicationAccess.test.ts --dryRunOnly
pnpm test:mutation --mutate src/collections/common/localizedPublicationAccess.ts \
  --testFiles tests/unit/collections/localizedPublicationAccess.test.ts
```

Pass one explicit production file, optionally with a `:start-end` line range. Repeat `--testFiles` for multiple existing Vitest unit or integration test files. Integration tests need the [usual local services and setup](./setup.md). The baseline runs the same selection against unchanged code. A diagnostic run writes local reports. The registered check requires a complete run and applies the result policy.

The registered check reuses a complete Stryker report while the target, tests, named dependencies, runner configuration, lockfile, and Node runtime match. A change to these inputs starts a fresh Stryker run. A failed baseline, incomplete run, timeout, tool error, uncovered mutant, or unresolved survivor fails the check.

## Classify changes and record decisions

[The registry](../../config/mutation.json) lists critical paths, registered targets, and file exclusions. Each target names the production file or range, existing tests, and exact file dependencies that should trigger revalidation. `sharedInputs` apply to all targets. Register new and modified executable files in critical paths as mutation targets or add exact-path exclusions with reasons. Type declarations and direct re-exports qualify for automatic classification when the whole file consists of those constructs.

Close confirmed test gaps in the existing behavior tests. A surviving mutation may have a versioned decision beside its test. Add a descriptive entry key to the target's decision JSON object, with `kind`, `reason`, `sourceSha256` and `mutant`. Match `mutant.line`, `mutant.column`, `mutant.mutatorName` and `mutant.replacement` to the Stryker result. Use `equivalent` with an explanation of why the affected behavior is identical. Use `deferred` with the accountable `owner` and the reason for deferring the confirmed gap. The failure output prints the SHA-256 of the target file and its named source dependencies. The check and report validate this hash on each invocation. Regular PR review covers these decisions and file exclusions.
