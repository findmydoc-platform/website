import type { CollectionSlug, Payload } from 'payload'
import fs from 'fs'
import path from 'path'
import { isDeepStrictEqual } from 'node:util'
import { CONTENT_LOCALES, DEFAULT_CONTENT_LOCALE, type ContentLocale } from '@/utilities/contentLocalization'
import type { SeedKind, SeedRecord } from './load-json'
import type { StableIdResolvers } from './resolvers'
import { loadSeedFile } from './load-json'
import { assertSeedRunPolicy, resolveSeedRuntimeEnv } from './runtime'
import { upsertByStableId, type LocalizedSeedUpdates, type SeedUpsertPolicy } from './upsert'
import { cloneSeedOperationRequest } from './operation-request'
import { orderSpecialtiesForTranslation } from './specialty-order'

export type RelationMapping = {
  sourceField: string
  targetField: string
  collection: CollectionSlug
  resolver?: 'stableId'
  many?: boolean
  required?: boolean
  nullable?: boolean
}

export type CollectionImportResult = {
  name: string
  created: number
  updated: number
  affectedPostSlugs?: string[]
  importedPostStableIds?: string[]
  warnings: string[]
  failures: string[]
}

export type CollectionImportPrepared = {
  affectedPostSlugs: string[]
}

export type CollectionImportOptions = {
  payload: Payload
  kind: SeedKind
  collection: CollectionSlug
  fileName: string
  mapping?: RelationMapping[]
  defaults?: Record<string, unknown>
  resolvers: StableIdResolvers
  context?: Record<string, unknown>
  req?: Partial<import('payload').PayloadRequest>
  stableIds?: string[]
  localizedFields?: string[]
  upsertPolicy?: SeedUpsertPolicy
  onPrepared?: (prepared: CollectionImportPrepared) => Promise<void>
}

function setValueAtPath(target: Record<string, unknown>, path: string, value: unknown) {
  const parts = path.split('.')
  let current: Record<string, unknown> = target

  for (let i = 0; i < parts.length; i += 1) {
    const key = parts[i]
    if (!key) continue
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      return
    }
    if (i === parts.length - 1) {
      if (value === undefined) delete current[key]
      else current[key] = value
    } else {
      const next = current[key]
      if (!next || typeof next !== 'object') {
        current[key] = {}
      }
      current = current[key] as Record<string, unknown>
    }
  }
}

function getValueAtPath(target: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.')
  let current: unknown = target

  for (const key of parts) {
    if (!key) continue
    if (!current || typeof current !== 'object') {
      return undefined
    }
    current = (current as Record<string, unknown>)[key]
  }

  return current
}

function isLocalizedSeedValue(value: unknown): value is Partial<Record<ContentLocale, unknown>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  return CONTENT_LOCALES.some((locale) => Object.prototype.hasOwnProperty.call(value, locale))
}

function hasTranslation(value: unknown, fieldPath: string): boolean {
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'string') return fieldPath === 'localizedAlt' || value.trim().length > 0
  return value != null
}

function extractLocalizedFieldUpdates(
  draft: Record<string, unknown>,
  localizedFields: string[],
  existing: Record<string, unknown> | undefined,
  retained?: LocalizedSeedUpdates,
): LocalizedSeedUpdates {
  const updates: LocalizedSeedUpdates = {}

  for (const fieldPath of localizedFields) {
    const localizedValue = getValueAtPath(draft, fieldPath)
    const saved = existing && getValueAtPath(existing, fieldPath)
    for (const locale of CONTENT_LOCALES) {
      const keep = isLocalizedSeedValue(saved) && hasTranslation(saved[locale], fieldPath)
      if (keep && retained) setValueAtPath((retained[locale] ??= {}), fieldPath, saved[locale])
      if (!isLocalizedSeedValue(localizedValue)) continue
      const localeValue = keep ? undefined : localizedValue[locale]
      if (locale === DEFAULT_CONTENT_LOCALE) {
        setValueAtPath(draft, fieldPath, localeValue)
        continue
      }
      if (typeof localeValue === 'undefined') continue

      const localeUpdate = updates[locale] ?? {}
      setValueAtPath(localeUpdate, fieldPath, localeValue)
      updates[locale] = localeUpdate
    }
  }

  return updates
}

async function applyLocalizedFieldUpdates(options: {
  payload: Payload
  collection: CollectionSlug
  docId: string | number
  updates: LocalizedSeedUpdates
  context?: Record<string, unknown>
  req?: Partial<import('payload').PayloadRequest>
}) {
  const { payload, collection, docId, updates, context, req } = options

  for (const locale of CONTENT_LOCALES) {
    if (locale === DEFAULT_CONTENT_LOCALE) continue

    const data = updates[locale]
    if (!data || Object.keys(data).length === 0) continue

    await payload.update({
      collection,
      id: docId,
      locale,
      data,
      trash: true,
      overrideAccess: true,
      context: {
        disableRevalidate: true,
        ...(context ?? {}),
      },
      req: cloneSeedOperationRequest(req),
    })
  }
}

function formatRecordIdentifier(collection: CollectionSlug, record: SeedRecord) {
  return `${collection}:${record.stableId}`
}

function isMedicalCatalog(collection: CollectionSlug) {
  return collection === 'treatments' || collection === 'medical-specialties' || collection === 'accreditation'
}

function preserveMedicalSource(draft: Record<string, unknown>, saved: Record<string, unknown>) {
  if (hasTranslation(saved.description, 'description')) {
    if (!isDeepStrictEqual(saved.description, draft.description)) delete draft.localizedDescription
    delete draft.description
  }
  for (const field of ['name', 'abbreviation', 'country', 'iconKey']) delete draft[field]
}

async function loadExistingTranslations(
  payload: Payload,
  collection: CollectionSlug,
  records: SeedRecord[],
  localizedFields: string[],
) {
  const existing = new Map<string, Record<string, unknown>>()
  if (!localizedFields.length || !records.length) return existing

  const { docs } = await payload.find({
    collection,
    where: { stableId: { in: records.map(({ stableId }) => stableId) } },
    select: {
      stableId: true,
      ...Object.fromEntries(localizedFields.map((field) => [field.split('.')[0], true])),
      ...(collection === 'posts' && { _status: true, deletedAt: true, slug: true }),
      ...(isMedicalCatalog(collection) && { description: true }),
      ...(collection === 'medical-specialties' && { deletedAt: true, featureImage: true }),
    },
    ...(collection === 'posts' && { draft: true }),
    locale: 'all',
    fallbackLocale: false,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    trash: true,
  })
  for (const doc of docs) {
    if ('stableId' in doc && typeof doc.stableId === 'string') existing.set(doc.stableId, { ...doc })
  }
  return existing
}

export async function importCollection(options: CollectionImportOptions): Promise<CollectionImportResult> {
  assertSeedRunPolicy({ runtimeEnv: resolveSeedRuntimeEnv(undefined, process.env), type: options.kind, reset: false })
  const {
    payload,
    kind,
    collection,
    fileName,
    mapping = [],
    defaults,
    resolvers,
    context,
    req,
    stableIds,
    localizedFields = [],
    upsertPolicy,
    onPrepared,
  } = options

  const allRecords = await loadSeedFile(kind, fileName)
  const selectedRecords =
    Array.isArray(stableIds) && stableIds.length > 0
      ? allRecords.filter((record) => stableIds.includes(record.stableId))
      : allRecords
  const existing = await loadExistingTranslations(payload, collection, selectedRecords, localizedFields)
  const records =
    collection === 'medical-specialties' && localizedFields.length > 0
      ? orderSpecialtiesForTranslation(selectedRecords, existing)
      : selectedRecords
  const warnings: string[] = []
  const failures: string[] = []
  const affectedPostSlugs = new Set<string>()
  const importedPostStableIds: string[] = []
  let created = 0
  let updated = 0

  if (collection === 'posts' && onPrepared) {
    const existingPosts =
      records.length > 0
        ? await payload.find({
            collection: 'posts',
            depth: 0,
            pagination: false,
            overrideAccess: true,
            trash: true,
            select: { slug: true },
            where: {
              stableId: {
                in: records.map((record) => record.stableId),
              },
            },
          })
        : { docs: [] }

    for (const record of records) {
      if (typeof record.slug === 'string' && record.slug.trim().length > 0) {
        affectedPostSlugs.add(record.slug)
      }
    }
    for (const post of existingPosts.docs) {
      if (typeof post.slug === 'string' && post.slug.trim().length > 0) {
        affectedPostSlugs.add(post.slug)
      }
    }

    await onPrepared({ affectedPostSlugs: [...affectedPostSlugs].sort() })
  }

  for (const record of records) {
    const saved = existing.get(record.stableId)
    if (collection === 'posts' && saved) {
      const status = saved._status
      if (
        saved.deletedAt ||
        !isLocalizedSeedValue(status) ||
        CONTENT_LOCALES.some((locale) => status[locale] === 'draft')
      )
        continue
    }
    const draft: Record<string, unknown> = structuredClone({ ...(defaults ?? {}), ...record })
    let skip = false
    let filePath: string | undefined

    try {
      const catalogEntry = isMedicalCatalog(collection) ? saved : undefined
      if (catalogEntry) preserveMedicalSource(draft, catalogEntry)
      for (const relation of mapping) {
        const rawValue = draft[relation.sourceField]
        delete draft[relation.sourceField]
        if (catalogEntry && (relation.targetField !== 'featureImage' || catalogEntry.featureImage != null)) continue

        if (rawValue == null) {
          if (rawValue === null && relation.nullable) {
            setValueAtPath(draft, relation.targetField, null)
            continue
          }
          if (relation.required) {
            warnings.push(`Missing ${relation.sourceField} for ${formatRecordIdentifier(collection, record)}`)
            skip = true
          }
          continue
        }

        if (relation.many) {
          if (!Array.isArray(rawValue)) {
            warnings.push(`Expected array for ${relation.sourceField} on ${formatRecordIdentifier(collection, record)}`)
            skip = true
            continue
          }

          const stableIds = rawValue.filter((value) => typeof value === 'string') as string[]
          const { ids, missing } = await resolvers.resolveManyIdsByStableIds(relation.collection, stableIds)

          if (missing.length > 0) {
            warnings.push(
              `Missing ${relation.collection} stableIds for ${formatRecordIdentifier(collection, record)}: ${missing.join(', ')}`,
            )
            if (relation.required) {
              skip = true
              continue
            }
          }

          setValueAtPath(draft, relation.targetField, ids)
          continue
        }

        if (typeof rawValue !== 'string') {
          warnings.push(`Expected string for ${relation.sourceField} on ${formatRecordIdentifier(collection, record)}`)
          skip = true
          continue
        }

        const resolvedId = await resolvers.resolveIdByStableId(relation.collection, rawValue)

        if (!resolvedId) {
          warnings.push(
            `Missing ${relation.collection} for ${formatRecordIdentifier(collection, record)} (stableId: ${rawValue})`,
          )
          if (relation.required) {
            skip = true
            continue
          }
        } else {
          setValueAtPath(draft, relation.targetField, resolvedId)
        }
      }

      for (const key of Object.keys(draft)) {
        if (key.endsWith('StableId') || key.endsWith('StableIds')) {
          delete draft[key]
        }
      }

      if (typeof draft.filePath === 'string' && draft.filePath.trim().length > 0) {
        const resolvedPath = path.isAbsolute(draft.filePath)
          ? draft.filePath
          : path.resolve(process.cwd(), draft.filePath)
        delete draft.filePath
        if (!fs.existsSync(resolvedPath)) {
          failures.push(`Missing file for ${formatRecordIdentifier(collection, record)}: ${resolvedPath}`)
          skip = true
        } else {
          filePath = resolvedPath
        }
      }

      if (skip) {
        continue
      }

      const retained: LocalizedSeedUpdates | undefined = filePath ? {} : undefined
      const localizedUpdates = extractLocalizedFieldUpdates(draft, localizedFields, saved, retained)
      if (collection === 'posts' && kind === 'demo') {
        const fixtureSlug = draft.slug
        const slugs = isLocalizedSeedValue(saved?.slug) ? saved.slug : {}
        for (const locale of CONTENT_LOCALES) {
          const slug = slugs[locale]
          const keepSlug = typeof slug === 'string' && slug.trim().length > 0
          if (keepSlug) affectedPostSlugs.add(slug)
          if (locale === DEFAULT_CONTENT_LOCALE) {
            if (keepSlug) {
              draft.slug = slug
              draft.generateSlug = false
            }
            continue
          }
          const data = localizedUpdates[locale]
          if (!data) continue
          if (draft._status === 'published' || draft._status === 'draft') {
            data._status ??= draft._status
          }
          if (keepSlug || typeof fixtureSlug === 'string') {
            data.slug = keepSlug ? slug : fixtureSlug
            data.generateSlug = false
          }
        }
      }

      const result = await upsertByStableId(payload, collection, draft, {
        filePath,
        ...(retained && { replacementFields: retained }),
        context,
        req: localizedFields.length > 0 ? { ...req, locale: DEFAULT_CONTENT_LOCALE } : req,
        policy: upsertPolicy,
      })
      if (result.created) created += 1
      if (result.updated) updated += 1
      if (result.previousSlug) affectedPostSlugs.add(result.previousSlug)
      if (result.nextSlug) affectedPostSlugs.add(result.nextSlug)

      if (Object.keys(localizedUpdates).length > 0) {
        const docId = result.replacementId ?? (await resolvers.resolveIdByStableId(collection, record.stableId))
        if (!docId) {
          warnings.push(`Missing ${collection} stableId for localized update: ${record.stableId}`)
          continue
        }

        await applyLocalizedFieldUpdates({
          payload,
          collection,
          docId,
          updates: localizedUpdates,
          context,
          req,
        })
      }
      if (collection === 'posts') importedPostStableIds.push(record.stableId)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`Failed ${formatRecordIdentifier(collection, record)}: ${message}`)
    }
  }

  return {
    name: fileName,
    created,
    updated,
    affectedPostSlugs: [...affectedPostSlugs].sort(),
    ...(collection === 'posts' && { importedPostStableIds }),
    warnings,
    failures,
  }
}
