import { flattenTopLevelFields, type Config, type Field } from 'payload'
import { describe, expect, it } from 'vitest'
import { createMcpPlugin, isPlatformStaffMcpUser } from '@/plugins/mcp'
import { createMockPayload, createMockReq } from '../helpers/testHelpers'

const namedFields = (fields: Field[]): Field[] =>
  fields.flatMap((field) => (field.type === 'collapsible' ? namedFields(field.fields) : [field]))

describe('MCP principal authorization', () => {
  it.each([
    ['admin', true],
    ['support', false],
    ['content-manager', false],
  ] as const)('limits Admin visibility and access to administrators: %s', async (role, expected) => {
    const config = await createMcpPlugin()({ collections: [] } as unknown as Config)
    const collection = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')
    const payload = createMockPayload()
    payload.findByID.mockResolvedValue({ id: 7, role })
    const req = createMockReq({ id: 7, collection: 'platformStaff', role }, payload)

    expect(await collection?.access?.admin?.({ req })).toBe(expected)
    const hidden = collection?.admin?.hidden
    expect(typeof hidden).toBe('function')
    if (typeof hidden === 'function')
      expect(hidden({ user: { id: 7, collection: 'platformStaff', role } })).toBe(!expected)
  })

  it.each(['missing', 'unavailable'])('denies management when the current staff record is %s', async (state) => {
    const config = await createMcpPlugin()({ collections: [] } as unknown as Config)
    const collection = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')
    const payload = createMockPayload()
    if (state === 'missing') payload.findByID.mockResolvedValue(null)
    else payload.findByID.mockRejectedValue(new Error('Synthetic lookup failure'))
    const req = createMockReq({ id: 7, collection: 'platformStaff', role: 'admin' }, payload)
    expect(await collection?.access?.read?.({ req })).toBe(false)
  })

  it.each(['clinicStaff', 'patients', 'payload-mcp-api-keys', undefined])(
    'rejects key reads for principal %s even with a claimed admin role',
    async (principal) => {
      const config = await createMcpPlugin()({ collections: [] } as unknown as Config)
      const collection = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')
      const payload = createMockPayload()
      const req = createMockReq(principal ? { id: 7, collection: principal, role: 'admin' } : null, payload)
      expect(await collection?.access?.read?.({ req })).toBe(false)
    },
  )

  it('denies support access to key management even when the request claims an admin role', async () => {
    const config = await createMcpPlugin()({ collections: [] } as unknown as Config)
    const collection = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')
    const payload = createMockPayload()
    payload.findByID.mockResolvedValue({ id: 7, role: 'support' })
    const req = createMockReq({ id: 7, collection: 'platformStaff', role: 'admin' }, payload)

    expect(await collection?.access?.read?.({ req })).toBe(false)
  })

  it('accepts direct platform staff without the removed legacy userType field', () => {
    expect(isPlatformStaffMcpUser({ id: 7, collection: 'platformStaff' })).toBe(true)
  })

  it('rejects every other principal collection', () => {
    expect(isPlatformStaffMcpUser({ id: 7, collection: 'clinicStaff' })).toBe(false)
    expect(isPlatformStaffMcpUser({ id: 7, collection: 'patients' })).toBe(false)
    expect(isPlatformStaffMcpUser({ id: 7, collection: 'unknown' })).toBe(false)
    expect(isPlatformStaffMcpUser(null)).toBe(false)
  })

  it('persists one editorial image upload grant, disabled by default', async () => {
    const config = await createMcpPlugin()({ collections: [] } as unknown as Config)
    const collection = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')
    const fields = flattenTopLevelFields(collection?.fields, { moveSubFieldsToTop: true })
    expect(fields.filter(({ accessor }) => accessor === 'postEditorial.uploadImage')).toEqual([
      expect.objectContaining({ type: 'checkbox', defaultValue: false }),
    ])
    expect(fields.some(({ accessor }) => accessor === 'payload-mcp-tool.uploadEditorialImage')).toBe(false)
  })

  it('hides stored legacy grants and offers task grants disabled by default', async () => {
    const config = await createMcpPlugin()({ collections: [] } as unknown as Config)
    const collection = config.collections?.find(({ slug }) => slug === 'payload-mcp-api-keys')
    const fields = namedFields(collection?.fields ?? [])

    for (const name of ['clinics', 'blogMedia', 'clinicOnboarding', 'payload-mcp-tool']) {
      expect(fields.find((field) => 'name' in field && field.name === name)).toMatchObject({
        type: 'group',
        admin: { hidden: true },
      })
    }
    expect(fields.find((field) => 'name' in field && field.name === 'clinicTreatmentOfferings')).toMatchObject({
      type: 'group',
      fields: expect.arrayContaining([
        expect.objectContaining({ name: 'updatePrice', type: 'checkbox', defaultValue: false }),
        expect.objectContaining({ name: 'activate', type: 'checkbox', defaultValue: false }),
      ]),
    })
  })
})
