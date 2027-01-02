export const routePrefetchOwner = 'src/components/molecules/Link/NavigationLink.tsx'

function nextNavigationImportSelector(entry) {
  const modulePath = String.raw`/^next\u002F(?:dist\u002Fclient\u002F(?:app-dir\u002F)?)?${entry}(?:[.]js)?$/`

  return [
    `:matches(ImportDeclaration, ExportAllDeclaration, ExportNamedDeclaration, ImportExpression)[source.value=${modulePath}]`,
    `ImportExpression[source.expressions.length=0][source.quasis.0.value.cooked=${modulePath}]`,
    `CallExpression[callee.name="require"][arguments.0.value=${modulePath}]`,
    `CallExpression[callee.name="require"][arguments.0.expressions.length=0][arguments.0.quasis.0.value.cooked=${modulePath}]`,
  ].join(', ')
}

export const frameworkLinkRestriction = {
  selector: nextNavigationImportSelector('link'),
  message: 'Import NavigationLink from @/components/molecules/Link/NavigationLink for Next.js navigation.',
}

export const routePrefetchRestrictions = [
  {
    selector: nextNavigationImportSelector('form'),
    message: 'Use a native form. Next.js Form automatically prefetches string action URLs.',
  },
  {
    selector: [
      'MemberExpression[computed=false][property.name="prefetch"]',
      'MemberExpression[computed=true][property.value="prefetch"]',
      'ObjectPattern > Property[key.name="prefetch"]',
      'ObjectPattern > Property[key.value="prefetch"]',
    ].join(', '),
    message: 'Use an approved NavigationLink opt-in for route prefetching.',
  },
]
