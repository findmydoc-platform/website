module.exports = {
  forbidden: [
    {
      name: 'no-ui-to-payload-types',
      severity: 'error',
      comment: 'Map Payload data in a route or block adapter. Use UI props in components and stories.',
      from: {
        path: '^src/components/',
      },
      to: {
        path: '^src/payload-types(?:\\.ts)?$',
      },
    },
    {
      name: 'atoms-must-not-import-upper-layers',
      severity: 'error',
      comment: 'Keep atoms independent of higher layers. Move composition to a molecule and pass props to the atom.',
      from: {
        path: '^src/components/atoms/',
      },
      to: {
        path: '^src/components/(molecules|organisms|templates|pages)/',
      },
    },
    {
      name: 'molecules-must-not-import-upper-layers',
      severity: 'error',
      comment: 'Move composition to an organism. Define the props the molecule needs in the molecule itself.',
      from: {
        path: '^src/components/molecules/',
      },
      to: {
        path: '^src/components/(organisms|templates|pages)/',
      },
    },
    {
      name: 'posthog-boundary',
      severity: 'error',
      comment:
        'Import PostHog values and types from @/posthog/api on the server or @/posthog/client-api in the browser.',
      from: {
        path: '^src/(?!posthog/)',
      },
      to: {
        path: '^src/posthog/(?!api\\.ts$|client-api\\.ts$)',
      },
    },
  ],
  options: {
    tsPreCompilationDeps: true,
    skipAnalysisNotInRules: true,
    doNotFollow: {
      path: 'node_modules',
    },
    includeOnly: '^src',
    exclude: {
      path: '^(src/migrations|src/app/\\(frontend\\)/fonts)',
    },
    enhancedResolveOptions: {
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'],
    },
    tsConfig: {
      fileName: './tsconfig.json',
    },
  },
}
