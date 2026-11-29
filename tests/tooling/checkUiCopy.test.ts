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

  it('checks shared keys through configured aliases and chained barrel exports in full and staged scans', () => {
    const files = {
      'src/copy/index.ts': `export * from './barrel.js'`,
      'src/copy/barrel.ts': `export { translator as getCopy } from './implementation'`,
      'src/copy/implementation.ts': `
        import { getTranslations } from 'next-intl/server'
        const translator = () => getTranslations('page')
        export { translator }
      `,
      'src/product.ts': `
        import { getCopy } from 'src/copy'
        const t = await getCopy()
        t('heading')
        t('haeding')
      `,
    }
    for (const targets of [Object.keys(files), ['src/product.ts']]) {
      const result = scan(files, targets)
      expect(result.unknown).toEqual(['src/product.ts:5:9 page.haeding'])
      expect(result.dynamic).toEqual([])
      expect(result.unused).toEqual(['page.label', 'page.redundant'])
    }
  })

  it('checks a translator accessed through a namespace re-export', () => {
    const files = {
      'src/copy.ts': `export * as copy from './implementation'`,
      'src/implementation.ts': `
        import { getTranslations } from 'next-intl/server'
        export const getCopy = () => getTranslations('page')
      `,
      'src/product.ts': `
        import { copy } from '@/copy'
        const t = await copy.getCopy()
        t('heading')
        t('haeding')
      `,
    }
    for (const targets of [Object.keys(files), ['src/product.ts']]) {
      const result = scan(files, targets)
      expect(result.unknown).toEqual(['src/product.ts:5:9 page.haeding'])
      expect(result.unused).toEqual(['page.label', 'page.redundant'])
    }
  })

  it.each([true, false])('resolves export-star diamonds only with the same binding (%s)', (sameBinding) => {
    const files = {
      'src/copy.ts': `export * from './left'; export * from './right'`,
      'src/left.ts': `export { first as getCopy } from './implementation'`,
      'src/right.ts': `
        import { ${sameBinding ? 'first' : 'second'} as getCopy } from './implementation'
        export { getCopy }
      `,
      'src/implementation.ts': `
        import { getTranslations } from 'next-intl/server'
        export const first = () => getTranslations('page')
        export const second = () => getTranslations('page')
      `,
      'src/product.ts': `
        import { getCopy } from '@/copy'
        const t = await getCopy()
        t('heading')
        t('haeding')
      `,
    }
    for (const targets of [Object.keys(files), ['src/product.ts']]) {
      const result = scan(files, targets)
      expect(result.unknown).toEqual(sameBinding ? ['src/product.ts:5:9 page.haeding'] : [])
      expect(result.unused).toEqual(
        sameBinding ? ['page.label', 'page.redundant'] : ['page.heading', 'page.label', 'page.redundant'],
      )
    }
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

  it('reports test and story references separately from production while checking all targets for typos', () => {
    const result = scan({
      'src/example.ts': `
        import en from '@findmydoc-platform/ui-copy/en.json'
        export const title = en.page.heading
      `,
      'src/example.stories.tsx': `
        import en from '@findmydoc-platform/ui-copy/en.json'
        export const label = en.page.label
        export const typo = en.page.storyTypo
      `,
      'tests/tooling/example.test.ts': `
        import en from '@findmydoc-platform/ui-copy/en.json'
        export const heading = en.page.heading
      `,
      'src/stories/example.ts': `
        import en from '@findmydoc-platform/ui-copy/en.json'
        export const label = en.page.label
      `,
    })
    expect(result.unknown).toEqual(['src/example.stories.tsx:4:29 page.storyTypo'])
    expect(result.nonProductionOnly).toEqual(['page.label'])
    expect(result.unused).toEqual(['page.redundant'])
  })

  it('resolves template keys stored in const aliases and leaves mutable keys dynamic', () => {
    const result = scan({
      'src/page.ts': `
        import { getTranslations } from 'next-intl/server'
        const t = await getTranslations()
        const base = 'page'
        const correct = \`\${base}.heading\`
        const typo = \`\${base}.headding\`
        const alias = typo as const
        let mutable = 'page.label'
        t(correct)
        t(alias)
        t(mutable)
        function guarded(input: string | undefined) {
          const candidate = input ? input : 'outsideThisBranch'
          if (candidate !== 'outsideThisBranch') t(\`page.\${candidate}\`)
        }
      `,
    })
    expect(result.unknown).toEqual(['src/page.ts:10:9 page.headding'])
    expect(result.dynamic).toEqual(['src/page.ts:11:9 t(mutable)', 'src/page.ts:14:50 t(`page.${candidate}`)'])
    expect(result.unused).toEqual(['page.label', 'page.redundant'])
  })

  it('resolves spread options and catalogs with JavaScript property precedence', () => {
    const result = scan({
      'src/page.ts': `
        import en from '@findmydoc-platform/ui-copy/en.json'
        import { createTranslator } from 'next-intl'
        import { getTranslations } from 'next-intl/server'
        const options = { namespace: 'page' }
        const t = await getTranslations({ namespace: 'overridden', ...options })
        const client = createTranslator({ ...options, messages: { ...en }, locale: 'en' })
        t('label')
        t('labelTypo')
        client('heading')
        client('headingTypo')
      `,
    })
    expect(result.unknown).toEqual(['src/page.ts:11:9 page.headingTypo', 'src/page.ts:9:9 page.labelTypo'])
    expect(result.dynamic).toEqual([])
  })

  it('scopes catalog diagnostics to shared branches when local messages coexist', () => {
    const result = scan({
      'src/page.ts': `
        import en from '@findmydoc-platform/ui-copy/en.json'
        import { createTranslator } from 'next-intl'
        const messages = { mixed: { shared: en.page, local: { title: 'Local title' } } }
        const t = createTranslator({ messages, namespace: 'mixed', locale: 'en' })
        t('shared.heading')
        t('shared.labelTypo')
        t('local.title')
        t('local.unlisted')
        const local = createTranslator({ messages, namespace: 'mixed.local', locale: 'en' })
        local('title')
        local('unlisted')
      `,
    })
    expect(result.unknown).toEqual(['src/page.ts:7:9 page.labelTypo'])
    expect(result.dynamic).toEqual([])
    expect(result.unused).toEqual(['page.label', 'page.redundant'])
  })

  it('reports a statically wrong namespace even when the translator is unused', () => {
    const result = scan({
      'src/page.ts': `
        import { getTranslations } from 'next-intl/server'
        const prefix = 'pagg'
        const options = { namespace: \`\${prefix}e\` }
        await getTranslations({ ...options })
        await getTranslations('page.heading')
      `,
    })
    expect(result.unknown).toEqual(['src/page.ts:5:15 pagge', 'src/page.ts:6:15 page.heading'])
    expect(result.dynamic).toEqual([])
  })

  it('follows a destructured translator typed as an imported factory return in full and staged scans', () => {
    const files = {
      'src/copy.ts': `
        import { getTranslations } from 'next-intl/server'
        export const getCopy = () => getTranslations('page')
      `,
      'src/page.tsx': `
        import type { getCopy } from '@/copy'
        type Translator = ReturnType<typeof getCopy>
        function list({ translate: t }: { translate: Translator }) {
          t('heading')
          t('headding')
        }
      `,
    }
    for (const targets of [Object.keys(files), ['src/page.tsx']]) {
      const result = scan(files, targets)
      expect(result.unknown).toEqual(['src/page.tsx:6:11 page.headding'])
      expect(result.dynamic).toEqual([])
      expect(result.unused).toEqual(['page.label', 'page.redundant'])
    }
  })
})
