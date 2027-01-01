import type { Payload } from 'payload'

import { getTaxonomyDisplayName } from '@/features/listingComparison/taxonomy'
import { LISTING_COMPARISON_PATHS } from '@/i18n/listingComparisonPath'
import type { ContentLocale } from '@/utilities/contentLocalization'

import { resolveMediaImage, type ResolvedMediaImage } from '@/utilities/media/resolveMediaImage'

const LANDING_SPECIALTY_PLACEHOLDER_SRC = '/images/placeholders/clinic-placeholder.webp'
const LANDING_SPECIALTY_PLACEHOLDER_ALT = 'Medical specialty placeholder image'

const EXCLUDED_LEVEL3_NAMES = new Set([
  'all-on-4',
  'all-on-6',
  'all-on-4 / all-on-6',
  'all-on-4/all-on-6',
  'eyebrow transplant',
  'beard transplant',
  'eyelid surgery',
  'cataract surgery',
  'hollywood smile',
])

type MedicalSpecialtyRecord = {
  id: number
  name: string
  displayName?: unknown
  description?: string | null
  featureImage?: unknown
  parentSpecialty?: unknown
}

type LandingCategoryMedia = Parameters<typeof resolveMediaImage>[0]

export type LandingMedicalSpecialtyCategory = {
  label: string
  value: string
}

export type LandingMedicalSpecialtyItem = {
  id: string
  title: string
  subtitle?: string | null
  categories: string[]
  href: string
  image: ResolvedMediaImage
}

export type LandingMedicalSpecialtyCategoriesData = {
  categories: LandingMedicalSpecialtyCategory[]
  items: LandingMedicalSpecialtyItem[]
  featuredIds: string[]
}

function extractRelationId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  if (value && typeof value === 'object' && 'id' in value) {
    return extractRelationId((value as { id?: unknown }).id)
  }

  return null
}

function normalizeName(value: string): string {
  return value.trim().toLocaleLowerCase('en-US')
}

function isExcludedLevel3Name(name: string): boolean {
  return EXCLUDED_LEVEL3_NAMES.has(normalizeName(name))
}

function byName<T extends { name: string }>(left: T, right: T): number {
  return left.name.localeCompare(right.name, 'en', { sensitivity: 'base' })
}

function buildRoundRobinFeaturedIds(
  items: LandingMedicalSpecialtyItem[],
  categories: LandingMedicalSpecialtyCategory[],
  limit: number,
): string[] {
  if (limit <= 0 || items.length === 0) return []

  const queues = new Map<string, LandingMedicalSpecialtyItem[]>()
  for (const category of categories) {
    queues.set(category.value, [])
  }

  for (const item of items) {
    for (const categoryId of item.categories) {
      const queue = queues.get(categoryId)
      if (queue) {
        queue.push(item)
      }
    }
  }

  const featuredIds: string[] = []
  while (featuredIds.length < limit) {
    let addedInPass = false

    for (const category of categories) {
      const queue = queues.get(category.value)
      const next = queue?.shift()
      if (!next) continue

      featuredIds.push(next.id)
      addedInPass = true

      if (featuredIds.length >= limit) {
        break
      }
    }

    if (!addedInPass) {
      break
    }
  }

  return featuredIds
}

function getLandingHierarchy(specialties: MedicalSpecialtyRecord[]) {
  const filtered = specialties.filter((specialty) => !isExcludedLevel3Name(specialty.name))
  const parents = filtered.filter((specialty) => extractRelationId(specialty.parentSpecialty) === null).sort(byName)
  const parentIds = new Set(parents.map(({ id }) => id))
  const cards = filtered.flatMap((specialty) => {
    const parentId = extractRelationId(specialty.parentSpecialty)
    if (parentId === null || !parentIds.has(parentId)) return []
    return [{ ...specialty, parentId }]
  })

  return { parents, cards }
}

function buildLandingCategories(
  { parents, cards }: ReturnType<typeof getLandingHierarchy>,
  locale?: ContentLocale,
): LandingMedicalSpecialtyCategoriesData {
  const displayName = (specialty: MedicalSpecialtyRecord) =>
    locale ? getTaxonomyDisplayName(specialty, locale) : specialty.name
  const comparisonPath = LISTING_COMPARISON_PATHS[locale ?? 'de']
  const sortLocale = locale ?? 'en'
  const items: LandingMedicalSpecialtyItem[] = cards
    .map((specialty) => {
      const mediaAlt = locale ? '' : `${specialty.name} category image`
      const media =
        specialty.featureImage && typeof specialty.featureImage === 'object'
          ? (specialty.featureImage as LandingCategoryMedia)
          : null
      const image = resolveMediaImage(media, {
        fallbackAlt: mediaAlt,
        usage: 'landingCategory',
      }) ?? {
        src: LANDING_SPECIALTY_PLACEHOLDER_SRC,
        alt: LANDING_SPECIALTY_PLACEHOLDER_ALT,
        sizes: '(min-width: 1024px) 45vw, (min-width: 768px) 50vw, 100vw',
        quality: 85,
      }

      return {
        id: String(specialty.id),
        title: displayName(specialty),
        subtitle: locale ? null : (specialty.description ?? null),
        categories: [String(specialty.parentId)],
        href: `${comparisonPath}?specialty=${encodeURIComponent(String(specialty.id))}`,
        image: locale ? { ...image, alt: '' } : image,
      }
    })
    .sort((left, right) => left.title.localeCompare(right.title, sortLocale, { sensitivity: 'base' }))

  const categories = parents
    .filter((specialty) => items.some((item) => item.categories.includes(String(specialty.id))))
    .map((specialty) => ({
      label: displayName(specialty),
      value: String(specialty.id),
    }))

  const categoryLabelByValue = new Map(categories.map((category) => [category.value, category.label]))
  items.sort((left, right) => {
    const leftCategoryLabel = categoryLabelByValue.get(left.categories[0] ?? '') ?? ''
    const rightCategoryLabel = categoryLabelByValue.get(right.categories[0] ?? '') ?? ''
    const categoryOrder = leftCategoryLabel.localeCompare(rightCategoryLabel, sortLocale, { sensitivity: 'base' })
    if (categoryOrder !== 0) return categoryOrder
    return left.title.localeCompare(right.title, sortLocale, { sensitivity: 'base' })
  })

  const featuredIds = buildRoundRobinFeaturedIds(items, categories, 4)

  return {
    categories,
    items,
    featuredIds,
  }
}

export function mapMedicalSpecialtiesToLandingCategories(
  specialties: MedicalSpecialtyRecord[],
  locale?: ContentLocale,
): LandingMedicalSpecialtyCategoriesData {
  return buildLandingCategories(getLandingHierarchy(specialties), locale)
}

export async function getLandingMedicalSpecialtyCategories(
  payload: Payload,
  locale?: ContentLocale,
): Promise<LandingMedicalSpecialtyCategoriesData> {
  const specialtiesResult = await payload.find({
    collection: 'medical-specialties',
    ...(locale ? { locale, fallbackLocale: false } : {}),
    depth: 0,
    joins: false,
    limit: 1000,
    pagination: false,
    overrideAccess: false,
    sort: 'name',
    select: {
      id: true,
      name: true,
      ...(locale ? { displayName: true } : { description: true }),
      featureImage: true,
      parentSpecialty: true,
    },
  })

  const hierarchy = getLandingHierarchy(specialtiesResult.docs)
  const imageIds = [
    ...new Set(hierarchy.cards.map((card) => extractRelationId(card.featureImage)).filter((id) => id !== null)),
  ]
  if (imageIds.length) {
    const images = await payload.find({
      collection: 'platformContentMedia',
      ...(locale ? { locale, fallbackLocale: false } : {}),
      depth: 0,
      disableErrors: true,
      limit: imageIds.length,
      pagination: false,
      overrideAccess: false,
      where: { id: { in: imageIds } },
      select: {
        alt: true,
        localizedAlt: true,
        filename: true,
        prefix: true,
        url: true,
        updatedAt: true,
        width: true,
        height: true,
        focalX: true,
        focalY: true,
        sizes: true,
      },
    })
    const imagesById = new Map(images.docs.map((image) => [image.id, image]))
    for (const card of hierarchy.cards) {
      const id = extractRelationId(card.featureImage)
      if (id !== null) card.featureImage = imagesById.get(id)
    }
  }

  return buildLandingCategories(hierarchy, locale)
}
