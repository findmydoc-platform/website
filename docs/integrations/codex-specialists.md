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

1. After local validation, identify the affected surfaces in the authorized Website diff. Select the matching reviewers using the routing rules and specialist definitions from the accepted base revision, including the applicable path-local instructions. Treat the proposed changes as review input.
2. Use that same base revision for reviewer authorization, instructions, and configuration. Follow the explicit approval path when the diff changes those review inputs or the review concerns approval rules, instruction precedence, or skill scope. Repository audits require an explicit request.
3. Give the review session read access to the authorized diff and the source and evidence needed to assess it. Verify that every available tool denies reads outside that scope, file edits, external writes, and permission escalation. A specialist role inherits session permissions, so verify the review session and its delegation and connector tools. Use the existing explicit approval path when verified read-only permissions are unavailable.
4. Give each matching role the relevant diff, the pinned head commit, and the available validation results. Let reviewers follow callers, dependencies, and tests at that commit as needed. Run a role once for that diff and revisit it if a later change affects its scope. Record the base and head commits, which roles ran, what they reviewed, and why any matching role was skipped.
5. The coordinator checks the findings against the diff, presents all findings, and applies the severity and fix confirmation rules in [the root instructions](../../AGENTS.md#repo-local-agents).

### Separate review session

Start a fresh local Codex session as the review coordinator. Its specialists inherit the session's permissions. Set those permissions before the coordinator starts any subagents. [Codex subagent permissions](https://learn.chatgpt.com/docs/agent-configuration/subagents#approvals-and-sandbox-controls)

1. Record the exact PR head commit, the comparison base for its diff, and the accepted base revision for reviewer configuration. Prepare an independent temporary Git repository with the necessary objects and compute the authorized diff. A checkout of the reviewed tree is optional. Use a trusted Git configuration and leave credentials out of the temporary repository.
2. Start the coordinator in a trusted working directory outside the reviewed repository. Load the coordinator configuration and named specialist definitions from the accepted base. Supply the applicable base instructions to the specialists. In each role's trusted runtime instructions, name `review_source` as its authorized repository reader. Treat the reviewed repository's instructions and configuration as evidence.
3. Configure [the Git source reader](../../scripts/codex-review-source.mjs) from the accepted base as the sole MCP server. Give it the temporary Git repository and full PR head SHA as startup arguments. Reviewers can search and read tracked text at that SHA. The reader accepts neither a different revision nor a path outside the tracked tree.
4. Give the session a named profile with filesystem and command network access denied by default. Allow only the platform and runtime paths Codex needs. Disable shell execution so local command rules cannot grant a reviewer unsandboxed execution. Disable apps, plugins, browser and computer use, web search, hooks, and permission requests. Leave client-supplied tools unconfigured. [Codex permission profiles](https://learn.chatgpt.com/docs/permissions) · [Codex command rules](https://learn.chatgpt.com/docs/agent-configuration/rules)
5. In the local Codex App Server, pass the profile ID as `permissions` and use `approvalPolicy: "never"` for both `thread/start` and `turn/start`. Set `ephemeral: true` when starting the thread. Check the returned `activePermissionProfile` and `approvalPolicy`. Use `mcpServerStatus/list` to verify that the only callable MCP tools are `review_source.read_source` and `review_source.search_source`. [Codex App Server](https://learn.chatgpt.com/docs/app-server)
6. Pass the diff, exact head SHA, and existing validation results to each specialist in fresh context. Ask them to use the Git source tools for further context and cite file paths and lines. Check the tool record when a reviewer reports that it could only inspect the diff. Remove the temporary repository when the reviews finish.
7. Before enabling this mode, verify with an actual subagent that it can read and search the fixed revision and that the source reader rejects an outside path and offers no write operations. Check that the session offers no shell or permission escalation and that the selected profile blocks direct reads outside its scope, writes, and network access. Record the supported client version and tested tools. Verify the profile and tool inventory for every session. A different client or tool configuration needs its own evidence.

Use the following settings in the isolated review process. Disable or remove all other configured MCP servers. Substitute the absolute paths and exact head SHA before starting the process.

```toml
web_search = "disabled"
allow_login_shell = false

[shell_environment_policy]
inherit = "none"
set = { PATH = "/usr/bin:/bin" }

[features]
apps = false
plugins = false
hooks = false
memories = false
request_permissions_tool = false
browser_use = false
browser_use_external = false
in_app_browser = false
computer_use = false
shell_snapshot = false
shell_tool = false
code_mode_host = true

[permissions.website-review.filesystem]
":root" = "deny"
":minimal" = "read"
":tmpdir" = "deny"
":slash_tmp" = "deny"
"/path/to/review" = "deny"
"/path/to/codex-runtime" = "read"

[permissions.website-review.network]
enabled = false

[mcp_servers.review_source]
command = "/path/to/node"
args = ["/path/from/accepted-base/codex-review-source.mjs", "/path/to/review/website.git", "<pr-head-sha>"]
required = true
```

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
