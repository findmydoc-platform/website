import boundaries from './.dependency-cruiser.cjs'

export default {
  forbidden: [
    {
      name: 'no-circular-in-components',
      severity: 'error',
      comment: 'Break the runtime cycle by moving shared code into a module both components can import.',
      from: {
        path: '^src/components/',
      },
      to: {
        circular: true,
      },
    },
  ],
  options: {
    ...boundaries.options,
    tsPreCompilationDeps: false,
  },
}
