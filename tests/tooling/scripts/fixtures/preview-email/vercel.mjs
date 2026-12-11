#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const [profile, dir, api, path, scope, team, ...args] = process.argv.slice(2)
if (
  profile !== '--global-config' ||
  dir !== join(process.env.HOME, '.vercel-findmydoc') ||
  api !== 'api' ||
  scope !== '--scope' ||
  team !== 'findmydoc' ||
  process.argv.slice(2).some((arg) => arg.includes('@'))
)
  process.exit(1)
const denial = join(process.env.HOME, 'deny')
const deny = existsSync(denial) && readFileSync(denial, 'utf8')
const writes = join(process.env.HOME, 'writes')
if (
  (deny === 'shared-settings' && path.startsWith('/v1/env?')) ||
  (deny === 'project-settings' && path.includes('/env?decrypt=')) ||
  (deny === 'write' && args.includes('--method')) ||
  (deny === 'verification' && existsSync(writes) && path.includes('/env?decrypt='))
) {
  console.error('Error: Denied for private@example.test (403)')
  process.exit(1)
}
const saved = join(process.env.HOME, 'saved')
const exists = existsSync(saved)
const target = { type: 'encrypted', target: ['preview'] }
const recipients = { ...target, id: 'list', key: 'LETTERMINT_PREVIEW_RECIPIENTS' }
const credential = { ...target, id: 'status', key: 'PREVIEW_EMAIL_STATUS_SECRET' }
if (args.includes('--method')) {
  const method = exists ? 'PATCH' : 'POST'
  const endpoint = exists
    ? '/v9/projects/prj_test/env/list?teamId=team_test'
    : '/v10/projects/prj_test/env?teamId=team_test'
  if (
    path !== endpoint ||
    args[args.indexOf('--method') + 1] !== method ||
    args[args.indexOf('--input') + 1] !== '-' ||
    !args.includes('--silent')
  )
    process.exit(1)
  const { value } = JSON.parse(readFileSync(0, 'utf8'))
  writeFileSync(saved, value)
  appendFileSync(writes, method + ' ')
  process.exit(0)
}
const owner = { id: 'team_test', slug: 'findmydoc' }
const replies = {
  '/v2/teams/findmydoc': owner,
  '/v9/projects/findmydoc-portal': { id: 'prj_test', name: 'findmydoc-portal', accountId: owner.id },
  '/v1/env?projectId=prj_test&search=PREVIEW_': { data: [], pagination: { next: null } },
  '/v10/projects/prj_test/env?decrypt=false': { envs: exists ? [credential, recipients] : [credential] },
  '/v1/projects/prj_test/env/list': { ...recipients, value: exists ? readFileSync(saved, 'utf8') : '[]' },
  '/v1/projects/prj_test/env/status': { ...credential, value: 'synthetic'.repeat(5) },
  '/v4/aliases/preview.findmydoc.eu?projectId=prj_test': {
    alias: 'preview.findmydoc.eu',
    projectId: 'prj_test',
    deploymentId: 'dpl_test',
  },
  '/v13/deployments/dpl_test': {
    id: 'dpl_test',
    projectId: 'prj_test',
    team: owner,
    target: null,
    readyState: 'READY',
  },
}
if (!replies[path]) process.exit(1)
process.stdout.write(JSON.stringify(replies[path]))
