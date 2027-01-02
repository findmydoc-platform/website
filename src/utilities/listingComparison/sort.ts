import type { ListingCardData } from '@/components/organisms/Listing'

export type SortOption = 'rank' | 'price-asc' | 'price-desc' | 'rating-desc' | 'name-asc'

export function sortListingComparison(list: ListingCardData[], sortBy: SortOption): ListingCardData[] {
  const sorted = [...list]

  switch (sortBy) {
    case 'rank':
      return sorted

    case 'price-asc':
      return sorted.sort((a, b) => {
        const priceA = a.priceFrom?.value ?? Infinity
        const priceB = b.priceFrom?.value ?? Infinity
        return priceA - priceB
      })

    case 'price-desc':
      return sorted.sort((a, b) => {
        const priceA = a.priceFrom?.value ?? -Infinity
        const priceB = b.priceFrom?.value ?? -Infinity
        return priceB - priceA
      })

    case 'rating-desc':
      return sorted.sort((a, b) => {
        const ratingA = a.rating?.value ?? 0
        const ratingB = b.rating?.value ?? 0
        return ratingB - ratingA
      })

    case 'name-asc':
      return sorted.sort((a, b) => a.name.localeCompare(b.name))

    default:
      return sorted
  }
}

export const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: 'rank', label: 'Best match' },
  { value: 'price-asc', label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
  { value: 'rating-desc', label: 'Highest rated' },
  { value: 'name-asc', label: 'Name: A-Z' },
]
