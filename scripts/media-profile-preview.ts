// Use the browser sessions of dedicated synthetic Preview users. The capture input
// contains privateProfile and authorAvatar (imageId, owner { relationTo, value },
// marker from the uploaded PNG filename, originalSha256) and the published postSlug.
// Use the avatar owner as the first author of the synthetic post.
// Run with tsx: capture <fixture-manifest> <baseline-file>, then verify <baseline-file>.
import { readFile, writeFile } from 'node:fs/promises'

import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { request, type APIRequestContext, type APIResponse } from '@playwright/test'
import { JSDOM } from 'jsdom'
import { z } from 'zod'

import { resolveS3StorageConfig } from '../src/plugins/storageConfig'
import {
  observeProfileImage,
  ProfileProofFailure,
  profilePreviewOrigin,
  reconcileProfileImage,
  type ProfileImageBaseline,
  type ProfileImageReference,
} from './media-profile-reconciliation'

const collection = '/api/userProfileMedia'
const positiveId = z.number().int().positive()
const fixtureMarker = z.string().regex(/^profile-media-migration-[a-f0-9]{8,36}$/u)
const relationTo = z.enum(['patients', 'clinicStaff', 'platformStaff'])
const referenceSchema = z.object({
  imageId: positiveId,
  marker: fixtureMarker,
  originalSha256: z.hash('sha256'),
})
const fixturesSchema = z.object({
  privateProfile: referenceSchema.extend({
    owner: z.object({ relationTo: z.literal('patients'), value: positiveId }),
  }),
  authorAvatar: referenceSchema.extend({
    owner: z.object({ relationTo: z.literal('platformStaff'), value: positiveId }),
  }),
  postSlug: fixtureMarker,
})
const filesSchema = z
  .array(z.object({ name: z.string(), route: z.string(), key: z.string(), sha256: z.hash('sha256') }))
  .min(2)
const snapshotSchema = z.object({
  fixtures: fixturesSchema,
  profile: filesSchema,
  avatar: filesSchema,
})
const fileSchema = z.object({ filename: z.string().nullish(), url: z.string().nullish() })
const mediaSchema = fileSchema.extend({
  id: positiveId,
  user: z.object({ relationTo, value: positiveId }),
  prefix: z.string().nullish(),
  _objectKey: z.string().nullish(),
  storagePath: z.string().nullish(),
  sizes: z.record(z.string(), fileSchema.nullable()).nullish(),
})
const principalSchema = z.object({
  user: z.object({
    id: positiveId,
    profileImage: z.union([positiveId, z.object({ id: positiveId })]).nullish(),
  }),
})
const postsSchema = z.object({
  docs: z
    .array(
      z.object({
        slug: z.string(),
        _status: z.literal('published'),
        populatedAuthors: z.array(z.object({ id: z.coerce.string(), avatar: z.string().nullish() })),
      }),
    )
    .length(1),
})

function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new ProfileProofFailure(reason)
}

function required(name: string) {
  const value = process.env[name]?.trim()
  check(value, `missing-environment-${name}`)
  return value
}

async function readJson(client: APIRequestContext, route: string) {
  const response = await client.get(route)
  check(response.status() === 200, `payload-read-http-${response.status()}`)
  return response.json()
}

async function readPrincipal(client: APIRequestContext, owner: ProfileImageReference['owner']) {
  const { user } = principalSchema.parse(await readJson(client, `/api/${owner.relationTo}/me?depth=0`))
  return {
    id: user.id,
    profileImage: typeof user.profileImage === 'object' ? user.profileImage?.id : user.profileImage,
  }
}

async function readFileFromApplication(client: APIRequestContext, route: string) {
  const response = await client.get(route)
  check(response.status() === 200, `profile-file-http-${response.status()}`)
  check(response.headers()['content-type']?.startsWith('image/png'), 'profile-file-mime-type-changed')
  return response.body()
}

function expectDenied(response: APIResponse) {
  check([401, 403, 404].includes(response.status()), `private-profile-denial-http-${response.status()}`)
}

async function verifyPrivateReads(client: APIRequestContext, id: number, files: ProfileImageBaseline) {
  const routes = [`${collection}/${id}?depth=0`, ...files.map(({ route }) => route)]
  await Promise.all(routes.map(async (route) => expectDenied(await client.get(route))))
}

async function verifyPublishedAvatar(
  anonymous: APIRequestContext,
  postSlug: string,
  authorId: number,
  files: ProfileImageBaseline,
) {
  const limits = new URLSearchParams({ locale: 'de', depth: '0', limit: '1', 'where[slug][equals]': postSlug })
  const { docs } = postsSchema.parse(await readJson(anonymous, `/api/posts?${limits}`))
  const post = docs[0]
  const author = post?.populatedAuthors.find(({ id }) => id === String(authorId))
  const sourceRoutes = new Set(files.map(({ route }) => route))
  check(post?.slug === postSlug && author?.avatar, 'missing-published-profile-avatar')
  const avatar = new URL(author.avatar, profilePreviewOrigin)
  check(
    avatar.origin === profilePreviewOrigin && sourceRoutes.has(`${avatar.pathname}${avatar.search}`),
    'changed-published-profile-avatar-reference',
  )

  const page = await anonymous.get(`/posts/${postSlug}`)
  check(page.status() === 200, `published-post-http-${page.status()}`)
  const { window } = new JSDOM(await page.text())
  try {
    const displayedAvatar = Array.from(window.document.querySelectorAll('img')).find((image) => {
      const source = image.getAttribute('src')
      if (!source) return false
      const displayed = new URL(source, profilePreviewOrigin)
      const input = displayed.pathname === '/_next/image' ? displayed.searchParams.get('url') : displayed.href
      return (
        displayed.origin === profilePreviewOrigin && input && new URL(input, profilePreviewOrigin).href === avatar.href
      )
    })
    const source = displayedAvatar?.getAttribute('src')
    check(source, 'published-profile-avatar-not-rendered')
    const response = await anonymous.get(new URL(source, profilePreviewOrigin).href)
    check(
      response.status() === 200 && response.headers()['content-type']?.startsWith('image/'),
      'rendered-profile-avatar-unavailable',
    )
  } finally {
    window.close()
  }
}

async function readInput(path: string) {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch {
    throw new ProfileProofFailure('unreadable-profile-proof-input')
  }
}

async function run(command: 'capture' | 'verify', input: string, output?: string) {
  const snapshot = command === 'verify' ? snapshotSchema.parse(await readInput(input)) : undefined
  const fixtures = snapshot?.fixtures ?? fixturesSchema.parse(await readInput(input))
  check(fixtures.privateProfile.imageId !== fixtures.authorAvatar.imageId, 'duplicate-profile-fixture')
  check(fixtures.privateProfile.marker !== fixtures.authorAvatar.marker, 'duplicate-profile-fixture-marker')

  const storage = resolveS3StorageConfig({ ...process.env, VERCEL_ENV: 'preview' })
  const endpoint = new URL(storage.clientConfig.endpoint)
  check(
    endpoint.protocol === 'https:' &&
      endpoint.hostname.endsWith('.supabase.co') &&
      endpoint.pathname.replace(/\/$/u, '') === '/storage/v1/s3' &&
      !endpoint.search &&
      !endpoint.hash &&
      !endpoint.username &&
      !endpoint.password,
    'expected-preview-supabase-s3-endpoint',
  )

  const ownerState = required('MEDIA_PROFILE_OWNER_STATE')
  const unrelatedState = required('MEDIA_PROFILE_UNRELATED_STATE')
  const authorState = required('MEDIA_PROFILE_AUTHOR_STATE')
  const bypass = process.env.MEDIA_PROFILE_VERCEL_BYPASS
  const contexts: APIRequestContext[] = []
  async function createContext(storageState?: string) {
    const context = await request.newContext({
      baseURL: profilePreviewOrigin,
      extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass } : undefined,
      maxRedirects: 0,
      storageState,
      timeout: 15_000,
    })
    contexts.push(context)
    return context
  }
  const client = new S3Client(storage.clientConfig)
  try {
    const owner = await createContext(ownerState)
    const unrelated = await createContext(unrelatedState)
    const author = await createContext(authorState)
    const anonymous = await createContext()
    const otherPrincipal = await readPrincipal(unrelated, fixtures.privateProfile.owner)
    check(otherPrincipal.id !== fixtures.privateProfile.owner.value, 'profile-owner-and-unrelated-identities-match')

    const verify = async (
      reference: ProfileImageReference,
      subject: APIRequestContext,
      audience: APIRequestContext,
      baseline?: ProfileImageBaseline,
    ) => {
      const reads = {
        readPrincipal: () => readPrincipal(subject, reference.owner),
        readMedia: async (id: number) => mediaSchema.parse(await readJson(subject, `${collection}/${id}?depth=0`)),
        readFile: (route: string) => readFileFromApplication(audience, route),
        readObject: async (key: string) => {
          const response = await client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: key }))
          check(response.Body, 'missing-profile-storage-object-body')
          return response.Body.transformToByteArray()
        },
      }
      return baseline ? reconcileProfileImage(reference, baseline, reads) : observeProfileImage(reference, reads)
    }

    const suite = async (before?: z.infer<typeof snapshotSchema>) => {
      const [profile, avatar] = await Promise.all([
        verify(fixtures.privateProfile, owner, owner, before?.profile),
        verify(fixtures.authorAvatar, author, anonymous, before?.avatar),
      ])
      await Promise.all([
        verifyPrivateReads(unrelated, fixtures.privateProfile.imageId, profile.files),
        verifyPrivateReads(anonymous, fixtures.privateProfile.imageId, profile.files),
        verifyPublishedAvatar(anonymous, fixtures.postSlug, fixtures.authorAvatar.owner.value, avatar.files),
      ])
      return {
        fixtures,
        profile: profile.files,
        avatar: avatar.files,
        legacyPaths: { privateProfile: profile.legacyPath, authorAvatar: avatar.legacyPath },
      }
    }

    const result = await suite(snapshot)
    if (output) {
      await writeFile(output, JSON.stringify(result), { flag: 'wx', mode: 0o600 })
    } else {
      const repeated = await suite(result)
      check(
        repeated.legacyPaths.privateProfile === result.legacyPaths.privateProfile &&
          repeated.legacyPaths.authorAvatar === result.legacyPaths.authorAvatar,
        'profile-legacy-path-status-changed-on-repeat',
      )
    }
    return {
      result: command === 'capture' ? 'profile-baseline-captured' : 'profile-media-verified',
      originals: 2,
      variants: result.profile.length + result.avatar.length - 2,
      profileReferences: 2,
      publishedAvatar: true,
      privateDenial: true,
      legacyPaths: result.legacyPaths,
      checks: command === 'capture' ? 1 : 2,
    }
  } finally {
    await Promise.allSettled(contexts.map((context) => context.dispose()))
    client.destroy()
  }
}

const [command, input, output] = process.argv.slice(2)
try {
  check(
    input && ((command === 'capture' && output) || (command === 'verify' && !output)),
    'usage-capture-fixture-baseline-or-verify-baseline',
  )
  process.stdout.write(`${JSON.stringify(await run(command, input, output))}\n`)
} catch (error) {
  const reason = error instanceof ProfileProofFailure ? error.message : 'profile-reconciliation-failed'
  process.stderr.write(`${JSON.stringify({ result: 'profile-media-proof-incomplete', reason })}\n`)
  process.exitCode = 1
}
