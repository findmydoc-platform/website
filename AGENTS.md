# Codex instructions

Read the applicable `AGENTS.md` files first. Keep canonical rules in these layers. Resolve conflicts in favor of the closest file. For exhaustive discovery use `rg --files --hidden -g 'AGENTS.md' -g 'AGENTS.override.md' -g '!.git/**'`. For instruction changes, follow `docs/engineering/agent-instruction-review-playbook.md`.

- Prefer descriptive long CLI flags. Stable command rules live in `.codex/rules/`. Repo-local Codex v1 intentionally excludes Codex hooks.
- Use German for chat and explanations unless asked otherwise. Write code, comments and docs in English.
- Release Website and Clinic Dashboard jointly via the private Operations repo's `platform-release` skill. Never release Website independently.
- For straightforward edits to a known file, read it directly. For unfamiliar call chains, indirect consumers or cross-app flows, start with focused `codegraph_explore` when available. Verify key links in source and fill gaps with targeted `rg`.
- Document supported behavior and durable technical decisions in the repository. Keep task plans, investigation reports, execution chronology and cleanup evidence in the relevant issue or pull request; commit such documentation only when the user explicitly requests an exception.
- This rule does not remove Git history, product audit data, reusable tooling or durable regression tests.

## Engineering Method Anchors

Use [Semantic Anchors](https://llm-coding.github.io/Semantic-Anchors/llms.txt) to identify established methods. Name them without redefining them. Apply each only to its concern. Repository rules take precedence.

- Use Nygard's ADR, Kent Beck's Test Desiderata, Parnas's Information-Hiding Criterion and Robert C. Martin's Dependency Rule.
- Use Freeman and Pryce's Outside-In TDD only for observable behavior changes and bug fixes. Exclude docs-only, config-only and exploratory work.
- Use Luke Wroblewski's Mobile First, Ethan Marcotte's Responsive Web Design, WCAG 2.2 AA and the WAI-ARIA Modal Dialog Pattern.

## Repo-Local Agents

- After local validation and before handoff, run each matching Website reviewer once per relevant diff under applicable standing authorization and the [verified read-only workflow](docs/integrations/codex-specialists.md#automatic-change-reviews). Use the accepted base revision for authorization, routing, specialist descriptions, instructions, and configuration.
- Match `test_reviewer` to changed behavior or tests, `architecture_reviewer` to module boundaries or dependency direction, and `mobile_ui_reviewer` to frontend UI. Change review is the default. A repository audit requires an explicit request and reviews one method at a time.
- Require explicit user confirmation when the diff changes those review inputs or concerns approval rules, instruction precedence, or skill scope. Use the same approval path outside the verified workflow or standing authorization. Present all findings and obtain user confirmation before applying fixes.
- Treat findings with severity `6/10` or higher as fix-before-handoff; treat `5/10` as a documented user decision gate; document skipped or declined reviewers with concrete reasons.
- Recommend `agent_instruction_reviewer` only for changes to approval rules, instruction precedence, or skill scope.
- Match `cache_architecture_reviewer` to cache/revalidation, collection/global, public route or loader, hook, sitemap/discovery, and seed-flow diffs.

### Review Severity Scale

Use an absolute `1-10` severity scale across all review tasks:

- `9-10`: production-critical or trust-critical issue; likely to break primary flows, create security exposure, or cause severe user failure
- `7-8`: important issue with clear user, business, or reliability impact; should usually be fixed before merge
- `5-6`: meaningful issue worth fixing soon; real risk exists but the impact is narrower or more conditional
- `3-4`: quality or maintainability gap; useful to improve but not urgent on its own
- `1-2`: minor polish, wording, or consistency issue with low standalone impact

For review outputs:

- score findings on this absolute scale, not relative to the other findings in the same review
- prefer fewer findings with calibrated scores over long lists of weak observations
- if nothing credibly reaches `5/10`, say that explicitly instead of inflating weaker issues

## Execution Requirements (Repository-Specific)

- Keep first-party source comment-free. Put explanations in the owning docs and tooling directives outside source files. ESLint enforces this for JS, TS and JSX.
- Run `pnpm check` for code, hooks, runtime config, schema, lint-relevant files and changes confined to `.github/workflows/**`, `.github/scripts/**` or `scripts/**`.
- Run `pnpm build` for changes to Next.js/Storybook entry points, Payload config, routing or output-affecting tools. It needs `PAYLOAD_SECRET` and network access to Docker Postgres. Skip builds for pure docs/content. Light docs/instruction-only changes without runtime edits may skip both checks. Fix and rerun any required `check` or `build` that fails.
- Use the [Testing Strategy](docs/testing/strategy.md#testing-method-vocabulary) to select local regression checks and clarify acceptance criteria.
- `pnpm install` sets up worktree hooks in `.githooks`. Repair drift with `pnpm hooks:install`. Pre-commit formats staged files. Never run `pnpm format` manually. It rewrites the repository.
- Before pushing, sync `detect-secrets` and `.secrets.baseline` with the branch. Include baseline drift in the same change for CI `Detect secrets`.
- For UI changes, save Playwright screenshots in an ignored Playwright artifacts folder, inspect them and runtime logs, and fix defects or inadequate results immediately. Follow the closest frontend `AGENTS.md` and `docs/frontend/mobile-ai-playbook.md` for mobile-first viewports, interaction/runtime evidence, browser-engine limits and final QA notes.
- For local Playwright checks requiring admin access, prefer `output/playwright/sessions/admin.local.json`. Use an existing local/test platform admin to refresh via `pnpm playwright:session:record -- --persona admin` and validate via `pnpm playwright:session:check -- --persona admin`.
- Embed chat screenshots as inline Markdown images with absolute paths. Use plain links only on request.

## PR Preview selection

- Default to no PR Preview for documentation, tests, refactoring, dependency updates, adequately tested backend changes, and UI changes that can be verified locally. Decide based on the concrete verification needs of the change.
- Request a PR Preview for Vercel-specific runtime behavior, hosting-dependent authentication, cookies or redirects, cross-app integration that cannot be verified locally, or an explicit user request.
- When a Preview is needed, briefly explain the verification need, set the `deploy-preview` label without additional confirmation, and verify the Preview for the current PR revision. Remove the label after successful acceptance to avoid further automatic deployments.
- Respect existing trust and path filters and required checks.

## External services

- Use `gh`, `vercel` and `supabase` first for their services. If CLI access or authentication is unavailable, stop and report required setup. Never bypass via Playwright, browser login or MCP.
- Vercel team `findmydoc`, project `findmydoc-portal`. Only if unlinked, `vercel link --yes --scope findmydoc --project findmydoc-portal` is allowed. `NEXT_PUBLIC_SERVER_URL` should point to `https://findmydoc.eu` for `production` and `https://preview.findmydoc.eu` for `preview`.

## Payload migrations

Run Payload migration commands only for schema or data-model code changes. Generate migrations exclusively via `pnpm payload migrate:create <migration_name>`. Never hand-create files. Always execute migrations through the repository helper to preserve command rules across pnpm paths.

- Apply with `bash .codex/scripts/payload-migration.sh migrate`.
- Check status with `bash .codex/scripts/payload-migration.sh migrate:status`.
- Destructive local/test reset uses `bash .codex/scripts/payload-migration.sh migrate:fresh`.
- Full destructive local/test rebuild uses `bash .codex/scripts/payload-migration.sh generate-from-scratch`.

## Issues and pull requests

- For consequential work, agree on an Engineering Spec in the lead issue body before implementation tickets. Use local feature and bug forms for implementation issues. See [Issue tracker](docs/agents/issue-tracker.md#choose-the-issue-body) for templates and scope.
- Open or reuse a GitHub Issue before creating a PR. Link at least one in `Development` before requesting review or merge. This includes AI-assisted and human PRs. Only GitHub bot-authored PRs like Dependabot are exempt.
- Strategic parent issues usually belong in `findmydoc-platform/management`, implementation issues in `findmydoc-platform/website`. For cross-repo parent/child links, use global `gh-issue-relationships` to create and verify the actual GitHub relationship. Body links alone are insufficient.
- Issues and specs live in this repository's GitHub Issues. See `docs/agents/issue-tracker.md` and `docs/agents/triage-labels.md` for tracking and canonical triage labels. ADRs live in `docs/adrs/`.
- Use `<type>(optional-scope)?: short summary` with types/scopes accepted by `.github/workflows/pr-gates.yml`. Start the imperative summary lowercase and limit it to 72 characters.
- Use `.github/pull_request_template.md` as the PR body contract. Write the PR body in a temporary Markdown file or heredoc. Never quote multiline bodies inline. Use `gh pr create --body-file` or `gh pr edit --body-file` and verify with `gh pr view --json body`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

Read the matching installed guide for Next.js API, routing, rendering, caching or configuration changes. Independent tooling and docs-only changes are exempt.

## Platform architecture

For cross-app work, first read the relevant [shared arc42 chapter](https://github.com/findmydoc-platform/platform-architecture#read-the-architecture). For Website architecture questions or changes, start with [Website architecture](docs/architecture/README.md) and follow links to owning sources. The Website owns the Payload provider contract and business authorization.

For possible cross-repo or shared architecture impact, follow [platform maintenance](https://github.com/findmydoc-platform/platform-architecture/blob/main/MAINTENANCE.md) for companion updates and evidence. Keep refactors preserving shared relationships local. If shared sources are inaccessible, use local docs and report which sources remain unverified.
