# Focused mutation testing

The Website uses StrykerJS and its Vitest runner to check how well existing tests detect changes to critical rules. Use the repository's supported Node and pnpm versions and install its locked dependencies.

| Target | Rule |
| --- | --- |
| `patient-access` | Patients can access their own record. The result limits requests without an ID to the patient's record. |
| `password-reset` | The recovery flow selects an action for a single eligible patient, clinic staff member, or platform staff member. The selected action determines the Website or Clinic Dashboard callback. |
| `publication` | Locale-specific publication status controls public read access. |

## Check and report changes

```sh
pnpm test:mutation:check
pnpm test:mutation:report
pnpm test:mutation:report --pr-body ./pr-body.md
```

Run the check before handing off changes. Both commands select targets from the working tree, including staged, unstaged, and untracked changes, against the merge base with `origin/main`. Use `--base <ref>` when the intended comparison has a different base, `--push <revision>` to select a committed revision, or `--all` to check all registered targets.

The Git pre-push hook evaluates each outgoing branch tip. A push to `main` compares against its remote tip when available. For a required run on an outgoing commit, Stryker uses an isolated snapshot of that commit and dependencies installed from the matching lockfile. If a necessary Git ref or matching install is missing, fetch the base or install dependencies in a checkout of the selected revision. Unrelated changes and pushes produce a skip reason.

The report command reads existing results and prints the Markdown row for the PR template. `--pr-body` replaces that row in a Markdown file. The report lists each selected target, baseline test count, killed mutants, accepted equivalent mutants and deferred gaps. The registry links each target to its test files. Decision references name the relevant entry in the adjacent decision file. Keep full Stryker results in the ignored `coverage/mutation/` directory.

## Diagnose one rule

```sh
pnpm test:mutation --mutate src/collections/common/localizedPublicationAccess.ts \
  --testFiles tests/unit/collections/localizedPublicationAccess.test.ts --dryRunOnly
pnpm test:mutation --mutate src/collections/common/localizedPublicationAccess.ts \
  --testFiles tests/unit/collections/localizedPublicationAccess.test.ts
```

Pass one explicit production file, optionally with a `:start-end` line range. Repeat `--testFiles` for multiple existing Vitest unit or integration test files. Integration tests need the [usual local services and setup](./setup.md). The baseline runs the same selection against unchanged code. A diagnostic run writes local reports. The registered check requires a complete run and applies the result policy.

The registered check reuses a complete Stryker report while the target, tests, named dependencies, runner configuration, lockfile, and Node runtime match. A change to a named dependency, test or tool input invalidates native incremental results. Stryker can incrementally evaluate a changed source when its other inputs match. A failed baseline, incomplete run, timeout, tool error, uncovered mutant, or unresolved survivor fails the check.

## Classify changes and record decisions

[The registry](../../config/mutation.json) lists critical paths, registered targets, and file exclusions. Each target names the production file or range, existing tests, and exact file dependencies that should trigger revalidation. `sharedInputs` apply to all targets. New and modified executable files in critical paths need a target, a named relationship to a target, or an exact-path exclusion with a reason. Type declarations and direct re-exports qualify for automatic classification when the whole file consists of those constructs.

Close confirmed test gaps in the existing behavior tests. A surviving mutation may have a versioned decision beside its test. Add a descriptive entry key to the target's decision JSON object, with `kind`, `reason`, `sourceSha256` and `mutant`. Match `mutant.line`, `mutant.column`, `mutant.mutatorName` and `mutant.replacement` to the Stryker result. Use `equivalent` with an explanation of why the affected behavior is identical. Use `deferred` with the accountable `owner` and the reason for deferring the confirmed gap. The gate validates the source hash again on each check and report. Regular PR review covers these decisions and file exclusions.
