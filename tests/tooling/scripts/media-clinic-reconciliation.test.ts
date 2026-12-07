import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'

import { captureClinicImage } from '../../../scripts/media-clinic-reconciliation'

const original = Buffer.from('synthetic clinic image')
const thumbnail = Buffer.from('synthetic clinic thumbnail')
const originalUrl = '/api/clinicMedia/file/clinic-fixture.png?prefix=gallery-legacy'
const thumbnailUrl = '/api/clinicMedia/file/clinic-fixture-300x169.png?prefix=gallery-legacy'
const image = {
  id: 21,
  clinic: 9,
  status: 'published',
  createdBy: { relationTo: 'clinicStaff', value: 12 },
  filename: 'clinic-fixture.png',
  url: originalUrl,
  prefix: 'gallery-legacy',
  storagePath: 'gallery-legacy/clinic-fixture.png',
  sizes: { thumbnail: { filename: 'clinic-fixture-300x169.png', url: thumbnailUrl } },
} as const
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const reads = {
  origin: 'https://website.example',
  readFile: async (route: string) => {
    if (route === originalUrl) return original
    if (route === thumbnailUrl) return thumbnail
    throw new Error('Unrecognized fixture route')
  },
  readObject: async (key: string) => {
    if (key === 'gallery-legacy/clinic-fixture.png') return original
    if (key === 'gallery-legacy/clinic-fixture-300x169.png') return thumbnail
    throw new Error('Unrecognized fixture key')
  },
}

describe('clinic image reconciliation', () => {
  it('finds both files at the legacy prefix and verifies the unchanged links and bytes', async () => {
    const result = await captureClinicImage('clinicMedia', image, reads)
    expect(result).toMatchObject({
      id: 21,
      clinic: 9,
      createdBy: { relationTo: 'clinicStaff', value: 12 },
      legacyPath: 'matches',
      files: [
        { name: 'original', url: originalUrl, key: 'gallery-legacy/clinic-fixture.png', sha256: digest(original) },
        {
          name: 'thumbnail',
          url: thumbnailUrl,
          key: 'gallery-legacy/clinic-fixture-300x169.png',
          sha256: digest(thumbnail),
        },
      ],
    })
  })

  it('resolves a doctor portrait with a native object key and no stored path', async () => {
    const url = '/api/doctorMedia/file/portrait.png?prefix=doctors'
    const receipt = await captureClinicImage(
      'doctorMedia',
      { id: 22, clinic: 9, doctor: 10, filename: 'portrait.png', url, prefix: 'doctors', _objectKey: '32d9a1' },
      {
        ...reads,
        readFile: async (route) => {
          if (route === url) return original
          throw new Error('Unrecognized fixture route')
        },
        readObject: async (key) => {
          if (key === 'doctors/32d9a1/portrait.png') return original
          throw new Error('Unrecognized fixture key')
        },
      },
    )
    expect(receipt).toMatchObject({ doctor: 10, legacyPath: 'absent', files: [{ key: 'doctors/32d9a1/portrait.png' }] })
  })

  it('rejects a stale published thumbnail', async () => {
    await expect(
      captureClinicImage('clinicMedia', image, {
        ...reads,
        readFile: async (route) => (route === thumbnailUrl ? Buffer.from('stale thumbnail') : original),
      }),
    ).rejects.toThrow('file-and-object-differ')
  })

  it('rejects signed or foreign image links without sending a read', async () => {
    for (const url of [originalUrl + '&X-Amz-Signature=synthetic', 'https://storage.example' + originalUrl]) {
      await expect(captureClinicImage('clinicMedia', { ...image, url, sizes: null }, reads)).rejects.toThrow(
        'unexpected-file-route',
      )
    }
  })
})
