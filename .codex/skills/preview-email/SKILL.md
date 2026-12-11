---
name: preview-email
description: Manage findmydoc Website Preview email recipients only when the user explicitly invokes $preview-email.
---

# Preview email recipients

Use the Website CLI from the repository root. A bare invocation grants no write or list access. Ask which operation
the user wants if it is unclear. Never infer an edit from a question about approval or delivery.

| User request                        | Command                                     |
| ----------------------------------- | ------------------------------------------- |
| Compare saved and active approvals  | `pnpm --silent preview-email status --json` |
| Check one mailbox                   | `pnpm --silent preview-email check --json`  |
| Show the saved addresses explicitly | `pnpm --silent preview-email list --json`   |
| Add the specified mailboxes         | `pnpm --silent preview-email add --json`    |
| Remove the specified mailboxes      | `pnpm --silent preview-email remove --json` |

An explicit add or remove request authorizes that edit without a second prompt. Submit the full batch once.
For check, add and remove, pass addresses as data on standard input, one per line, then close input. Disable terminal
echo. Keep addresses out of shell commands, arguments, URLs, files and logs. Never run list to answer a check.

Report saved and active state separately. Only an explicit list request may reveal addresses in a private reply.
Mention that chat history retains them. Preserve warnings about legacy coverage, blocked removals and the last
approval. A saved change needs a separate Preview deployment. Unknown membership is inconclusive.

Stop on a conflict, failed verification or access error. Report the safe outcome without retrying, rolling back,
dumping the environment or bypassing the CLI. Never deploy, trigger a worker or send a test message through this skill.
See the [operator guide](../../../docs/engineering/transactional-email-lettermint-delivery-edge.md#preview-recipient-allowlist)
for setup, status meanings and migration.
