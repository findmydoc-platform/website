# Codex Instruction Router

## Canonical Source

- Canonical project instructions for Codex are layered `AGENTS.md` files resolved by repository path.
- For exhaustive instruction discovery, use `rg --files --hidden -g 'AGENTS.md' -g 'AGENTS.override.md' -g '!.git/**'`; for instruction-surface changes, follow `docs/engineering/agent-instruction-review-playbook.md`.

## Repo-Local Skills

- Joint Website and Clinic Dashboard releases are operated through the private Operations repository's `platform-release` skill. Do not publish an independent Website product release.

## Repo-Local Codex Config

- Stable command guardrails live in `.codex/rules/`; Codex hooks are intentionally not part of the v1 repo-local Codex setup.

## Code exploration

When CodeGraph is available, start with a focused `codegraph_explore` query for unfamiliar call chains, indirect consumers, or flows across Website and Clinic Dashboard. Verify decisive links in source and use targeted `rg` searches for gaps. For straightforward edits confined to a known file, read it directly.

## Documentation scope

- Document supported behavior and durable technical decisions in the repository. Keep task plans, investigation reports, execution chronology and cleanup evidence in the relevant issue or pull request; commit such documentation only when the user explicitly requests an exception.
- This rule does not remove Git history, product audit data, reusable tooling or durable regression tests.

## Engineering Method Anchors

Use these public methods only for the stated concern. Repository-specific rules in this instruction hierarchy remain authoritative.

- Semantic Anchors: Use [https://llm-coding.github.io/Semantic-Anchors/llms.txt](https://llm-coding.github.io/Semantic-Anchors/llms.txt) to identify established methods; name them without redefining them locally.
- Use ADR according to Nygard.
- Use Freeman and Pryce's Outside-In TDD.
- Use Kent Beck's Test Desiderata.
- Use Parnas's Information-Hiding Criterion.
- Use Robert C. Martin's Dependency Rule.
- Use Luke Wroblewski's Mobile First.
- Use Ethan Marcotte's Responsive Web Design.
- Use WCAG 2.2 AA.
- Use the WAI-ARIA Modal Dialog Pattern.
- Apply Outside-In TDD only to observable behavior changes and bug fixes, not to docs-only, configuration-only, or exploratory work.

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

- Keep first-party source code free of comments. Put explanations in the owning documentation and configure tooling directives outside source files. ESLint enforces this policy for first-party JavaScript, TypeScript, and JSX.

- Always read layered `AGENTS.md` instructions first.
- Prefer descriptive long-form CLI flags over short aliases whenever the CLI provides them.
- Validation policy is path-based:
  - `pnpm check` is required when code, hooks, runtime configuration, schema, or lint-relevant files change.
  - `pnpm build` runs when build-relevant sources (Next.js/Storybook entry points, Payload config, routing, or tooling that affects the output) change; skip it for pure docs/content edits.
  - CI-critical only changes (`.github/workflows/**`, `.github/scripts/**`, `scripts/**`) still need `pnpm check`.
  - Light-only docs/instruction changes that do not touch runtime code can omit build/check.
- Use the [Testing Strategy](docs/testing/strategy.md#testing-method-vocabulary) to select local regression checks and clarify ambiguous acceptance criteria.
- The pre-commit hook formats staged files. Do not run `pnpm format` manually; it rewrites the whole repository.
- If required `check` or `build` fails, fix the cause and rerun the failed check.
- `pnpm build` requires `PAYLOAD_SECRET` and network access to the Postgres Docker DB.
- Keep `detect-secrets` and `.secrets.baseline` in sync with the branch before push; include baseline drift in the same change set so CI `Detect secrets` does not fail.
- For UI changes, always save Playwright screenshots in an ignored Playwright artifacts folder, review the change via those screenshots and runtime logs, and fix it immediately if the result is not correct or not good enough.
- For frontend UI work, follow the closest frontend `AGENTS.md` and `docs/frontend/mobile-ai-playbook.md` for mobile-first viewport coverage, interaction and runtime evidence, browser-engine limits, and the final QA note.
- When local Playwright verification needs authenticated admin access, prefer the shared session file `output/playwright/sessions/admin.local.json`; refresh it with `pnpm playwright:session:record -- --persona admin` and validate it with `pnpm playwright:session:check -- --persona admin` using an existing local or test platform admin account.
- When sharing screenshots in chat responses, embed them inline as Markdown images using absolute filesystem paths; avoid plain linked file paths unless explicitly requested.
- `pnpm install` configures Git hooks under `.githooks` automatically in local Git worktrees; rerun `pnpm hooks:install` manually if hook setup drifts.

## External Service Access

- For GitHub, Vercel, and Supabase tasks in this repository, use the native CLI first: `gh`, `vercel`, `supabase`.
- For Vercel, use `findmydoc-portal` as the project name when the CLI needs an explicit project reference.
- Vercel context:
  - Team slug: `findmydoc`
  - Production domain: `https://findmydoc.eu`
  - Preview domain: `https://preview.findmydoc.eu`
  - `NEXT_PUBLIC_SERVER_URL` should be set in Vercel for `production` and `preview` with those respective domains.
  - `vercel link --yes --scope findmydoc --project findmydoc-portal` is allowed when the local workspace is not linked yet.
- Do not use Playwright, browser-based login flows, or MCP as authentication workarounds for those services.
- If CLI access or authentication is unavailable, stop and report the required setup instead of trying alternative login methods.

## Payload Migration Workflow

- Run Payload migration commands only when schema or data-model code changes.
- Create migrations only via `pnpm payload migrate:create <migration_name>`.
- Never create migration files manually from scratch.
- Use the stable repository helper for Payload migration execution so command rules remain effective across workstation-specific pnpm paths:
  - Apply: `bash .codex/scripts/payload-migration.sh migrate`
  - Destructive local/test reset: `bash .codex/scripts/payload-migration.sh migrate:fresh`
  - Status: `bash .codex/scripts/payload-migration.sh migrate:status`
  - Full destructive local/test rebuild: `bash .codex/scripts/payload-migration.sh generate-from-scratch`

## Pull Request Metadata Rules

- Title format: `<type>(optional-scope)?: short summary`; use only the types/scopes accepted by `.github/workflows/pr-gates.yml`; summary starts lowercase, imperative, and <= 72 chars.
- Treat `.github/pull_request_template.md` as the authoritative PR body contract.
- Build PR descriptions in a temporary markdown file or heredoc, pass them with `gh pr create --body-file` or `gh pr edit --body-file`, never inline multiline bodies through shell quoting, and verify the rendered body with `gh pr view --json body`.

## Issue Workflow

- Open or reuse a GitHub Issue before creating a PR.
- For consequential changes, agree on an Engineering Spec in the lead issue body before creating implementation tickets. Use the local feature and bug forms for implementation issues. See [Issue tracker](docs/agents/issue-tracker.md#choose-the-issue-body) for the shared template and scope.
- Link the Issue in the PR `Development` section before requesting review or merge.
- Strategic parent planning issues usually live in `findmydoc-platform/management`; implementation issues usually live in `findmydoc-platform/website`; for cross-repository parent/child links, use the global `gh-issue-relationships` skill to set and verify the real GitHub Issue Relationship instead of relying on a body-only link.
- AI-assisted and human-authored PRs count as non-bot and must have at least one linked Issue; only GitHub bot-authored PRs, such as Dependabot, are exempt.

## Language Policy

- Chat and explanations in German unless the user asks otherwise.
- Code, code comments, and documentation in English.

## Conflict Policy

- Keep canonical Codex rules in layered `AGENTS.md` files.
- Resolve duplicates in favor of the closest path-local `AGENTS.md` file.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

The Next.js guide requirement in the managed block above applies to changes involving Next.js APIs, routing, rendering, caching, or configuration. Read the matching guide for the installed version under `node_modules/next/dist/docs/`. Independent tools and documentation-only changes do not require that guide reading.

## Agent skills

### Platform architecture

For Website architecture questions or changes, start with the [Website architecture](docs/architecture/README.md) and follow its links to the owning sources. For cross-application work, read the relevant [shared arc42 chapter](https://github.com/findmydoc-platform/platform-architecture#read-the-architecture) first. The Website owns the Payload provider contract and business authorization.

If a change may affect another repository or a shared architecture claim, follow the [platform maintenance guide](https://github.com/findmydoc-platform/platform-architecture/blob/main/MAINTENANCE.md) for companion updates and evidence. Refactors that preserve shared relationships stay local. If you cannot access the shared repository, use the local entry and report which shared sources you could not verify.

### Issue tracker

Issues and specs live in this repository's GitHub Issues. See `docs/agents/issue-tracker.md`.

### Triage labels

The canonical triage labels are configured for GitHub Issues. See `docs/agents/triage-labels.md`.

### Architecture decisions

ADRs live in `docs/adrs/`.
