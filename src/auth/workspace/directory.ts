import { z } from 'zod'

import { normalizeEmail } from '@/auth/utilities/emailNormalization'
import { workspaceRoles, type WorkspaceConfiguration } from './configuration'
import { directoryCredentials } from './credentials'
import type { WorkspaceEvidence } from './eligibility'
import type { GoogleIdentity } from './identity'
import { directoryTimeoutMs } from './timing'

const directory = 'https://admin.googleapis.com/admin/directory/v1'
const present = z.string().regex(/^\S+$/)
const account = z.strictObject({
  id: present,
  primaryEmail: z.email(),
  suspended: z.boolean(),
  archived: z.boolean(),
})
const member = z.strictObject({
  id: present,
  type: z.enum(['USER', 'CUSTOMER', 'EXTERNAL', 'GROUP']),
  status: present.optional(),
})
const members = z.strictObject({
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

async function accountStatus(read: Reader, identity: GoogleIdentity) {
  const url = new URL(directory + '/users/' + encodeURIComponent(identity.id))
  url.searchParams.set('fields', 'id,primaryEmail,suspended,archived')
  const user = account.parse(await read(url))
  if (user.id !== identity.id || normalizeEmail(user.primaryEmail) !== identity.email) return null
  return user.suspended || user.archived ? 'suspended' : 'active'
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
      if (entry.type !== 'USER') {
        if (entry.id === id) throw new Error('Contradictory directory identity')
        continue
      }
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

type DirectoryCheck = { workloadToken?: string | null } & (
  { requestSignal: AbortSignal; deadline?: never } | { requestSignal?: never; deadline: AbortSignal }
)

export async function readWorkspaceEligibility(
  config: WorkspaceConfiguration,
  identity: GoogleIdentity,
  { requestSignal, deadline = AbortSignal.timeout(directoryTimeoutMs), workloadToken }: DirectoryCheck,
): Promise<WorkspaceEvidence | null> {
  const controller = new AbortController()
  const signal = AbortSignal.any([deadline, controller.signal, ...(requestSignal ? [requestSignal] : [])])
  try {
    const token = await directoryCredentials(config, signal, workloadToken)
    const read = reader(token, signal)
    const account = accountStatus(read, identity)
    const lists = Promise.all(
      workspaceRoles.map((role) => directMembership(read, config.groups[role], identity.id)),
    ).catch(() => null)
    const status = await account
    if (!status || signal.aborted) return null
    const groups = await lists
    let roles = null
    if (groups !== null && !groups.includes('inactive')) {
      const omitted = workspaceRoles.filter((_, index) => groups[index] === 'omitted')
      const confirmed = await Promise.all(
        omitted.map((candidate) => confirmAbsence(read, config.groups[candidate], identity.id)),
      ).catch(() => null)
      if (confirmed !== null && confirmed.every(Boolean))
        roles = workspaceRoles.filter((_, index) => groups[index] === 'active')
    }
    if (requestSignal?.aborted) return null
    if (deadline.aborted) return status === 'suspended' ? { status, roles: null } : null
    return { status, roles }
  } catch {
    return null
  } finally {
    controller.abort()
  }
}
