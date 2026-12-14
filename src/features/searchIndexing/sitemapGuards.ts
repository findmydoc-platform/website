import { resolvePublicDiscoveryAccessForRequest } from '@/features/publicDiscovery/access'
import type { SearchIndexingEnvInput } from './index'

export const resolveSitemapIndexingAccessForRequest = (request: Request, env: SearchIndexingEnvInput = process.env) =>
  resolvePublicDiscoveryAccessForRequest(request, env)
