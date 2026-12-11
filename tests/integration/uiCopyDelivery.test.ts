import config from '@payload-config'
import { getPayload } from 'payload'
import { expect, it } from 'vitest'

import { mockUsers } from '../unit/helpers/mockUsers'

it('reserves delivery references for the trusted operation even for platform admins', async () => {
  const payload = await getPayload({ config })
  const slug = 'uiCopyDelivery'
  const user = mockUsers.platform()
  const data = { activeCommit: 'a'.repeat(40), rollbackCommits: [] }

  await expect(payload.findGlobal({ slug, user, overrideAccess: false })).rejects.toMatchObject({ status: 403 })
  await expect(payload.updateGlobal({ slug, user, data, overrideAccess: false })).rejects.toMatchObject({ status: 403 })
  await expect(payload.updateGlobal({ slug, data, overrideAccess: true })).rejects.toMatchObject({ status: 403 })
  expect((await payload.findGlobal({ slug, overrideAccess: true })).activeCommit).toBeUndefined()
})
