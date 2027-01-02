type RunVitest = (args: string[], env?: NodeJS.ProcessEnv) => number

type IntegrationSelection = {
  mode: string
  files: string[]
}

export function discoverIntegrationSelection(files: string[]): IntegrationSelection

export function runIntegrationCoverage(options: {
  run?: RunVitest
  reportsDirectory: string
  selection?: IntegrationSelection
  shard?: { index: number; count: number }
  shardArtifactsDirectory?: string
  sourceRevision?: string
}): Promise<number>

export function runIntegrationTests(files?: string[]): Promise<number>

export function mergeIntegrationShards(options?: {
  reportsDirectory?: string
  coverageDirectory?: string
  count?: number
  sourceRevision?: string
  run?: RunVitest
}): Promise<number>
