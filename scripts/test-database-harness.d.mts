export type TemplateKind = 'empty' | 'baseline'

type DatabaseConfig = {
  adminConnectionString: string
  connectionString: string
  isLocalTarget: boolean
  targetDatabaseName: string
  templateDatabaseNames: Record<TemplateKind, string>
}

type ServiceOptions = {
  includeDatabase?: boolean
  includeStorage?: boolean
}

export const TEMPLATE_KINDS: TemplateKind[]
export function resolveTemplateKind(templateKind: TemplateKind | undefined | null): TemplateKind
export function deriveTemplateDatabaseName(
  targetDatabaseName: string,
  templateKind: TemplateKind | undefined | null,
): string
export function deriveDatabaseConfig(connectionString?: string, options?: { allowRemote?: boolean }): DatabaseConfig
export function resolveRequiredTemplateKinds(templateKind: TemplateKind | undefined | null): TemplateKind[]
export function getTemplateFingerprintInputPaths(templateKind: TemplateKind | undefined | null): string[]
export function computeTestDatabaseFingerprint(options?: { rootDir?: string; templateKind?: TemplateKind }): string
export function isTemplateMetadataCurrent(
  metadata: unknown,
  expected: { fingerprint: string; templateKind: TemplateKind },
): boolean
export function isLocalTestS3Endpoint(endpoint?: string): boolean
export function getTestServiceStartupCommand(options?: ServiceOptions): string
export function getTestServiceTeardownCommands(options?: ServiceOptions): string[]
export function setupTestDatabase(options?: {
  templateKind?: TemplateKind
  seedBaseline?: (connectionString: string) => Promise<void>
}): Promise<void>
export function teardownTestDatabase(options?: { strict?: boolean }): Promise<void>
export function integrationBaselineDatabaseConfig(): DatabaseConfig
export function assertIntegrationBaseline(): Promise<void>
export function restoreIntegrationBaseline(): Promise<void>
