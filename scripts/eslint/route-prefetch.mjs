export const routePrefetchOwner = 'src/components/molecules/Link/NavigationLink.tsx'

export const routePrefetchRestrictions = [
  {
    selector: [
      ':matches(ImportDeclaration, ExportAllDeclaration, ExportNamedDeclaration, ImportExpression)[source.value="next/link"]',
      'CallExpression[callee.name="require"][arguments.0.value="next/link"]',
    ].join(', '),
    message: 'Import NavigationLink from @/components/molecules/Link/NavigationLink for Next.js navigation.',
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
