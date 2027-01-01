import type { Payload, PayloadRequest } from 'payload'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { readGrantVersions } from '@/auth/actions/protocol/storage'
import { workspaceGrantStore } from '../helpers/workspaceGrantStore'

vi.mock('payload', async (importOriginal) => ({
  APIError: (await importOriginal<typeof import('payload')>()).APIError,
  createLocalReq: async ({ req }: { req?: PayloadRequest }, payload: Payload) => ({ ...req, payload }),
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('Platform staff capability grants', () => {
  const moderation = 'conversation-moderation'
  const retention = 'inquiry-retention'

  it.each([
    { change: 'additional grant', before: [retention], after: [retention, moderation], held: [], role: 'admin' },
    { change: 'partial removal', before: [retention, moderation], after: [retention], held: [], role: 'admin' },
    { change: 'profile update', before: [retention], after: [retention], held: [], role: 'admin' },
    { change: 'role change', before: [retention], after: [retention], held: [retention], role: 'support' },
  ])('rejects a stale $change before recording any new grants', async ({ before, after, held, role }) => {
    const { staffById, recordRights, payload } = workspaceGrantStore(12)
    staffById.mockResolvedValueOnce({ id: 12, role, capabilities: held })
    await expect(recordRights(before, after)).rejects.toMatchObject({
      isPublic: true,
      status: 409,
      message: expect.stringMatching(/\S/),
    })
    expect(await readGrantVersions(payload, 12)).toEqual({})
  })

  it('limits the privileged read for a removal without a signed-in actor to the current access fields', async () => {
    const { recordRights, payload } = workspaceGrantStore(12)
    const reads = vi.spyOn(payload, 'findByID')
    await recordRights([retention], [])
    expect(reads).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'platformStaff',
        id: 12,
        overrideAccess: true,
        select: { role: true, capabilities: true },
      }),
    )
  })

  it.each(['lock', 'transaction'])('rejects a grant if the %s is lost while reading current access', async (lost) => {
    const { staffById, recordRights, payload, records } = workspaceGrantStore(12)
    staffById.mockImplementationOnce((id: number, req: PayloadRequest) => {
      if (lost === 'lock') records.clear()
      else delete req.transactionID
      return { id, role: 'admin', capabilities: [retention] }
    })
    await expect(recordRights([retention], [retention, moderation])).rejects.toThrow('Staff grant transaction changed.')
    expect(await readGrantVersions(payload, 12)).toEqual({})
  })

  it('only versions new rights on updates and keeps one private entry per staff record without Google enabled', async () => {
    vi.stubEnv('VERCEL_ENV', undefined)
    const { recordRights, payload, records, identity } = workspaceGrantStore(12)
    const writes = vi.spyOn(payload, 'create')
    await recordRights([], [retention], 'create')
    expect(writes).not.toHaveBeenCalled()
    await recordRights([retention], [])
    await recordRights([moderation, retention], [retention, moderation])
    expect(await readGrantVersions(payload, 12)).toEqual({})
    expect(records.size).toBe(0)
    await recordRights([], [moderation, retention])
    const first = await readGrantVersions(payload, 12)
    expect(first).toEqual({ [moderation]: expect.any(Number), [retention]: expect.any(Number) })
    expect(await readGrantVersions(payload, 13)).toEqual({})
    await recordRights([moderation, retention], [retention, moderation])
    expect(await readGrantVersions(payload, 12)).toEqual(first)
    await recordRights([moderation], [moderation, retention])
    const next = await readGrantVersions(payload, 12)
    expect(next[retention]).not.toBe(first[retention])
    expect(next[moderation]).toBe(first[moderation])
    expect(records.size).toBe(1)
    const serialized = JSON.stringify([...records.values()])
    for (const value of [...Object.values(identity), payload.secret]) expect(serialized).not.toContain(value)
  })
})
