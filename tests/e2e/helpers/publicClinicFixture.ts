import { execFileSync } from 'node:child_process'

export function runPublicClinicFixture(args: string[]) {
  return execFileSync('pnpm', ['exec', 'tsx', 'scripts/public-e2e-clinic-fixture.ts', ...args], {
    cwd: process.cwd(),
    env: process.env,
    encoding: 'utf8',
  })
}
