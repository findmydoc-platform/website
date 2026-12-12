# Codex Specialist Subagents

This repository defines project-scoped Codex subagents for narrow review work that should not pollute the main task context.

## Why this split exists

Use the two Codex layers for different jobs:

- `AGENTS.md`: repository and path-scoped baseline rules that should always apply.
- `.codex/agents/*.toml`: explicit specialist subagents for delegated ownership of one concern.

This setup keeps specialist instructions scoped to the changes they review. [The root instructions](../../AGENTS.md#repo-local-agents) govern when a review can start.

The relevant Codex docs are:

- [Subagents](https://developers.openai.com/codex/subagents)
- [Agents SDK orchestration and handoffs](https://developers.openai.com/api/docs/guides/agents/orchestration)

## Repository configuration

Project-level subagent defaults live in [`/.codex/config.toml`](../../.codex/config.toml):

- `max_threads = 4`
- `max_depth = 1`

This allows parallel review across a small set of specialists while preventing recursive fan-out.

The specialist files under [`/.codex/agents`](../../.codex/agents) also disable a small set of broad skills per reviewer through stable `skills.config.name` selectors so the reviewers stay narrow without depending on workstation-local plugin cache paths.

After a plugin update, verify that each configured skill name still resolves. Do not replace a missing selector with a versioned cache path; update the stable plugin and skill identity instead.

## Available specialists

- `security_reviewer`
  - Read-only reviewer for auth, access control, unsafe input or output handling, trust boundaries, and backend security risks.
- `accessibility_reviewer`
  - Read-only reviewer for semantic HTML, keyboard behavior, focus management, form accessibility, and ARIA usage.
- `mobile_ui_reviewer`
  - Read-only reviewer for mobile-first UI behavior, responsive layout failures, and touch-first interaction risks.
- `web_vitals_reviewer`
  - Read-only reviewer for LCP, INP, CLS, hydration cost, asset loading, and route-level frontend performance risks.
- `seo_reviewer`
  - Read-only reviewer for crawlability, indexation, metadata, structured data, initial HTML, and search-facing rendering behavior.
- `storybook_reviewer`
  - Read-only reviewer for Storybook preview setup, story isolation, MSW usage, play functions, and story governance.
- `agent_instruction_reviewer`
  - Read-only reviewer for changes to approval rules, instruction precedence, or skill scope.

Specialists gather evidence and findings. Automatic execution requires enforced read-only permissions in the review environment.

## Automatic change reviews

1. After local validation, identify the affected surfaces in the authorized Website diff. Select the matching reviewers using their descriptions and the applicable path-local instructions.
2. Use the accepted base instructions to determine authorization. Follow the explicit approval path for changes to approval rules, instruction precedence, or skill scope. Repository audits require an explicit request.
3. Use a local Codex review mode only after verifying its effective tool permissions. It must allow reads of the review scope and deny file edits, external writes, and permission escalation. A shell sandbox test covers shell commands. Verify any available delegation and connector tools separately. A specialist role inherits session permissions, so check the session as well as the agent definition. Use the existing explicit approval path when verified read-only permissions are unavailable.
4. Give each matching role the relevant diff, repository context, and validation evidence. Run a role once for that diff and revisit it if a later change affects its scope. Record which roles ran, what they reviewed, and why any matching role was skipped.
5. The coordinator checks the findings against the diff, presents all findings, and applies the severity and fix confirmation rules in [the root instructions](../../AGENTS.md#repo-local-agents).

## How to use them

Use a direct prompt for an explicitly authorized individual specialist review:

```text
Have accessibility_reviewer audit the affected frontend files only and report concrete findings with file references.
```

```text
Have security_reviewer review src/app/api and src/hooks for privilege-boundary or input-validation risks only.
```

```text
Have agent_instruction_reviewer review the changed approval rules in .codex/rules and check the documented direct and wrapped command forms.
```

Use a direct orchestration prompt when you want multiple specialists:

```text
Review this branch against origin/main.
Spawn security_reviewer, accessibility_reviewer, web_vitals_reviewer, and seo_reviewer in parallel.
Keep them read-only, wait for all of them, and summarize the findings by severity.
```

Limit scope aggressively when possible:

- the current diff versus `origin/main`
- a named route such as `src/app/(frontend)/clinics/[slug]`
- a named component subtree such as `src/components/organisms/Form`
- a backend area such as `src/app/api` or `src/hooks`
- an instruction surface such as `AGENTS.md`, `.codex/agents`, `.codex/rules`, or `.codex/skills`

## Why not put this in `AGENTS.md`

Putting all specialties into the repository-wide `AGENTS.md` would make them part of nearly every task. That increases context size, causes instruction conflicts, and weakens specialist quality.

Subagents are the right layer when:

- a concern is narrow and expert-driven
- the review can run in parallel
- the result should come back as findings, not silently alter the main task behavior
