---
name: preview-email
description: Manage findmydoc Website Preview email recipients only when the user explicitly invokes $preview-email.
---

# Preview email recipients

Run the bundled CLI with Node.js 24.22.3 or later and the standard Vercel CLI on PATH. Resolve the skill
directory from this SKILL.md and run the commands below from that directory. The scripts need no package
installation, Website checkout or shell profile scripts. Use only the signed-in findmydoc Vercel profile
at `~/.vercel-findmydoc` for team `findmydoc` and project `findmydoc-portal`. Stop if it is unavailable.

A bare invocation grants no write or list access. Ask which operation
the user wants if it is unclear. Never infer an edit from a question about approval or delivery.

| User request                        | Command                                        |
| ----------------------------------- | ---------------------------------------------- |
| Compare saved and active approvals  | `node scripts/preview-email.mjs status --json` |
| Check one mailbox                   | `node scripts/preview-email.mjs check --json`  |
| Show the saved addresses explicitly | `node scripts/preview-email.mjs list --json`   |
| Add the specified mailboxes         | `node scripts/preview-email.mjs add --json`    |
| Remove the specified mailboxes      | `node scripts/preview-email.mjs remove --json` |

An explicit add or remove request authorizes that edit without a second prompt. Submit the full batch once.
For check, add and remove, pass addresses as data on standard input, one per line, then close input. Disable terminal
echo. Keep addresses out of shell commands, arguments, URLs, files and logs. Never run list to answer a check.

Report saved and active state separately. Only an explicit list request may reveal addresses in a private reply.
Mention that chat history retains them. Preserve warnings about legacy coverage, blocked removals and the last
approval. A saved change needs a separate Preview deployment. Unknown membership is inconclusive.

Stop on a conflict, failed verification or access error. Report the safe outcome without retrying, rolling back,
dumping the environment or bypassing the CLI. Never deploy, trigger a worker or send a test message through this skill.

## Reading results

- `check` reports `approved`, `absent`, `pending-addition` or `pending-removal`. Treat `unverifiable` as unknown.
- `status` compares the saved and active sets. During migration, `match` requires further attention if either
  `unresolvedLegacyCount` or `activeUnresolvedLegacyCount` is nonzero. Older approvals may still be effective.
- `unchanged` means no write was needed. A `changed` response verifies the saved set only.
- An authorized operator needs the protected status endpoint on the serving Preview deployment for active
  checks. If deployment protection requires it, supply `PREVIEW_EMAIL_STATUS_BYPASS_SECRET` privately to the
  process. Never display credentials or pull the environment into a local file.
