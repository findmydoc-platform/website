import { z } from 'zod'

import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { workspaceRoles, type WorkspaceRole, type WorkspaceConfiguration } from './configuration'
import { directoryCredentials } from './credentials'
import type { GoogleIdentity } from './identity'

const directory = 'https://admin.googleapis.com/admin/directory/v1'
const present = z.string().regex(/^\S+$/)
const account = z.object({
  id: present,
  primaryEmail: z.email(),
  suspended: z.literal(false),
  archived: z.literal(false),
})
const member = z.object({
  id: present,
  type: z.enum(['USER', 'CUSTOMER', 'EXTERNAL', 'GROUP']),
  status: present.optional(),
})
const members = z.object({
  members: z.array(member),
  nextPageToken: present.optional(),
  kind: z.literal('admin#directory#members').optional(),
  etag: present.optional(),
})
const metadata = z.strictObject({ kind: z.literal('admin#directory#members'), etag: present })
const absent = z.strictObject({ isMember: z.literal(false) })
type Reader = (url: URL) => Promise<unknown>

function reader(token: string, signal: AbortSignal): Reader {
  return async (url) => {
    signal.throwIfAborted()
    const response = await fetch(url, {
      signal,
      redirect: 'error',
      cache: 'no-store',
      headers: { authorization: 'Bearer ' + token },
    })
    if (response.status !== 200) {
      await response.body?.cancel()
      throw new Error('Directory unavailable')
    }
    return response.json()
  }
}

async function activeAccount(read: Reader, identity: GoogleIdentity) {
  const url = new URL(directory + '/users/' + encodeURIComponent(identity.id))
  url.searchParams.set('fields', 'id,primaryEmail,suspended,archived')
  const user = account.parse(await read(url))
  return user.id === identity.id && normalizeEmail(user.primaryEmail) === identity.email
}

function groupRoot(group: string) {
  return directory + '/groups/' + encodeURIComponent(group)
}

type Membership = 'active' | 'inactive' | 'absent' | 'omitted'

async function directMembership(read: Reader, group: string, id: string): Promise<Membership> {
  const url = new URL(groupRoot(group) + '/members')
  url.searchParams.set('fields', 'kind,etag,members(id,type,status),nextPageToken')
  url.searchParams.set('includeDerivedMembership', 'false')
  url.searchParams.set('maxResults', '200')
  const pages = new Set<string>()
  const users = new Set<string>()
  let membership: Membership = 'absent'
  for (;;) {
    const data = await read(url)
    if (!pages.size && metadata.safeParse(data).success) return 'omitted'
    const page = members.parse(data)
    for (const entry of page.members) {
      if (entry.type !== 'USER') continue
      if (!entry.status || users.has(entry.id)) throw new Error('Ambiguous directory member')
      users.add(entry.id)
      if (entry.id === id) membership = entry.status === 'ACTIVE' ? 'active' : 'inactive'
    }
    const next = page.nextPageToken
    if (!next) return membership
    if (pages.has(next)) throw new Error('Repeated directory page')
    pages.add(next)
    url.searchParams.set('pageToken', next)
  }
}

async function confirmAbsence(read: Reader, group: string, id: string) {
  const url = new URL(groupRoot(group) + '/hasMember/' + encodeURIComponent(id))
  url.searchParams.set('fields', 'isMember')
  return absent.safeParse(await read(url)).success
}

export async function checkWorkspaceRole(
  config: WorkspaceConfiguration,
  identity: GoogleIdentity,
  role: WorkspaceRole,
  requestSignal: AbortSignal,
  workloadToken?: string | null,
) {
  const controller = new AbortController()
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(10000), controller.signal])
  try {
    const token = await directoryCredentials(config, signal, workloadToken)
    const read = reader(token, signal)
    const [active, ...groups] = await Promise.all([
      activeAccount(read, identity),
      ...workspaceRoles.map((candidate) => directMembership(read, config.groups[candidate], identity.id)),
    ])
    if (!active || groups[workspaceRoles.indexOf(role)] !== 'active') return false
    if (groups.includes('inactive') || groups.filter((group) => group === 'active').length !== 1) return false
    const omitted = workspaceRoles.filter((_, index) => groups[index] === 'omitted')
    const confirmed = await Promise.all(
      omitted.map((candidate) => confirmAbsence(read, config.groups[candidate], identity.id)),
    )
    return !signal.aborted && confirmed.every(Boolean)
  } catch {
    return false
  } finally {
    controller.abort()
  }
}
