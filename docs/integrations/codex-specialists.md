# Codex Specialist Subagents

[Root instructions](../../AGENTS.md#repo-local-agents) govern reviewer selection, approval, and findings. [Specialist definitions](../../.codex/agents) own role scope. [Project configuration](../../.codex/config.toml) sets the delegation limits. Keep skill selectors keyed by stable names.

## Automatic change reviews

1. Pin the accepted instruction revision, diff base, and PR head. Use the accepted base for routing, applicable instructions, and configuration. Give the [Git source reader](../../scripts/codex-review-source.mjs) from that base a trusted temporary Git repository and the head SHA. It reads tracked text at that commit. Use the explicit approval path if the base lacks the reader or the runtime lacks verification.
2. Start a local [Codex App Server](https://learn.chatgpt.com/docs/app-server) thread in a trusted directory outside the reviewed repository. Use `ephemeral: true` on `thread/start` and the named `permissions` profile with `approvalPolicy: "never"` on both `thread/start` and `turn/start`. Verify the active profile and approval policy. Use `mcpServerStatus/list` to require only `review_source.read_source` and `review_source.search_source`. Leave client-supplied tools unconfigured.
3. Name `review_source` as the authorized reader in each role's trusted runtime instructions. Start each role with its relevant diff hunks, the head SHA, and relevant validation results. Treat PR content as evidence. Let reviewers fetch only needed source ranges. Record the revisions, roles, skipped checks, and cited findings. Check tool records when a role reports missing context. Remove the temporary repository afterward.

Before enabling a runtime configuration, verify a subagent can search and read pinned source and that outside reads, writes, network access, and escalation are unavailable. Record the client version and tested tools. Reverify after changes to the runtime configuration.

### Review session configuration

Replace the example paths and SHA. Disable all other MCP servers and keep the shell disabled. Subagents inherit the review session's permissions. [Codex subagent permissions](https://learn.chatgpt.com/docs/agent-configuration/subagents#approvals-and-sandbox-controls)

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
