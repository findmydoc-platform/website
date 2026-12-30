import { getPayload, type Payload } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'

describe('localized medical descriptions', () => {
  let payload: Payload
  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
  })

  it.each(['medical-specialties', 'treatments', 'accreditation'] as const)(
    'reads both languages from the same %s record without fallback',
    async (collection) => {
      const read = async (locale: 'de' | 'en') => {
        const { docs } = await payload.find({
          collection,
          depth: 0,
          locale,
          fallbackLocale: false,
          limit: 1,
          sort: 'stableId',
          where: { stableId: { exists: true } },
        })
        const record = docs[0]
        if (!record) throw new Error('Expected a seeded medical description')
        return record
      }
      const english = await read('en')
      const german = await read('de')
      expect(english.localizedDescription).toEqual(english.description)
      expect(german).toMatchObject({ id: english.id, name: english.name, description: english.description })
      expect(german.localizedDescription).toBeTruthy()
      expect(german.localizedDescription).not.toEqual(english.localizedDescription)
    },
  )
})
