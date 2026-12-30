import { randomUUID } from 'crypto'
import type { Payload } from 'payload'

import {
  CACHE_POLICY_CATALOG,
  CACHE_TAGGABLE_COLLECTIONS,
  CACHE_TAGGABLE_SURFACE_IDS,
  type CachePolicyCatalogEntry,
  type CachePolicyGlobal,
  type CacheSitemapId,
  type CacheTaggableCollection,
  type CacheTaggableSurfaceId,
} from '@/utilities/cachePolicy'
import { executeRevalidationPlan, planRevalidation } from '@/utilities/cacheRevalidation'
import { getCurrentIsoTimestampString } from '@/utilities/timestamps'
import { baselinePlan, demoPlan } from './plan'
import type { SeedType } from './runtime'
import {
  appendSeedRunLog,
  loadSeedRunRecord,
  markSeedRunFinalFlush,
  type SeedLogEntry,
  type SeedRunFinalFlushRecord,
  type SeedRunJobRecord,
  type SeedRunRecord,
  type SeedRunSnapshot,
} from './state'

type FlushableSeedRunStatus = Extract<SeedRunSnapshot['status'], 'completed' | 'partial' | 'failed' | 'cancelled'>

type SeedFinalFlushScope = {
  collections: Set<CacheTaggableCollection>
  globals: Set<CachePolicyGlobal>
  surfaces: Set<CacheTaggableSurfaceId>
  sitemaps: Set<CacheSitemapId>
}

type ScopeEntry = {
  readonly collections?: readonly CacheTaggableCollection[]
  readonly globals?: readonly SeedGlobal[]
  readonly surfaces?: readonly CacheTaggableSurfaceId[]
  readonly sitemaps?: readonly CacheSitemapId[]
}

type FinalFlushClaim = {
  release: () => Promise<void>
}

const PUBLIC_GLOBALS = [
  'header',
  'footer',
  'landingPages',
  'aboutLanding',
  'partnerLanding',
  'cookieConsent',
] as const satisfies readonly CachePolicyGlobal[]

const activeFinalFlushRunIds = new Set<string>()

const isFinalFlushComplete = (finalFlush: SeedRunFinalFlushRecord | undefined): boolean => {
  return Boolean(finalFlush && finalFlush.status !== 'failed')
}

type SeedGlobal = (typeof PUBLIC_GLOBALS)[number]

const GLOBAL_FLUSH_SCOPE: Record<SeedGlobal, ScopeEntry> = {
  header: { surfaces: ['public-chrome'] },
  footer: { surfaces: ['public-chrome'] },
  landingPages: { collections: ['pages'], surfaces: ['home'], sitemaps: ['pages'] },
  aboutLanding: { surfaces: ['about', 'partners-clinics'], sitemaps: ['pages'] },
  partnerLanding: { surfaces: ['about', 'partners-clinics'], sitemaps: ['pages'] },
  cookieConsent: { collections: ['pages'], surfaces: ['public-chrome'], sitemaps: ['pages'] },
}

const COLLECTION_FLUSH_SCOPE: Partial<Record<CacheTaggableCollection, ScopeEntry>> = {
  pages: { sitemaps: ['pages'] },
  posts: { surfaces: ['posts-list', 'home', 'partners-clinics'], sitemaps: ['posts'] },
  redirects: { surfaces: ['redirects'] },
  clinics: { surfaces: ['clinic-detail', 'listing-comparison'], sitemaps: ['pages'] },
  clinictreatments: { surfaces: ['clinic-detail', 'listing-comparison'], sitemaps: ['pages'] },
  doctors: { surfaces: ['clinic-detail', 'listing-comparison'], sitemaps: ['pages'] },
  doctorspecialties: { surfaces: ['clinic-detail'] },
  doctortreatments: { surfaces: ['clinic-detail', 'listing-comparison'], sitemaps: ['pages'] },
  reviews: { surfaces: ['clinic-detail', 'listing-comparison'], sitemaps: ['pages'] },
  reviewResponses: { surfaces: ['clinic-detail'] },
  accreditation: { surfaces: ['clinic-detail'] },
  treatments: { surfaces: ['listing-comparison', 'partners-clinics'], sitemaps: ['pages'] },
  'medical-specialties': { surfaces: ['listing-comparison', 'home', 'partners-clinics'], sitemaps: ['pages'] },
  cities: { surfaces: ['listing-comparison', 'home'], sitemaps: ['pages'] },
  countries: { surfaces: ['listing-comparison'] },
  categories: {},
  tags: { surfaces: ['listing-comparison'] },
  clinicMedia: { surfaces: ['clinic-detail', 'listing-comparison'] },
  doctorMedia: { surfaces: ['clinic-detail'] },
  platformContentMedia: {
    collections: ['pages', 'posts'],
    globals: ['landingPages', 'aboutLanding', 'partnerLanding'],
  },
}

const isTaggableCollection = (collection: string | undefined): collection is CacheTaggableCollection => {
  return CACHE_TAGGABLE_COLLECTIONS.includes(collection as CacheTaggableCollection)
}

const isTaggableSurface = (surface: string): surface is CacheTaggableSurfaceId => {
  return CACHE_TAGGABLE_SURFACE_IDS.includes(surface as CacheTaggableSurfaceId)
}

const createScope = (): SeedFinalFlushScope => ({
  collections: new Set(),
  globals: new Set(),
  surfaces: new Set(),
  sitemaps: new Set(),
})

const addGlobalScope = (scope: SeedFinalFlushScope, global: SeedGlobal): void => {
  scope.globals.add(global)

  const entry = GLOBAL_FLUSH_SCOPE[global]
  for (const collection of entry.collections ?? []) scope.collections.add(collection)
  for (const surface of entry.surfaces ?? []) {
    scope.surfaces.add(surface)
  }
  for (const sitemap of entry.sitemaps ?? []) {
    scope.sitemaps.add(sitemap)
  }
}

const addCollectionScope = (scope: SeedFinalFlushScope, collection: CacheTaggableCollection): void => {
  if (scope.collections.has(collection)) return

  scope.collections.add(collection)

  const entry = COLLECTION_FLUSH_SCOPE[collection]
  for (const relatedCollection of entry?.collections ?? []) {
    addCollectionScope(scope, relatedCollection)
  }
  for (const global of entry?.globals ?? []) {
    addGlobalScope(scope, global)
  }
  for (const surface of entry?.surfaces ?? []) {
    if (isTaggableSurface(surface)) {
      scope.surfaces.add(surface)
    }
  }
  for (const sitemap of entry?.sitemaps ?? []) {
    scope.sitemaps.add(sitemap)
  }
}

const SEED_MEDIA_CONSUMER_PAGE_SIZE = 100

type SlugDocument = {
  slug?: unknown
}

const isSlugDocument = (doc: unknown): doc is { slug: string } =>
  Boolean(doc && typeof doc === 'object' && typeof (doc as SlugDocument).slug === 'string')

const findPublishedSlugs = async (payload: Payload, collection: 'pages' | 'posts'): Promise<string[]> => {
  const slugs: string[] = []
  let page = 1

  while (true) {
    const result = await payload.find({
      collection,
      depth: 0,
      limit: SEED_MEDIA_CONSUMER_PAGE_SIZE,
      page,
      pagination: true,
      overrideAccess: true,
      select: {
        slug: true,
      },
      where: {
        _status: {
          equals: 'published',
        },
      },
    })

    for (const doc of result.docs) {
      if (isSlugDocument(doc) && doc.slug.trim().length > 0) {
        slugs.push(doc.slug)
      }
    }

    if (!result.hasNextPage) {
      return [...new Set(slugs)].sort()
    }

    page += 1
  }
}

const findPlatformContentMediaConsumerSlugs = async (
  payload: Payload,
  scope: SeedFinalFlushScope,
): Promise<{ pageSlugs: string[]; postSlugs: string[] }> => {
  if (!scope.collections.has('platformContentMedia')) {
    return { pageSlugs: [], postSlugs: [] }
  }

  const [pageSlugs, postSlugs] = await Promise.all([
    findPublishedSlugs(payload, 'pages'),
    findPublishedSlugs(payload, 'posts'),
  ])

  return { pageSlugs, postSlugs }
}

const addResetPlanScope = (scope: SeedFinalFlushScope, seedType: SeedType): void => {
  const plan = seedType === 'baseline' ? [...demoPlan, ...baselinePlan] : demoPlan

  for (const step of plan) {
    if (step.kind === 'globals') {
      for (const global of PUBLIC_GLOBALS) {
        addGlobalScope(scope, global)
      }
      continue
    }

    if (isTaggableCollection(step.collection)) {
      addCollectionScope(scope, step.collection)
    }

    if (step.collection === 'platformStaff' || step.collection === 'userProfileMedia') {
      addCollectionScope(scope, 'posts')
    }
  }
}

const addJobScope = (scope: SeedFinalFlushScope, job: SeedRunJobRecord, seedType: SeedType): void => {
  if (job.kind === 'reset') {
    addResetPlanScope(scope, seedType)
    return
  }

  if (job.kind === 'globals') {
    for (const global of PUBLIC_GLOBALS) {
      addGlobalScope(scope, global)
    }
    return
  }

  if (isTaggableCollection(job.collection)) {
    addCollectionScope(scope, job.collection)
  }

  if (job.collection === 'platformStaff' || job.collection === 'userProfileMedia') {
    addCollectionScope(scope, 'posts')
  }
}

const isPublicAffectingJob = (job: SeedRunJobRecord): boolean => {
  if (job.kind === 'reset') return true
  if (job.kind === 'globals') return true
  if (!isTaggableCollection(job.collection)) return false

  return typeof COLLECTION_FLUSH_SCOPE[job.collection] !== 'undefined'
}

const hasCompletedOrWritten = (job: SeedRunJobRecord): boolean => {
  if (job.created > 0 || job.updated > 0) return true
  if (job.output?.publicWorkStarted === true) return true
  return job.status === 'succeeded'
}

const findIncompletePublicAtomicGroups = (record: SeedRunRecord): SeedRunJobRecord[][] => {
  const groups = new Map<string, SeedRunJobRecord[]>()
  const seedPlan = record.type === 'baseline' ? baselinePlan : demoPlan

  for (const job of record.jobs) {
    const group = job.input.atomicGroup
    if (!group) continue
    groups.set(group, [...(groups.get(group) ?? []), job])
  }

  return [...groups.entries()].flatMap(([group, jobs]) => {
    const publicStateWasWritten = jobs.some((job) => isPublicAffectingJob(job) && hasCompletedOrWritten(job))
    const expectedStepNames = seedPlan
      .filter((step) => step.kind === 'collection' && step.atomicGroup === group)
      .map((step) => step.name)
    const groupSucceeded =
      expectedStepNames.length > 0 &&
      expectedStepNames.every((stepName) =>
        jobs.some((job) => job.stepName === stepName && (job.status === 'succeeded' || job.status === 'skipped')),
      ) &&
      jobs.every((job) => job.status === 'succeeded' || job.status === 'skipped')
    return publicStateWasWritten && !groupSucceeded ? [jobs] : []
  })
}

const buildBlockedScopeForIncompleteAtomicGroups = (
  record: SeedRunRecord,
  incompleteGroups: readonly SeedRunJobRecord[][],
): SeedFinalFlushScope => {
  const blockedScope = createScope()

  for (const jobs of incompleteGroups) {
    for (const job of jobs) {
      if (isPublicAffectingJob(job)) {
        addJobScope(blockedScope, job, record.type)
      }
    }
  }

  for (const catalogEntry of CACHE_POLICY_CATALOG) {
    const entry: CachePolicyCatalogEntry = catalogEntry
    const dependsOnBlockedSurface = entry.surfaces?.some(
      (surface) => isTaggableSurface(surface) && blockedScope.surfaces.has(surface),
    )
    if (!dependsOnBlockedSurface) continue

    for (const collection of entry.collections ?? []) {
      if (isTaggableCollection(collection)) {
        blockedScope.collections.add(collection)
      }
    }
    for (const global of entry.globals ?? []) {
      blockedScope.globals.add(global)
    }
  }

  return blockedScope
}

const removeBlockedScope = (scope: SeedFinalFlushScope, blockedScope: SeedFinalFlushScope): void => {
  for (const collection of blockedScope.collections) scope.collections.delete(collection)
  for (const global of blockedScope.globals) scope.globals.delete(global)
  for (const surface of blockedScope.surfaces) scope.surfaces.delete(surface)
  for (const sitemap of blockedScope.sitemaps) scope.sitemaps.delete(sitemap)
}

const hasFlushableScope = (scope: SeedFinalFlushScope): boolean =>
  scope.collections.size > 0 || scope.globals.size > 0 || scope.surfaces.size > 0 || scope.sitemaps.size > 0

const buildScopeFromCompletedPublicJobs = (
  record: SeedRunRecord,
): {
  affectedPostSlugs: string[]
  completedJobCount: number
  publicJobs: SeedRunJobRecord[]
  scope: SeedFinalFlushScope
} => {
  const scope = createScope()
  const completedJobs = record.jobs.filter(hasCompletedOrWritten)
  const publicJobs = completedJobs.filter((job) => isPublicAffectingJob(job))

  for (const job of publicJobs) {
    addJobScope(scope, job, record.type)
  }

  const affectedPostSlugs = [
    ...new Set(
      publicJobs.flatMap((job) => {
        const slugs = job.output?.affectedPostSlugs
        return Array.isArray(slugs) ? slugs.filter((slug): slug is string => typeof slug === 'string') : []
      }),
    ),
  ].sort()

  return {
    affectedPostSlugs,
    completedJobCount: completedJobs.length,
    publicJobs,
    scope,
  }
}

const appendFinalFlushLog = async (
  payload: Payload,
  runId: string,
  text: string,
  severity: SeedLogEntry['severity'],
): Promise<void> => {
  await appendSeedRunLog(payload, runId, {
    id: `${runId}-seed-final-flush-${severity.toLowerCase()}-${randomUUID()}`,
    at: getCurrentIsoTimestampString(),
    severity,
    text,
    runId,
    title: 'Seed final cache flush',
    stepName: 'seed-final-flush',
    kind: 'globals',
  })
}

const markFinalFlush = async (
  payload: Payload,
  runId: string,
  finalFlush: Omit<SeedRunFinalFlushRecord, 'completedAt'>,
): Promise<void> => {
  await markSeedRunFinalFlush(payload, runId, {
    ...finalFlush,
    completedAt: getCurrentIsoTimestampString(),
  })
}

const claimFinalFlush = async (payload: Payload, runId: string): Promise<FinalFlushClaim | null> => {
  if (activeFinalFlushRunIds.has(runId)) {
    return null
  }

  activeFinalFlushRunIds.add(runId)

  try {
    const record = await loadSeedRunRecord(payload, runId)
    if (!record || isFinalFlushComplete(record.finalFlush)) {
      activeFinalFlushRunIds.delete(runId)
      return null
    }

    return {
      release: async () => {
        activeFinalFlushRunIds.delete(runId)
      },
    }
  } catch (error) {
    activeFinalFlushRunIds.delete(runId)
    throw error
  }
}

const completeFinalFlush = async (
  payload: Payload,
  runId: string,
  finalFlush: Omit<SeedRunFinalFlushRecord, 'completedAt'>,
): Promise<void> => {
  await markSeedRunFinalFlush(payload, runId, {
    ...finalFlush,
    completedAt: getCurrentIsoTimestampString(),
  })
}

export const finalizeSeedRunPublicCaches = async (payload: Payload, snapshot: SeedRunSnapshot): Promise<void> => {
  if (!['completed', 'partial', 'failed', 'cancelled'].includes(snapshot.status)) {
    return
  }

  const record = await loadSeedRunRecord(payload, snapshot.runId)
  if (!record || isFinalFlushComplete(record.finalFlush)) return

  const terminalStatus = snapshot.status as FlushableSeedRunStatus
  const { affectedPostSlugs, completedJobCount, publicJobs, scope } = buildScopeFromCompletedPublicJobs(record)
  const incompleteAtomicGroups = findIncompletePublicAtomicGroups(record)

  if (incompleteAtomicGroups.length > 0) {
    removeBlockedScope(scope, buildBlockedScopeForIncompleteAtomicGroups(record, incompleteAtomicGroups))
  }

  if (incompleteAtomicGroups.length > 0 && !hasFlushableScope(scope)) {
    await markFinalFlush(payload, snapshot.runId, {
      status: 'skipped',
      tagCount: 0,
      pathCount: 0,
      failureCount: 0,
      reason: 'incomplete-atomic-group',
    })
    return
  }

  if (publicJobs.length === 0) {
    await markFinalFlush(payload, snapshot.runId, {
      status: 'skipped',
      tagCount: 0,
      pathCount: 0,
      failureCount: 0,
      reason: 'no-public-work',
    })
    return
  }

  const claim = await claimFinalFlush(payload, snapshot.runId)
  if (!claim) return

  try {
    const { pageSlugs: affectedPageSlugs, postSlugs: mediaConsumerPostSlugs } =
      await findPlatformContentMediaConsumerSlugs(payload, scope)
    const allAffectedPostSlugs = [...new Set([...affectedPostSlugs, ...mediaConsumerPostSlugs])].sort()
    const plan = planRevalidation({
      kind: 'seed-final-flush',
      operation: 'seed-final-flush',
      source: {
        kind: 'seed-runner',
        id: snapshot.runId,
      },
      subject: {
        runId: snapshot.runId,
        seedType: record.type,
        reset: record.reset,
        terminalStatus,
        affectedCollections: [...scope.collections].sort(),
        affectedGlobals: [...scope.globals].sort(),
        affectedSurfaces: [...scope.surfaces].sort(),
        affectedSitemaps: [...scope.sitemaps].sort(),
        affectedDiscovery: [],
        affectedPageSlugs,
        affectedPostSlugs: allAffectedPostSlugs,
        completedJobCount,
        publicJobCount: publicJobs.length,
      },
    })
    const result = executeRevalidationPlan(plan, { logger: payload.logger })

    await completeFinalFlush(payload, snapshot.runId, {
      status: result.failures.length > 0 ? 'failed' : 'executed',
      tagCount: result.attempted.tagCount,
      pathCount: result.attempted.pathCount,
      failureCount: result.failures.length,
      ...(result.failures.length > 0
        ? { reason: 'executor-error' as const }
        : incompleteAtomicGroups.length > 0
          ? { reason: 'incomplete-atomic-group' as const }
          : {}),
    })
    await appendFinalFlushLog(
      payload,
      snapshot.runId,
      `Seed final cache flush executed: tags=${result.attempted.tagCount}, paths=${result.attempted.pathCount}, failures=${result.failures.length}`,
      result.failures.length > 0 ? 'WARN' : 'INFO',
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    payload.logger.warn({
      event: 'cache.revalidation.failed',
      operation: 'seed-final-flush',
      source: { kind: 'seed-runner', id: snapshot.runId },
      terminalStatus,
      completedJobCount,
      publicJobCount: publicJobs.length,
      message,
    })
    await completeFinalFlush(payload, snapshot.runId, {
      status: 'failed',
      tagCount: 0,
      pathCount: 0,
      failureCount: 1,
      reason: 'planner-error',
    })
    await appendFinalFlushLog(payload, snapshot.runId, 'Seed final cache flush failed', 'WARN')
  } finally {
    await claim.release()
  }
}
