import { escapeIdentifier, escapeLiteral } from 'pg'

const images = {
  platformContentMedia: ['platform_content_media', 'platform'],
  clinicMedia: ['clinic_media', 'clinics'],
  doctorMedia: ['doctor_media', 'doctors'],
  userProfileMedia: ['user_profile_media', 'users'],
  clinicGalleryMedia: ['clinic_gallery_media', 'clinics-gallery'],
} as const

export type ImageSlice = keyof typeof images
export const imageSlices = Object.keys(images) as ImageSlice[]

const imageCounts = [
  'records',
  'originals',
  'variants',
  'invalidLocations',
  'missingObjects',
  'legacyPaths',
  'differentLegacyPaths',
  'duplicateRoutes',
  'unclaimedConfiguredObjects',
] as const
const referenceCounts = ['references', 'unmatchedReferences'] as const
const galleryCounts = [
  'entries',
  'invalidEntryMediaReferences',
  'clinicEntryReferences',
  'invalidClinicEntryReferences',
] as const
const attachmentCounts = [
  'records',
  'activeDrafts',
  'expiredDrafts',
  'verified',
  'bound',
  'missingReadyObjects',
  'unmatchedBindings',
  'pendingDraftCleanup',
  'pendingDiscardCleanup',
  'activeLegalHolds',
  'deletionProofs',
  'unclaimedObjects',
] as const

export type MediaInventory = {
  schemaVersion: 1
  bucketPublic: boolean
  images: Record<ImageSlice, Counts<(typeof imageCounts)[number] | (typeof referenceCounts)[number]>>
  clinicGallery: Counts<(typeof galleryCounts)[number]>
  inquiryAttachments: Counts<(typeof attachmentCounts)[number]>
}

type Counts<Key extends string> = Record<Key, number>
type Row = Record<string, unknown>
export type InventoryConnection = (sql: string, values?: readonly string[]) => Promise<Row[]>

function readCounts<Key extends string>(keys: readonly Key[], row: Row | undefined): Counts<Key> {
  return Object.fromEntries(
    keys.map((key) => {
      const count = row?.[key]
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
        throw new Error('incomplete-media-inventory')
      }
      return [key, count]
    }),
  ) as Counts<Key>
}

const sizes = ['thumbnail', 'square', 'small', 'medium', 'large', 'xlarge', 'og'] as const

// Deliberately reject locations whose normalization might change the resolved key.
// A legacy prefix already stored on the row overrides the collection default.
function imageInventorySql(table: string): string {
  return `
    WITH files AS (
      SELECT media.id, media.storage_path, file.kind, file.filename, file.url,
        COALESCE(NULLIF(CONCAT_WS('/', NULLIF(media.prefix, ''), NULLIF(media._objectkey, '')), ''), $2) AS folder
      FROM public.${escapeIdentifier(table)} media
      CROSS JOIN LATERAL (VALUES
        ('original', media.filename, media.url),
        ${sizes.map((size) => `('${size}', media.sizes_${size}_filename, media.sizes_${size}_url)`).join(',\n        ')}
      ) AS file(kind, filename, url)
      WHERE file.kind = 'original' OR file.filename IS NOT NULL OR file.url IS NOT NULL
    ), resolved AS (
      SELECT id, storage_path, kind, filename,
        CASE WHEN filename IS NOT NULL AND filename NOT IN ('', '.', '..')
          AND position('/' IN filename) = 0 AND position(chr(92) IN filename) = 0
          AND position(chr(92) IN folder) = 0 AND position('%' IN folder) = 0
          AND filename !~ '[[:cntrl:]]' AND folder !~ '[[:cntrl:]]'
          AND folder !~ '(^/|/$|//|(^|/)\\.\\.?(/|$))'
          THEN folder || '/' || filename END AS object_key
      FROM files
    )
    SELECT count(*) FILTER (WHERE kind = 'original')::int AS records,
      count(*) FILTER (WHERE kind = 'original' AND filename IS NOT NULL)::int AS originals,
      count(*) FILTER (WHERE kind <> 'original')::int AS variants,
      count(*) FILTER (WHERE object_key IS NULL)::int AS "invalidLocations",
      count(*) FILTER (WHERE object_key IS NOT NULL AND object.name IS NULL)::int AS "missingObjects",
      count(*) FILTER (WHERE kind = 'original' AND NULLIF(storage_path, '') IS NOT NULL)::int AS "legacyPaths",
      count(*) FILTER (WHERE kind = 'original' AND NULLIF(storage_path, '') IS NOT NULL
        AND storage_path IS DISTINCT FROM object_key)::int AS "differentLegacyPaths",
      (SELECT count(*)::int FROM (
        SELECT filename FROM resolved WHERE filename IS NOT NULL GROUP BY filename HAVING count(DISTINCT id) > 1
      ) collisions) AS "duplicateRoutes",
      (SELECT count(*)::int FROM storage.objects unmatched
        WHERE unmatched.bucket_id = $1 AND starts_with(unmatched.name, $2 || '/')
          AND NOT EXISTS (SELECT 1 FROM resolved
            WHERE resolved.object_key = unmatched.name OR (resolved.kind = 'original' AND resolved.storage_path = unmatched.name))
      ) AS "unclaimedConfiguredObjects"
    FROM resolved
    LEFT JOIN storage.objects object ON object.bucket_id = $1 AND object.name = resolved.object_key
  `
}

// Include versioned content and relationship tables. Report only total rows with a reference.
const referencesSql = `
  SELECT target.relname AS media, source.relname AS "table", field.attname AS "column"
  FROM pg_catalog.pg_constraint key
  JOIN pg_catalog.pg_class target ON target.oid = key.confrelid
  JOIN pg_catalog.pg_namespace target_schema ON target_schema.oid = target.relnamespace
  JOIN pg_catalog.pg_class source ON source.oid = key.conrelid
  JOIN pg_catalog.pg_namespace source_schema ON source_schema.oid = source.relnamespace
  JOIN pg_catalog.pg_attribute field ON field.attrelid = source.oid AND field.attnum = key.conkey[1]
  JOIN pg_catalog.pg_attribute target_field ON target_field.attrelid = target.oid AND target_field.attnum = key.confkey[1]
  WHERE key.contype = 'f' AND cardinality(key.conkey) = 1 AND cardinality(key.confkey) = 1
    AND target_schema.nspname = 'public' AND source_schema.nspname = 'public'
    AND target_field.attname = 'id'
    AND source.relname <> 'payload_locked_documents_rels'
`

function countReferencesSql(mediaTable: string, sourceTable: string, sourceColumn: string) {
  const field = escapeIdentifier(sourceColumn)
  return `
    SELECT count(*)::int AS "references", count(*) FILTER (WHERE media.id IS NULL)::int AS "unmatchedReferences"
    FROM public.${escapeIdentifier(sourceTable)} source_row
    LEFT JOIN public.${escapeIdentifier(mediaTable)} media ON media.id = source_row.${field}
    WHERE source_row.${field} IS NOT NULL
  `
}

async function readReferences(query: InventoryConnection, table: string) {
  const counts = { references: 0, unmatchedReferences: 0 }
  for (const reference of await query(`${referencesSql} AND target.relname = $1`, [table])) {
    if (typeof reference.table !== 'string' || typeof reference.column !== 'string') {
      throw new Error('incomplete-media-reference-inventory')
    }
    const [row] = await query(countReferencesSql(table, reference.table, reference.column))
    const value = readCounts(referenceCounts, row)
    counts.references += value.references
    counts.unmatchedReferences += value.unmatchedReferences
  }
  return counts
}

// Attachment keys only participate in database-side equality checks against Storage metadata.
// Draft objects need not exist before the client finishes uploading.
const attachmentInventorySql = `
  SELECT count(*)::int AS records,
    count(*) FILTER (WHERE attachment.state = 'draft' AND attachment.expires_at > transaction_timestamp())::int AS "activeDrafts",
    count(*) FILTER (WHERE attachment.state = 'draft' AND attachment.expires_at <= transaction_timestamp())::int AS "expiredDrafts",
    count(*) FILTER (WHERE attachment.state = 'verified')::int AS verified,
    count(*) FILTER (WHERE attachment.state = 'bound')::int AS bound,
    count(*) FILTER (WHERE attachment.state IN ('verified', 'bound') AND attachment.content_state = 'available'
      AND ready.name IS NULL)::int AS "missingReadyObjects",
    count(*) FILTER (WHERE attachment.state = 'bound'
      AND (message.id IS NULL OR message.attachment_id IS DISTINCT FROM attachment.id))::int AS "unmatchedBindings",
    count(*) FILTER (WHERE attachment.state IN ('verified', 'bound') AND attachment.draft_cleanup_completed_at IS NULL)::int
      AS "pendingDraftCleanup",
    count(*) FILTER (WHERE attachment.state = 'discarded' AND attachment.cleanup_completed_at IS NULL)::int
      AS "pendingDiscardCleanup",
    (SELECT count(*)::int FROM public.inquiry_legal_holds WHERE status = 'active') AS "activeLegalHolds",
    (SELECT count(*)::int FROM public.inquiry_deletion_proofs) AS "deletionProofs",
    (SELECT count(*)::int FROM storage.objects unmatched
      WHERE unmatched.bucket_id = $1 AND starts_with(unmatched.name, 'inquiry-communication/')
        AND NOT EXISTS (SELECT 1 FROM public.inquiry_attachments claim
          WHERE claim.draft_object_key = unmatched.name OR claim.ready_object_key = unmatched.name)
    ) AS "unclaimedObjects"
  FROM public.inquiry_attachments attachment
  LEFT JOIN storage.objects ready ON ready.bucket_id = $1 AND ready.name = attachment.ready_object_key
  LEFT JOIN public.inquiry_messages message ON message.id = attachment.bound_message_id
`

const galleryInventorySql = `
  SELECT count(*)::int AS entries,
    count(*) FILTER (WHERE before_media.id IS NULL OR after_media.id IS NULL
      OR before_media.clinic_id IS DISTINCT FROM entry.clinic_id
      OR after_media.clinic_id IS DISTINCT FROM entry.clinic_id)::int AS "invalidEntryMediaReferences",
    (SELECT count(*)::int FROM public.clinics_rels WHERE path = 'galleryEntries') AS "clinicEntryReferences",
    (SELECT count(*)::int FROM public.clinics_rels relation
      LEFT JOIN public.clinics clinic ON clinic.id = relation.parent_id
      LEFT JOIN public.clinic_gallery_entries related ON related.id = relation.clinic_gallery_entries_id
      WHERE relation.path = 'galleryEntries'
        AND (clinic.id IS NULL OR related.id IS NULL OR related.clinic_id IS DISTINCT FROM clinic.id)
    ) AS "invalidClinicEntryReferences"
  FROM public.clinic_gallery_entries entry
  LEFT JOIN public.clinic_gallery_media before_media ON before_media.id = entry.before_media_id
  LEFT JOIN public.clinic_gallery_media after_media ON after_media.id = entry.after_media_id
`

export async function readMediaInventory(query: InventoryConnection, bucket: string): Promise<MediaInventory> {
  try {
    await query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    await query('SET LOCAL statement_timeout = 15000')
    await query('SET LOCAL idle_in_transaction_session_timeout = 20000')
    // Fail on restricted visibility instead of returning partial counts under RLS.
    await query('SET LOCAL row_security = off')
    const [binding] = await query('SELECT public AS "bucketPublic" FROM storage.buckets WHERE id = $1', [bucket])
    if (typeof binding?.bucketPublic !== 'boolean') throw new Error('media-inventory-bucket-unavailable')

    const imageInventory = {} as MediaInventory['images']
    for (const slice of imageSlices) {
      const [table, prefix] = images[slice]
      const [row] = await query(imageInventorySql(table), [bucket, prefix])
      imageInventory[slice] = { ...readCounts(imageCounts, row), ...(await readReferences(query, table)) }
    }
    const [attachments] = await query(attachmentInventorySql, [bucket])
    const [gallery] = await query(galleryInventorySql)
    return {
      schemaVersion: 1,
      bucketPublic: binding.bucketPublic,
      images: imageInventory,
      clinicGallery: readCounts(galleryCounts, gallery),
      inquiryAttachments: readCounts(attachmentCounts, attachments),
    }
  } catch {
    throw new Error('media-inventory-unavailable')
  } finally {
    await query('ROLLBACK').catch(() => {
      throw new Error('media-inventory-unavailable')
    })
  }
}

const maximumReferenceColumns = 100
const mediaTables = Object.values(images).map(([table]) => table)
const catalogSql = `${referencesSql} AND target.relname IN (${mediaTables.map(escapeLiteral).join(', ')})`

export const inventoryCatalogSql = `${catalogSql} ORDER BY media, "table", "column" LIMIT ${maximumReferenceColumns + 1}`

// A zero-row catalog for an entire product relation would also produce a zero unmatched count.
const requiredReferences = [
  ['platform_content_media', 'posts', 'hero_image_id'],
  ['clinic_media', 'clinics_rels', 'clinic_media_id'],
  ['doctor_media', 'doctors', 'profile_image_id'],
  ['user_profile_media', 'patients', 'profile_image_id'],
  ['clinic_gallery_media', 'clinic_gallery_entries', 'before_media_id'],
  ['clinic_gallery_media', 'clinic_gallery_entries', 'after_media_id'],
] as const

function asRow(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('incomplete-media-inventory')
  return value as Row
}

export function parseMediaInventory(value: unknown): MediaInventory {
  const row = asRow(value)
  if (row.schemaVersion !== 1 || typeof row.bucketPublic !== 'boolean') {
    throw new Error('unsupported-media-inventory-schema')
  }
  const imageValues = asRow(row.images)
  const imageInventory = {} as MediaInventory['images']
  for (const slice of imageSlices) {
    imageInventory[slice] = readCounts([...imageCounts, ...referenceCounts], asRow(imageValues[slice]))
  }
  return {
    schemaVersion: 1,
    bucketPublic: row.bucketPublic,
    images: imageInventory,
    clinicGallery: readCounts(galleryCounts, asRow(row.clinicGallery)),
    inquiryAttachments: readCounts(attachmentCounts, asRow(row.inquiryAttachments)),
  }
}

function parseReferences(value: unknown) {
  if (!Array.isArray(value) || value.length > maximumReferenceColumns)
    throw new Error('invalid-media-reference-catalog')
  const entries = value.map((entry: unknown) => {
    const { media, table, column } = asRow(entry)
    if (
      !mediaTables.some((name) => name === media) ||
      typeof table !== 'string' ||
      typeof column !== 'string' ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(table) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(column) ||
      typeof media !== 'string'
    ) {
      throw new Error('invalid-media-reference-catalog')
    }
    return { media, table, column }
  })
  const keys = new Set(entries.map(({ media, table, column }) => `${media}.${table}.${column}`))
  if (keys.size !== entries.length || requiredReferences.some((columns) => !keys.has(columns.join('.')))) {
    throw new Error('invalid-media-reference-catalog')
  }
  return entries
}

/** A single SELECT for the Supabase Management API read-only role. */
export function buildReadOnlyInventorySql(bucket: string, catalog: unknown): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(bucket)) throw new Error('invalid-media-inventory-bucket')
  const refs = parseReferences(catalog)
  const bucketLiteral = escapeLiteral(bucket)
  const tableNames = new Set([
    ...mediaTables.map((table) => `public.${table}`),
    ...refs.map(({ table }) => `public.${table}`),
    'public.clinic_gallery_entries',
    'public.clinics_rels',
    'public.clinics',
    'public.inquiry_attachments',
    'public.inquiry_messages',
    'public.inquiry_legal_holds',
    'public.inquiry_deletion_proofs',
    'storage.objects',
    'storage.buckets',
  ])
  const expected = refs
    .map(({ media, table, column }) => '(' + [media, table, column].map(escapeLiteral).join(', ') + ')')
    .join(', ')
  const imageRows = imageSlices
    .map((slice) => {
      const [table, prefix] = images[slice]
      const referenceQueries = refs
        .filter(({ media }) => media === table)
        .map((ref) => countReferencesSql(table, ref.table, ref.column))
        .join(' UNION ALL ')
      const files = imageInventorySql(table).replaceAll('$1', bucketLiteral).replaceAll('$2', escapeLiteral(prefix))
      return `${escapeLiteral(slice)}, (
      SELECT to_jsonb(files) || (
        SELECT jsonb_build_object('references', sum(refs."references"), 'unmatchedReferences', sum(refs."unmatchedReferences"))
        FROM (${referenceQueries}) refs
      ) FROM (${files}) files
    )`
    })
    .join(', ')
  return `WITH expected(media, "table", "column") AS (VALUES ${expected}), actual AS (${catalogSql})
    SELECT CASE WHEN current_user = 'supabase_read_only_user'
      AND EXISTS (SELECT 1 FROM storage.buckets WHERE id = ${bucketLiteral})
      AND NOT EXISTS ((SELECT * FROM expected EXCEPT SELECT * FROM actual) UNION ALL
        (SELECT * FROM actual EXCEPT SELECT * FROM expected))
      AND NOT EXISTS (
        SELECT 1 FROM unnest(ARRAY[${[...tableNames].map(escapeLiteral).join(', ')}]) relation(name)
        WHERE row_security_active(relation.name::regclass) OR NOT has_table_privilege(relation.name, 'SELECT')
      )
      THEN jsonb_build_object('schemaVersion', 1,
        'bucketPublic', (SELECT public FROM storage.buckets WHERE id = ${bucketLiteral}),
        'images', jsonb_build_object(${imageRows}),
        'clinicGallery', (SELECT to_jsonb(gallery) FROM (${galleryInventorySql}) gallery),
        'inquiryAttachments', (SELECT to_jsonb(attachments) FROM (${attachmentInventorySql.replaceAll('$1', bucketLiteral)}) attachments))
      END AS inventory`
}
