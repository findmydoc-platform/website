import { randomUUID } from 'node:crypto'
import type { Payload, PayloadRequest } from 'payload'
import { vi } from 'vitest'

import { recordPlatformStaffGrants } from '@/collections/PlatformStaff/hooks/guardRoleChange'

type Stored = { key: string; id: number; data: Record<string, unknown> }

export function workspaceGrantStore(staffId: number) {
  const identity = { email: 'offline@findmydoc.eu', supabaseUserId: randomUUID() }
  const records = new Map<string, Stored>()
  let sequence = 0
  const nextId = () => ++sequence
  const beforeCreate = vi.fn()
  const staffById = vi.fn()
  const staffLookup = vi.fn()
  const patientLookup = vi.fn()
  const payload = {
    secret: randomUUID(),
    logger: { warn: vi.fn() },
    update: vi.fn(async ({ id, data }) => ({ id, role: 'admin', ...data })),
    find: async ({
      collection,
      req,
      where,
      limit,
    }: {
      collection: string
      req?: PayloadRequest
      where: { key: { equals?: string; like?: string; in?: string[] }; id?: { greater_than: number } }
      limit: number
    }) => {
      if (collection !== 'payload-kv') {
        const current =
          collection === 'platformStaff'
            ? await staffLookup(req)
            : collection === 'patients'
              ? await patientLookup(req)
              : null
        return { docs: current ? [current] : [] }
      }
      const filter = where.key
      const docs = Array.from(records.values()).filter(({ key, id }) => {
        if (where.id && id <= where.id.greater_than) return false
        return filter.like ? key.startsWith(filter.like) : filter.in ? filter.in.includes(key) : filter.equals === key
      })
      return { docs: docs.slice(0, limit) }
    },
    findByID: async ({ collection, id, req }: { collection: string; id: number; req: PayloadRequest }) => {
      if (!Number.isInteger(id)) throw new Error('Expected a numeric Payload record ID')
      return collection === 'platformStaff'
        ? staffById(id, req)
        : Array.from(records.values()).find((record) => record.id === id)
    },
    create: async ({ data }: { data: Omit<Stored, 'id'> }) => {
      beforeCreate(data.key)
      if (records.has(data.key)) throw new Error('Duplicate key')
      const saved = { ...data, id: nextId() }
      records.set(data.key, saved)
      return saved
    },
    delete: async ({ id }: { id: number }) => {
      for (const [key, record] of records) if (record.id === id) records.delete(key)
    },
  } as unknown as Payload
  const recordRights = (before: string[], after: string[], operation = 'update') => {
    const originalDoc = { ...identity, id: staffId, role: 'admin', capabilities: before }
    staffById.mockResolvedValue(originalDoc)
    return recordPlatformStaffGrants({
      operation,
      originalDoc,
      data: { capabilities: after },
      req: { payload, transactionID: randomUUID() },
    } as never)
  }
  return { payload, records, identity, beforeCreate, staffById, recordRights, staffLookup, patientLookup, nextId }
}
