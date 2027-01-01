import { createHash } from 'node:crypto'
import {
  APIError,
  commitTransaction,
  createLocalReq,
  initTransaction,
  killTransaction,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { z } from 'zod'
import { workspaceStorageScope } from '@/auth/workspace/storageScope'

type Write = BindingLocks | { kind: 'append'; key: string; data: unknown } | { kind: 'delete'; id: number }
const brokerKey = Symbol.for('findmydoc.auth-action-protocol.kv-writes.v1')
const existing: unknown = Reflect.get(globalThis, brokerKey)
const writes = (existing ?? new WeakMap<object, Write>()) as WeakMap<object, Write>
if (!existing) Object.defineProperty(globalThis, brokerKey, { value: writes, writable: false, configurable: false })
function protectedKey(key: unknown) {
  return (
    typeof key === 'string' &&
    ['auth-action-protocol:', 'auth-action-password:', 'auth-workspace:'].some((prefix) => key.startsWith(prefix))
  )
}
function permission(req: PayloadRequest) {
  const identity: unknown = req.context?.authActionProtocolKV
  return identity && typeof identity === 'object' ? writes.get(identity) : undefined
}
const guardChange: CollectionBeforeChangeHook = ({ data, originalDoc, operation, req }) => {
  if (!protectedKey(data.key) && !protectedKey(originalDoc?.key)) return data
  const grant = permission(req)
  if (
    operation !== 'create' ||
    grant?.kind !== 'append' ||
    data.key !== grant.key ||
    JSON.stringify(data.data) !== JSON.stringify(grant.data)
  )
    throw new APIError('Protocol storage is private.', 403)
  return data
}
const guardDelete: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const doc = await req.payload.findByID({
    collection: 'payload-kv',
    id,
    overrideAccess: true,
    req,
    depth: 0,
    disableErrors: true,
  })
  if (!protectedKey(doc?.key)) return
  const grant = permission(req)
  if (grant?.kind !== 'delete' || grant.id !== id) throw new APIError('Protocol storage is private.', 403)
}

export function protectAuthActionProtocolStorage(payload: Payload) {
  const config = payload.collections['payload-kv']?.config
  if (!config) throw new Error('Auth-action protocol storage unavailable.')
  config.hooks.beforeChange = [...(config.hooks.beforeChange ?? []), guardChange]
  config.hooks.beforeDelete = [...(config.hooks.beforeDelete ?? []), guardDelete]
}

export function bindProtocolStorage(req: PayloadRequest, namespace: string) {
  return protocolStorage(req, namespace)
}

function protocolStorage(req: PayloadRequest, namespace: string, owned?: number | string) {
  if (!protectedKey(namespace) || !namespace.endsWith(':')) throw new Error('Auth-action protocol storage unavailable.')
  function scoped() {
    if (req.transactionID !== owned) throw new Error('Auth-action protocol storage unavailable.')
    return createLocalReq(owned === undefined ? {} : { req: { transactionID: Promise.resolve(owned) } }, req.payload)
  }
  async function write<Result>(grant: Write, work: (internalReq: PayloadRequest) => Promise<Result>) {
    const internalReq = await scoped()
    const identity = Object.freeze({})
    writes.set(identity, grant)
    internalReq.context = { ...internalReq.context, authActionProtocolKV: identity }
    try {
      return await work(internalReq)
    } finally {
      writes.delete(identity)
    }
  }
  function keyInScope(key: string) {
    if (!key.startsWith(namespace)) throw new Error('Auth-action protocol storage unavailable.')
  }
  async function readKeys(keys: [string, ...string[]]) {
    keys.forEach(keyInScope)
    const result = await req.payload.find({
      collection: 'payload-kv',
      req: await scoped(),
      overrideAccess: true,
      depth: 0,
      pagination: false,
      limit: keys.length,
      where: { key: keys.length === 1 ? { equals: keys[0] } : { in: keys } },
    })
    return result.docs
  }
  return {
    readKeys,
    async read(key: string) {
      return (await readKeys([key]))[0] ?? null
    },
    async append(key: string, data: Record<string, unknown>) {
      keyInScope(key)
      return write({ kind: 'append', key, data }, (internalReq) =>
        req.payload.create({
          collection: 'payload-kv',
          req: internalReq,
          overrideAccess: true,
          depth: 0,
          data: { key, data },
        }),
      )
    },
    async remove(id: number) {
      const internalReq = await scoped()
      const record = await req.payload.findByID({
        collection: 'payload-kv',
        id,
        req: internalReq,
        overrideAccess: true,
        depth: 0,
        disableErrors: true,
      })
      if (!record) return
      keyInScope(record.key)
      await write({ kind: 'delete', id }, (internalReq) =>
        req.payload.delete({ collection: 'payload-kv', req: internalReq, overrideAccess: true, id }),
      )
    },
    async oldest(limit: number, afterId?: number) {
      const internalReq = await scoped()
      const result = await req.payload.find({
        collection: 'payload-kv',
        req: internalReq,
        overrideAccess: true,
        depth: 0,
        pagination: false,
        limit,
        sort: 'id',
        where: { key: { like: namespace }, ...(afterId !== undefined && { id: { greater_than: afterId } }) },
      })
      return result.docs.filter((record) => record.key.startsWith(namespace))
    },
  }
}

type BindingLocks = {
  kind: 'binding'
  digests: Readonly<{ subject: string | null; email: string | null }>
  check: (req: PayloadRequest) => Promise<void>
}

export function currentBindingLocks(req: PayloadRequest) {
  const grant = permission(req)
  return grant?.kind === 'binding' ? { digests: grant.digests, check: grant.check } : undefined
}

export async function withBindingLocks<T>(
  req: PayloadRequest,
  requested: BindingLocks['digests'],
  work?: (check: () => Promise<void>) => Promise<T>,
) {
  const transactionID = await req.transactionID
  if (!transactionID || !req.payload.secret) throw new Error('Missing principal transaction.')
  const digests = Object.freeze({ subject: requested.subject, email: requested.email })
  if (currentBindingLocks(req) || (!digests.subject && !digests.email)) throw new Error('Invalid binding locks.')
  const identity = Object.freeze({})
  const internal = await createLocalReq(
    { context: { authActionProtocolKV: identity }, req: { transactionID: Promise.resolve(transactionID) } },
    req.payload,
  )
  const options = { collection: 'payload-kv', req: internal, overrideAccess: true, depth: 0 } as const
  const locks: number[] = []
  const check = async (target: PayloadRequest) => {
    if ((await target.transactionID) !== transactionID) throw new Error('Principal transaction changed.')
    const { docs } = await req.payload.find({
      ...options,
      where: { id: { in: locks } },
      pagination: false,
      limit: locks.length,
    })
    if (!locks.length || docs.length !== locks.length) throw new Error('Principal transaction ended.')
  }
  const context = req.context
  try {
    for (const kind of ['subject', 'email'] as const) {
      const digest = digests[kind]
      if (digest === null) continue
      if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid binding digest.')
      const key = 'auth-workspace:v1:binding:' + kind + ':' + digest
      writes.set(identity, { kind: 'append', key, data: {} })
      const lock = await req.payload.create({ ...options, data: { key, data: {} } })
      locks.push(lock.id)
    }
    let result: T | undefined
    if (work) {
      req.context = { ...context, authActionProtocolKV: identity }
      writes.set(identity, { kind: 'binding', digests, check })
      result = await work(() => check(req))
      await check(req)
    }
    for (const id of locks) {
      writes.set(identity, { kind: 'delete', id })
      await req.payload.delete({ ...options, id })
    }
    return result
  } finally {
    if (work) req.context = context
    writes.delete(identity)
  }
}

export async function changeWorkspaceSession<Result>(
  payload: Payload,
  subjectDigest: string,
  work: (store: ReturnType<typeof bindProtocolStorage>, req: PayloadRequest) => Promise<Result>,
) {
  if (!/^[a-f0-9]{64}$/.test(subjectDigest)) throw new Error('Invalid Workspace storage scope.')
  const scope = workspaceStorageScope()
  const req = await createLocalReq({}, payload)
  if (!(await initTransaction(req))) throw new Error('Workspace transaction unavailable.')
  try {
    const owner = await req.transactionID
    if (owner == null) throw new Error('Workspace transaction unavailable.')
    const locks = protocolStorage(req, scope.writer, owner)
    const lockKey = scope.writer + subjectDigest
    const lock = await locks.append(lockKey, {})
    const result = await work(protocolStorage(req, scope.session, owner), req)
    if ((await locks.read(lockKey))?.id !== lock.id) throw new Error('Lost Workspace transaction.')
    await locks.remove(lock.id)
    await commitTransaction(req)
    return result
  } catch (error) {
    await killTransaction(req)
    throw error
  }
}

const grantScope = 'auth-workspace:v1:capabilities:'
export const grantVersions = z.record(z.string(), z.number().int().positive())

function grantKey(staffId: number) {
  return (
    grantScope +
    createHash('sha256')
      .update('platformStaff:' + staffId)
      .digest('hex')
  )
}

export async function readGrantVersions(payload: Payload, staffId: number) {
  const store = bindProtocolStorage(await createLocalReq({}, payload), grantScope)
  const entry = await store.read(grantKey(staffId))
  return grantVersions.parse(entry?.data ?? {})
}

export async function lockStaffGrants(req: PayloadRequest, staffId: number, readAdditions?: () => Promise<string[]>) {
  const owner = await req.transactionID
  if (!owner) throw new Error('Missing staff grant transaction.')
  const internal = await createLocalReq({ req: { transactionID: owner } }, req.payload)
  const store = protocolStorage(internal, grantScope, owner)
  const key = grantKey(staffId)
  const lockKey = key + ':lock'
  const lock = await store.append(lockKey, {})
  const entry = await store.read(key)
  const versions = grantVersions.parse(entry?.data ?? {})
  const added = readAdditions ? await readAdditions() : []
  if ((await req.transactionID) !== owner || (await store.read(lockKey))?.id !== lock.id)
    throw new Error('Staff grant transaction changed.')
  if (added.length) {
    for (const capability of added) versions[capability] = lock.id
    if (entry) await store.remove(entry.id)
    await store.append(key, versions)
  }
  await store.remove(lock.id)
  return versions
}
