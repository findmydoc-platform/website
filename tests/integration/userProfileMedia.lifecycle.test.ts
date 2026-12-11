import { describe, it, expect, beforeAll, afterEach } from 'vitest'
import { getPayload, handleEndpoints } from 'payload'
import type { Payload } from 'payload'
import sharp from 'sharp'
import config from '@payload-config'
import { ensureBaseline } from '../fixtures/ensureBaseline'
import { testSlug } from '../fixtures/testSlug'
import { cleanupTrackedDocs } from '../fixtures/cleanupTrackedDocs'
import { createTinyPngFile } from '../fixtures/mediaFile'
import { buildRichText } from '../fixtures/richText'
import { runBaselineContract } from './contracts/baselineContract'
import type { Patient, PlatformStaff, UserProfileMedia } from '@/payload-types'
import { findPostBySlug } from '@/utilities/content/serverData'

type PayloadUser = NonNullable<Parameters<Payload['create']>[0]['user']>
type PayloadCreateArgs = Parameters<Payload['create']>[0]
type PayloadUpdateArgs = Parameters<Payload['update']>[0]

type UserRelation = UserProfileMedia['user']

describe('UserProfileMedia integration - lifecycle', () => {
  let payload: Payload
  const slugPrefix = testSlug('userProfileMedia.lifecycle.test.ts')

  const createdMediaIds: Array<number> = []
  const createdPatientIds: Array<number> = []
  const createdPlatformStaffIds: Array<number> = []
  const createdPostIds: Array<number> = []

  const asPatientUser = (patient: Patient): PayloadUser => ({ ...patient, collection: 'patients' }) as PayloadUser
  const asPlatformUser = (user: PlatformStaff): PayloadUser => ({ ...user, collection: 'platformStaff' }) as PayloadUser

  const createPatient = async (suffix: string) => {
    const patient = (await payload.create({
      collection: 'patients',
      data: {
        email: `${slugPrefix}-${suffix}@example.com`,
        supabaseUserId: `sb-${slugPrefix}-${suffix}`,
        firstName: 'Patient',
        lastName: suffix,
      },
      overrideAccess: true,
      depth: 0,
    } as PayloadCreateArgs)) as Patient

    createdPatientIds.push(patient.id)
    return patient
  }

  const createPlatformUser = async (suffix: string) => {
    const platformStaff = (await payload.create({
      collection: 'platformStaff',
      data: {
        email: `${slugPrefix}-platform-${suffix}@findmydoc.eu`,
        firstName: 'Platform',
        lastName: `User-${suffix}`,
        role: 'support',
        supabaseUserId: `sb-${slugPrefix}-platform-${suffix}`,
      },
      context: { trustedPlatformStaffOps: true },
      overrideAccess: true,
      depth: 0,
    } as PayloadCreateArgs)) as PlatformStaff

    createdPlatformStaffIds.push(platformStaff.id)
    return platformStaff
  }

  const getRelationValueId = (relation: UserRelation) => {
    if (typeof relation.value === 'number') return relation.value
    return relation.value.id
  }

  beforeAll(async () => {
    payload = await getPayload({ config })
    await ensureBaseline(payload)
  }, 60000)

  afterEach(async () => {
    await cleanupTrackedDocs(payload, [
      { collection: 'posts', ids: createdPostIds },
      { collection: 'userProfileMedia', ids: createdMediaIds },
      { collection: 'patients', ids: createdPatientIds },
      { collection: 'platformStaff', ids: createdPlatformStaffIds },
    ])
  })

  it('creates profile media for the owning patient with createdBy and storage path', async () => {
    const patient = await createPatient('create')
    const otherPatient = await createPatient('create-other')

    const created = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        // Owner is auto-derived from the authenticated requester when omitted.
        createdBy: { relationTo: 'patients', value: otherPatient.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-profile.png`),
      user: asPatientUser(patient),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia

    createdMediaIds.push(created.id)

    expect(created.createdBy).toBeDefined()
    expect(created.createdBy?.relationTo).toBe('patients')
    expect(getRelationValueId(created.createdBy!)).toBe(patient.id)
    expect(created.user.relationTo).toBe('patients')
    expect(getRelationValueId(created.user)).toBe(patient.id)
    expect(created.storagePath).toMatch(new RegExp(`^users/${patient.id}-[a-f0-9]{10}-.+\\.png$`))
  })

  it('prevents changing createdBy on update', async () => {
    const patient = await createPatient('createdby-freeze')
    const otherPatient = await createPatient('createdby-freeze-other')

    const created = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        user: { relationTo: 'patients', value: patient.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-createdby-freeze.png`),
      user: asPatientUser(patient),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia

    createdMediaIds.push(created.id)

    await expect(async () => {
      await payload.update({
        collection: 'userProfileMedia',
        id: created.id,
        data: { createdBy: { relationTo: 'patients', value: otherPatient.id } },
        user: asPatientUser(patient),
        overrideAccess: false,
        depth: 0,
      } as PayloadUpdateArgs)
    }).rejects.toThrow(/createdBy/i)
  })

  it('blocks patients from uploading media for another user', async () => {
    const patient = await createPatient('owner')
    const otherPatient = await createPatient('other')

    await expect(async () => {
      await payload.create({
        collection: 'userProfileMedia',
        data: {
          user: { relationTo: 'patients', value: otherPatient.id },
        } as Partial<UserProfileMedia>,
        file: createTinyPngFile(`${slugPrefix}-blocked.png`),
        user: asPatientUser(patient),
        overrideAccess: false,
        depth: 0,
      } as PayloadCreateArgs)
    }).rejects.toThrow()
  })

  it('prevents changing the owner user on update', async () => {
    const patient = await createPatient('freeze')
    const otherPatient = await createPatient('freeze-other')

    const created = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        user: { relationTo: 'patients', value: patient.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-freeze.png`),
      user: asPatientUser(patient),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia

    createdMediaIds.push(created.id)

    await expect(async () => {
      await payload.update({
        collection: 'userProfileMedia',
        id: created.id,
        data: { user: { relationTo: 'patients', value: otherPatient.id } },
        user: asPatientUser(patient),
        overrideAccess: false,
        depth: 0,
      } as PayloadUpdateArgs)
    }).rejects.toThrow(/user ownership/i)
  })

  it('allows replacing the image file without altering createdBy', async () => {
    const patient = await createPatient('update')

    const created = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        user: { relationTo: 'patients', value: patient.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-update.png`),
      user: asPatientUser(patient),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia

    createdMediaIds.push(created.id)

    const updated = (await payload.update({
      collection: 'userProfileMedia',
      id: created.id,
      data: {},
      file: createTinyPngFile(`${slugPrefix}-update-replace.png`),
      user: asPatientUser(patient),
      overrideAccess: false,
      depth: 0,
    } as PayloadUpdateArgs)) as UserProfileMedia

    expect(updated.createdBy).toBeDefined()
    expect(updated.createdBy?.relationTo).toBe('patients')
    expect(getRelationValueId(updated.createdBy!)).toBe(patient.id)
  })

  it('scopes reads to the owner and allows platform users to read all', async () => {
    const patientA = await createPatient('reader-a')
    const patientB = await createPatient('reader-b')

    const mediaA = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        user: { relationTo: 'patients', value: patientA.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-reader-a.png`),
      user: asPatientUser(patientA),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia
    createdMediaIds.push(mediaA.id)

    const mediaB = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        user: { relationTo: 'patients', value: patientB.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-reader-b.png`),
      user: asPatientUser(patientB),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia
    createdMediaIds.push(mediaB.id)

    const patientRead = await payload.find({
      collection: 'userProfileMedia',
      user: asPatientUser(patientA),
      overrideAccess: false,
      depth: 0,
    })

    expect(patientRead.docs).toHaveLength(1)
    expect(patientRead.docs[0]?.id).toBe(mediaA.id)

    const platformUser = await createPlatformUser('reader')
    const platformRead = await payload.find({
      collection: 'userProfileMedia',
      user: asPlatformUser(platformUser),
      overrideAccess: false,
      depth: 0,
    })

    const platformIds = platformRead.docs.map((doc) => doc.id)
    expect(platformIds).toEqual(expect.arrayContaining([mediaA.id, mediaB.id]))
  })

  it('serves the current avatar and its thumbnail only after the author has a published post', async () => {
    const author = await createPlatformUser('published-avatar')
    const user = asPlatformUser(author)
    const data = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#357da6' } })
      .png()
      .toBuffer()
    const avatar = (await payload.create({
      collection: 'userProfileMedia',
      data: {},
      file: { name: `${slugPrefix}-author.png`, mimetype: 'image/png', data, size: data.length },
      user,
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia
    createdMediaIds.push(avatar.id)
    const unusedImage = (await payload.create({
      collection: 'userProfileMedia',
      data: {},
      file: createTinyPngFile(`${slugPrefix}-unused.png`),
      user,
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia
    createdMediaIds.push(unusedImage.id)
    await payload.update({
      collection: 'platformStaff',
      id: author.id,
      data: { profileImage: avatar.id },
      user,
      overrideAccess: false,
    })

    const slug = `${slugPrefix}-published-avatar`
    const post = await payload.create({
      collection: 'posts',
      data: {
        _status: 'draft',
        authors: [author.id],
        content: buildRichText('Synthetic article with an author avatar.'),
        excerpt: 'Synthetic article summary.',
        slug,
        title: 'Synthetic article',
      },
      context: { disableRevalidate: true },
      draft: true,
    })
    createdPostIds.push(post.id)

    const readFile = (url: string) =>
      handleEndpoints({ config, request: new Request(new URL(url, 'https://payload-proxy.test')) })
    const thumbnailUrl = avatar.sizes?.thumbnail?.url
    if (!avatar.url || !thumbnailUrl || !unusedImage.url) throw new Error('Expected profile image file URLs')
    expect((await readFile(avatar.url)).status).toBe(403)
    expect((await readFile(thumbnailUrl)).status).toBe(403)

    await payload.update({
      collection: 'posts',
      id: post.id,
      data: { _status: 'published' },
      context: { disableRevalidate: true },
      draft: false,
    })

    const published = await findPostBySlug(payload, slug, false)
    const publicAvatarUrl = published?.populatedAuthors?.find(({ id }) => id === String(author.id))?.avatar
    if (!publicAvatarUrl) throw new Error('Expected public post to include its author avatar')

    const original = await readFile(publicAvatarUrl)
    expect(original.status).toBe(200)
    expect(Buffer.from(await original.arrayBuffer())).toEqual(data)

    const thumbnail = await readFile(thumbnailUrl)
    expect(thumbnail.status).toBe(200)
    const thumbnailImage = sharp(Buffer.from(await thumbnail.arrayBuffer()))
    expect((await thumbnailImage.metadata()).width).toBe(300)
    const thumbnailColor = await thumbnailImage.resize(1, 1).removeAlpha().raw().toBuffer()
    expect([...thumbnailColor]).toEqual([53, 125, 166])
    expect((await readFile(unusedImage.url)).status).toBe(403)
  })

  it('allows patients to delete their media', async () => {
    const patient = await createPatient('delete')

    const created = (await payload.create({
      collection: 'userProfileMedia',
      data: {
        user: { relationTo: 'patients', value: patient.id },
      } as Partial<UserProfileMedia>,
      file: createTinyPngFile(`${slugPrefix}-delete.png`),
      user: asPatientUser(patient),
      overrideAccess: false,
      depth: 0,
    } as PayloadCreateArgs)) as UserProfileMedia

    createdMediaIds.push(created.id)

    await payload.delete({
      collection: 'userProfileMedia',
      id: created.id,
      user: asPatientUser(patient),
      overrideAccess: false,
    })

    createdMediaIds.splice(createdMediaIds.indexOf(created.id), 1)

    await expect(
      payload.findByID({
        collection: 'userProfileMedia',
        id: created.id,
        overrideAccess: true,
      }),
    ).rejects.toThrow()
  })

  it('matches the baseline collection contract', async () => {
    const patient = await createPatient('baseline')
    const otherPatient = await createPatient('baseline-other')

    await runBaselineContract<UserProfileMedia>({
      collection: 'userProfileMedia',
      createPrivileged: async () => {
        const created = (await payload.create({
          collection: 'userProfileMedia',
          data: {
            user: { relationTo: 'patients', value: patient.id },
          } as Partial<UserProfileMedia>,
          file: createTinyPngFile(`${slugPrefix}-baseline-create.png`),
          user: asPatientUser(patient),
          overrideAccess: false,
          depth: 0,
        } as PayloadCreateArgs)) as UserProfileMedia

        createdMediaIds.push(created.id)
        return created
      },
      getId: (doc) => doc.id,
      readPrivileged: async (id) =>
        (await payload.findByID({
          collection: 'userProfileMedia',
          id,
          user: asPatientUser(patient),
          overrideAccess: false,
          depth: 0,
        })) as UserProfileMedia,
      updatePrivileged: async (id) =>
        (await payload.update({
          collection: 'userProfileMedia',
          id,
          data: {},
          file: createTinyPngFile(`${slugPrefix}-baseline-update.png`),
          user: asPatientUser(patient),
          overrideAccess: false,
          depth: 0,
        } as PayloadUpdateArgs)) as UserProfileMedia,
      assertUpdated: (doc) => {
        expect(doc.user.relationTo).toBe('patients')
        expect(getRelationValueId(doc.user)).toBe(patient.id)
      },
      assertDeniedWrite: async (id) => {
        await expect(
          payload.update({
            collection: 'userProfileMedia',
            id,
            data: {},
            user: asPatientUser(otherPatient),
            overrideAccess: false,
            depth: 0,
          } as PayloadUpdateArgs),
        ).rejects.toThrow()
      },
      deletePrivileged: async (id) => {
        const deleted = await payload.delete({
          collection: 'userProfileMedia',
          id,
          user: asPatientUser(patient),
          overrideAccess: false,
          depth: 0,
        })

        const index = createdMediaIds.indexOf(Number(id))
        if (index >= 0) createdMediaIds.splice(index, 1)
        return deleted
      },
    })
  })
})
