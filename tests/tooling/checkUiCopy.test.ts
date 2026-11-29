import { relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkCopyReferences } from '../../scripts/check-ui-copy.mjs'

const shared = { page: { heading: 'Heading', label: 'Label', redundant: 'Redundant' } }

function scan(files: Record<string, string>, targets = Object.keys(files), de: Record<string, unknown> = shared) {
  return checkCopyReferences({
    paths: Object.keys(files).map((file) => resolve(file)),
    readSource: (file: string) => files[relative(process.cwd(), file)],
    catalogs: { de, en: shared },
    targets: targets.map((file) => resolve(file)),
  })
}

describe('UI copy reference check', () => {
  it('follows imported translator factories, rebased catalog branches, and lexical bindings', () => {
    const result = scan({
      'src/copy.ts': `
        import de from '@findmydoc-platform/ui-copy/de.json'
        import { createTranslator } from 'next-intl'
        const forLocale = (locale: string) =>
          createTranslator({ locale, messages: { local: de.page }, namespace: 'local' })
        const translators = { de: forLocale('de'), en: forLocale('en') }
        export const getCopy = (locale: string) => translators[locale]
      `,
      'src/page.tsx': `
        import { getCopy as internationalize } from '@/copy'
        const t = internationalize('de')
        t.rich('heading')
        t('lable')
        function unrelated(t: (key: string) => string) { return t('anything') }
      `,
    })
    expect(result.unknown).toEqual(['src/page.tsx:5:9 page.lable'])
    expect(result.dynamic).toEqual([])
    expect(result.unused).toEqual(['page.label', 'page.redundant'])
  })

  it('resolves awaited tuple bindings and finite key choices, and reports a computed key separately', () => {
    const result = scan({
      'src/page.ts': `
        import * as intl from 'next-intl/server'
        async function page(flag: boolean, key: string) {
          const [t] = await Promise.all([intl.getTranslations({ namespace: 'page' })])
          t(flag ? 'heading' : 'label')
          t(key)
        }
      `,
    })
    expect(result.unknown).toEqual([])
    expect(result.dynamic).toEqual(['src/page.ts:6:11 t(key)'])
    expect(result.unused).toEqual(['page.redundant'])
  })

  it('checks staged targets independently and requires known keys in both languages', () => {
    const result = scan(
      {
        'src/staged.ts': `
          import en from '@findmydoc-platform/ui-copy/en.json'
          const { heading: title } = en.page
          export { title }
        `,
        'src/other.ts': `
          import en from '@findmydoc-platform/ui-copy/en.json'
          export const label = en.page.typo
        `,
      },
      ['src/staged.ts'],
      { page: { label: 'Label', redundant: 'Redundant' } },
    )
    expect(result.unknown).toEqual(['src/staged.ts:3:19 page.heading'])
  })
})
