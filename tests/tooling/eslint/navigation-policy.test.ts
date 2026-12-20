import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'

import { routePrefetchOwner } from '../../../scripts/eslint/route-prefetch.mjs'

const eslint = new ESLint()

describe('route prefetch policy', () => {
  it.each([
    ["export { default as Link } from 'next/link'", 'Import NavigationLink'],
    ["import Link from 'next/link'; export const ClinicLink = Link", 'Import NavigationLink'],
    ["export const loadLink = () => import('next/link')", 'Import NavigationLink'],
    [
      "export const warm = (router: { prefetch: (href: string) => void }) => router.prefetch('/posts')",
      'Use an approved',
    ],
    [
      "export const warm = (router: { prefetch: (href: string) => void }) => router['prefetch']('/posts')",
      'Use an approved',
    ],
    [
      "export function warm({ prefetch: prepare }: { prefetch: (href: string) => void }) { prepare('/posts') }",
      'Use an approved',
    ],
  ])('rejects unapproved Next.js prefetch paths', async (source, message) => {
    const [result] = await eslint.lintText(source, { filePath: 'src/features/prefetch-policy-example.tsx' })

    expect(result?.messages).toEqual(
      expect.arrayContaining([expect.objectContaining({ severity: 2, message: expect.stringContaining(message) })]),
    )
  })

  it('accepts links through the normal application boundary', async () => {
    const [result] = await eslint.lintText(
      "import Link from '@/components/molecules/Link/NavigationLink'; export const ClinicLink = Link",
      { filePath: 'src/features/prefetch-policy-example.tsx' },
    )

    expect(result?.errorCount).toBe(0)
  })

  it('lets the route prefetch owner import the framework link', async () => {
    const [result] = await eslint.lintFiles(routePrefetchOwner)

    expect(result?.errorCount).toBe(0)
  })
})
