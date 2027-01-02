# GitHub automation

Applies to all `.github/**` content, including workflows, actions, scripts, coverage, issue templates, Dependabot and PR metadata. For CI routing or cost, use the [testing strategy](../docs/testing/strategy.md#ci-results-and-full-integration). See [prior measurements](https://github.com/findmydoc-platform/management/issues/407). Read [original cost research](https://github.com/findmydoc-platform/website/blob/d5ba7e51a9b0d07a3d03a07ab7f44712611fb8b8/docs/engineering/github-actions-pipeline-cost-optimization.md) when comparing earlier alternatives.

## Security

- Start every workflow with the narrowest top-level `permissions` block, usually `contents: read`; add broader job-level permissions only where the exact step needs them.
- Use `pull-requests: write` only for jobs that write PR comments, annotations, labels, or review metadata.
- Use `contents: write`, `actions: write`, `deployments: write`, `id-token: write`, or environment secrets only for release, deployment, provenance, or explicitly documented automation needs.
- Do not use `pull_request_target` for untrusted code checkout or script execution unless the workflow first proves the checked-out ref cannot control the executed code.
- Preserve third-party action pinning to full commit SHAs with adjacent version comments when practical. Use `bash`, prefer `set -euo pipefail` for multiline scripts, quote variables and validate untrusted PR inputs before shell use.
- Never expose secrets, private machine addresses, account-local URLs or private remote-access hostnames in logs, summaries, artifacts, screenshots or PR bodies.

## Routing

- Prefer `paths` or `paths-ignore` for expensive workflows. Justify broad `pull_request` and `push` triggers. Keep required checks stable. Path-conditional required workflows need an always-reporting gate job for success, failure or explicit skip.
- Cancel superseded PR runs with `concurrency`. Never cancel deployments, releases, database resets or external-state jobs without proven idempotency and safe cleanup.
- Block PRs only for merge-critical correctness, security and deploy confidence. Move broad hygiene to `main`, nightly, release or manual workflows unless fast and high-signal.
- Before adding a job, identify the protected change class among docs, workflow/security, frontend UI, API, Payload schema, migration, dependency, deployment and release.
- Never add full builds, full suites, preview deploys or E2E for docs/metadata-only changes unless the files affect generated runtime output.
- Dev-tool patches may use narrow checks. Runtime dependencies require affected builds/tests. Framework core or security updates need broader checks.
- Filter by path first and use dependency routing when available. Narrow checks on shared runtime files only with explicit downstream impact coverage.
- Reuse repo Node/pnpm versions, caches, scripts and summary writers before adding install/build work. Avoid repeated setup. Measure end-to-end feedback time and total runner work separately. Parallel jobs may repeat setup.

## Evidence and validation

- Upload only artifacts needed for review, debugging, coverage or audit. Keep them for the shortest useful review period.
- Summarize status, skip reasons, affected paths and useful next debugging commands concisely.
- Run `pnpm check` for workflow, GitHub script or CI-critical changes. Recommend the security reviewer before handoff for workflow changes affecting permissions, secrets, token scope, third-party actions or shell execution.
