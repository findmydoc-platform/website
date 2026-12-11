---
name: preview-email
description: Manage findmydoc Website Preview email recipients only when the user explicitly invokes $preview-email.
---

# Preview email recipients

Resolve the skill directory from this SKILL.md and run the bundled scripts there. They need no Website
checkout, package installation or shell profile scripts. If the user invokes the skill without an operation,
ask what they want before starting setup or reading any data. Never infer an edit from a question.

## Check access before handling addresses

1. Check `node --version` and `command -v vercel`. Use Node.js 24.22.3 or later. If a tool is missing,
   offer to install it with the available package manager. Wait for approval before installing.
2. Always select the findmydoc profile, even when the shell uses another account. In the child shell only,
   run `unset VERCEL_TOKEN VERCEL_ORG_ID VERCEL_PROJECT_ID` before the Vercel commands below. Leave the
   default and personal profiles untouched.
3. Run `vercel --global-config "$HOME/.vercel-findmydoc" whoami --non-interactive --json`.
   If the CLI reports `loggedIn: false` or an expired session, start
   `vercel --global-config "$HOME/.vercel-findmydoc" login` in an interactive terminal. Ask the user to
   complete the CLI sign-in with their findmydoc account. If interaction is unavailable, give the user that
   exact command to run locally. Never request credentials or sign-in codes in chat. Recheck the session
   after sign-in. Stop on cancellation, a failed login or a network error.
4. Verify project access with
   `vercel --global-config "$HOME/.vercel-findmydoc" project inspect findmydoc-portal --scope findmydoc --non-interactive`.
   If denied, name the team and project. All commands need Preview settings read access. Changes also need
   write access. Project visibility alone does not prove either permission. Report only what the CLI
   established. Do not retry login for a permission error or print raw CLI output.
5. Once access is verified, continue the original request once. If a write may already have reached Vercel,
   stop and report the uncertainty. Never replay it after sign-in.

## Run the requested operation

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

- For `access-denied`, report the denied operation and settings scope. `shared-settings` refers to shared
  environment variables on team `findmydoc`. `project-settings` refers to environment variables for
  `findmydoc-portal`. Ask the operator to check that access. Do not retry login or infer a specific role.
- For `uncertain`, stop. If the reason is `access-denied`, distinguish a denied write from a denied
  verification read. The saved result is unconfirmed in either case. Check it separately before any retry.
- `check` reports `approved`, `absent`, `pending-addition` or `pending-removal`. Treat `unverifiable` as unknown.
- `status` compares the saved and active sets. During migration, `match` requires further attention if either
  `unresolvedLegacyCount` or `activeUnresolvedLegacyCount` is nonzero. Older approvals may still be effective.
- `unchanged` means no write was needed. A `changed` response verifies the saved set only.
- An authorized operator needs the protected status endpoint on the serving Preview deployment for active
  checks. If deployment protection requires it, supply `PREVIEW_EMAIL_STATUS_BYPASS_SECRET` privately to the
  process. Never display credentials or pull the environment into a local file.
