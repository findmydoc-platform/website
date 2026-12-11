import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { isDeepStrictEqual } from 'node:util'
import { normalizePreviewRecipients } from './recipients.mjs'
import { activeState, profile, readConfiguration, recipientsKey, SettingsAccessDenied } from './vercel.mjs'

export async function runPreviewEmail(argv, input, provider, ci = Boolean(process.env.CI)) {
  function result(data, text, exitCode = 0) {
    return { output: argv.includes('--json') ? JSON.stringify(data) : text, exitCode }
  }
  try {
    const args = argv[0] === '--' ? argv.slice(1) : argv
    if (args.length !== (args.includes('--json') ? 2 : 1)) throw new Error()
    const command = args.find((arg) => arg !== '--json')
    if (!['list', 'status', 'check', 'add', 'remove'].includes(command)) throw new Error()
    if (command === 'list' && ci) throw new Error()
    const addresses =
      command !== 'list' && command !== 'status'
        ? normalizePreviewRecipients(
            (await input()).replace(/\r?\n$/, '').split(/\r?\n/),
            command === 'check' ? 'stored' : 'batch',
          )
        : []
    if (command === 'check' && addresses.length !== 1) throw new Error()
    const saved = await readConfiguration(provider, command === 'status' || command === 'check')
    if (command === 'check') {
      const state = await activeState(provider, saved, addresses[0]).catch(() => undefined)
      const configured =
        state?.configured ??
        (saved.recipients.includes(addresses[0]) ? true : saved.legacyDigests.length ? null : false)
      const active = state?.active ?? null
      const outcome =
        active === null
          ? 'unverifiable'
          : configured
            ? active
              ? 'approved'
              : 'pending-addition'
            : active
              ? 'pending-removal'
              : 'absent'
      return result(
        { outcome, configured, active, deploymentId: state?.deploymentId },
        `${outcome}. Saved: ${configured ?? 'unknown'}. Active: ${active ?? 'unknown'}${state ? ' on ' + state.deploymentId : ''}.`,
        state ? 0 : 1,
      )
    }
    if (command === 'status') {
      const state = await activeState(provider, saved).catch(() => undefined)
      if (!state) return result({ outcome: 'unknown' }, 'Cannot verify active Preview approvals.', 1)
      const { matches, deploymentId, unresolvedLegacyCount, activeUnresolvedLegacyCount } = state
      return result(
        { outcome: matches ? 'match' : 'different', deploymentId, unresolvedLegacyCount, activeUnresolvedLegacyCount },
        `Saved and active approvals ${matches ? 'match' : 'differ'} on ${deploymentId}. Unresolved legacy approvals: saved ${unresolvedLegacyCount}, active ${activeUnresolvedLegacyCount}.`,
      )
    }
    const { recipients } = saved
    if (command === 'add' || command === 'remove') {
      if (saved.legacyDigests.length) {
        if (command === 'remove') {
          let deploymentId
          for (const address of addresses) {
            const state = await activeState(provider, saved, address)
            if (deploymentId && deploymentId !== state.deploymentId) throw new Error()
            deploymentId = state.deploymentId
            if (state.legacyBlocked)
              return result(
                { outcome: 'blocked' },
                'A legacy approval would override this removal. Reconcile it before editing.',
                1,
              )
          }
        } else await activeState(provider, saved)
      }
      const next =
        command === 'remove'
          ? recipients.filter((address) => !addresses.includes(address))
          : [...new Set([...recipients, ...addresses])]
      const changedCount = Math.abs(next.length - recipients.length)
      if (!changedCount) return result({ outcome: 'unchanged' }, 'Saved Preview approvals are unchanged.')
      if (!isDeepStrictEqual(saved, await readConfiguration(provider)))
        return result({ outcome: 'conflict' }, 'The saved configuration changed. Review it before editing.', 1)
      try {
        if (!saved.list?.id) {
          await provider.write(`/v10/projects/${saved.projectId}/env?teamId=${saved.teamId}`, 'POST', {
            value: JSON.stringify(next),
            key: recipientsKey,
            target: ['preview'],
            type: 'encrypted',
          })
        } else
          await provider.write(
            `/v9/projects/${saved.projectId}/env/${saved.list?.id}?teamId=${saved.teamId}`,
            'PATCH',
            { value: JSON.stringify(next) },
          )
        const actual = await readConfiguration(provider)
        if (
          !actual.list?.id ||
          (saved.list?.id && actual.list?.id !== saved.list?.id) ||
          actual.projectId !== saved.projectId ||
          actual.teamId !== saved.teamId ||
          !isDeepStrictEqual(actual.legacy, saved.legacy) ||
          !isDeepStrictEqual(new Set(actual.recipients), new Set(next))
        )
          throw new Error()
      } catch (error) {
        const denied = error instanceof SettingsAccessDenied
        return result(
          {
            outcome: 'uncertain',
            ...(denied ? { reason: 'access-denied', resource: error.resource, operation: error.operation } : {}),
          },
          `${denied ? error.message + ' ' : ''}Write unverified. Inspect the saved configuration before retrying or deploying.`,
          1,
        )
      }
      const finalRemoval = next.length === 0 && saved.legacyDigests.length === 0
      return result(
        { outcome: 'changed', changedCount, finalRemoval },
        `Changed ${changedCount} saved approvals. Deploy Preview separately to activate.${finalRemoval ? ' Warning: activation will suppress all real Preview email.' : ''}`,
      )
    }
    const unresolvedLegacyCount = saved.legacyDigests.length
      ? await activeState(provider, saved)
          .then((state) => state.unresolvedLegacyCount)
          .catch(() => null)
      : 0
    return result(
      { outcome: 'listed', recipients, unresolvedLegacyCount },
      [
        `Saved Preview recipients (${recipients.length})`,
        ...recipients,
        `Unresolved legacy approvals: ${unresolvedLegacyCount ?? 'unknown'}`,
      ].join('\n'),
      unresolvedLegacyCount === null ? 1 : 0,
    )
  } catch (error) {
    if (error instanceof SettingsAccessDenied)
      return result(
        { outcome: 'access-denied', resource: error.resource, operation: error.operation },
        error.message,
        1,
      )
    return result({ outcome: 'failed' }, 'Could not verify the request or the saved Preview configuration.', 1)
  }
}

async function readAddresses() {
  if (!process.stdin.isTTY) return readFileSync(0, 'utf8')
  process.stderr.write('Enter one address per line. Input is hidden. Press Ctrl+D to finish.\n')
  const input = createInterface({ input: process.stdin, terminal: true, historySize: 0 })
  const lines = []
  let cancelled = false
  input.on('SIGINT', () => {
    cancelled = true
    input.close()
  })
  for await (const line of input) lines.push(line)
  if (cancelled) throw new Error()
  return lines.join('\n') + '\n'
}

if (import.meta.main) {
  const { output, exitCode } = await runPreviewEmail(process.argv.slice(2), readAddresses, profile)
  process.stdout.write(output + '\n')
  process.exitCode = exitCode
}
