import { copyPreviewTarget } from '@/features/uiCopy/usage/registry'
import { blogArchiveLocaleFromPath } from '@/i18n/blogArchivePath'
import { createServerClient } from '@supabase/ssr'
import { type NextRequest, NextResponse } from 'next/server'

import { isPlatformUser } from '@/auth/utilities/supabaseAuthPolicy'
import { prepareSupabaseSessionUser } from '@/auth/utilities/sessionAuthentication'
import { approveHoldingStaff } from '@/auth/workspace/holding'
import { staffPasswordAllowed } from '@/auth/workspace/staffPolicy'
import { personalCopyPreviewRequest, PERSONAL_COPY_PREVIEW_HEADER } from '@/features/uiCopy/author/contract'
import { COPY_EDITOR_SHELL_ROOT, copyEditorBrowserMode, vercelCopyEditor } from '@/features/uiCopy/editorOrigins'
import {
  teamCopyReviewIdentity,
  TEAM_COPY_REVIEW_HEADER,
  TEAM_COPY_REVIEW_ROOT,
} from '@/features/uiCopy/review/contract'
import { packagedPublicErrors } from '@/features/uiCopy/packagedPublicErrors'
import { publicPageLocaleFromPath } from '@/i18n/publicNavigationPath'
import { isPreviewRuntime } from '@/features/runtimePolicy'
import {
  HOLDING_PLATFORM_VIEW,
  HOLDING_VIEW_REQUEST_HEADER,
  getLegacyTemporaryLandingLocation,
  isTemporaryLandingModeExemptPath,
  isTemporaryLandingIndexablePath,
  isTemporaryLandingPublicExemptPath,
  isTemporaryLandingPublicDiscoveryPath,
  temporaryLandingLocaleFromPath,
  TEMPORARY_LANDING_MODE_REQUEST_HEADER,
  PUBLIC_SITE_MODE_REQUEST_HEADER,
} from '@/features/temporaryLandingMode'
import { resolveHoldingMode, type PublicSiteMode } from '@/features/temporaryLandingMode/resolver'
import {
  SEARCH_INDEXING_REQUEST_HEADER,
  SEARCH_ROBOTS_HEADER,
  SEARCH_ROBOTS_HEADER_VALUE,
} from '@/features/searchIndexing'
import { CMS_TRANSLATION_SOURCE_HEADER } from '@/utilities/routing/cmsRedirectRequest'
import { requestCmsRedirect } from '@/utilities/routing/requestCmsRedirect'
import { isPublicStaticAssetPath } from '@/utilities/routing/publicStaticAssets'
import { parseCmsRedirectPath } from '@/utilities/content/cmsRedirectPaths'
import { logCrawlerRequest } from '@/features/publicDiscovery/crawlerMonitoring'
import { PUBLIC_DISCOVERY_SURFACE_PATHS } from '@/features/publicDiscovery/site'
import {
  FRONTEND_PATH_HEADER,
  FRONTEND_PREVIEW_LOCALE_HEADER,
  patientAuthFormLocaleFromPath,
  patientAuthLocaleFromPath,
  uiCopyLocaleFromPath,
  UI_COPY_LOCALE_HEADER,
} from '@/i18n/requestLocale'

const NON_PAGE_PATHS = new Set(['/next/exit-preview', '/next/preview'])
const PUBLIC_DISCOVERY_PATHS = new Set<string>(PUBLIC_DISCOVERY_SURFACE_PATHS)

const isPathFamily = (pathname: string, prefix: string): boolean =>
  pathname === prefix || pathname.startsWith(`${prefix}/`)

const shouldBypassProxy = (pathname: string): boolean => {
  const normalizedPath = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname

  if (isPathFamily(pathname, '/_next')) return true
  if (NON_PAGE_PATHS.has(normalizedPath)) return true
  if (isPublicStaticAssetPath(pathname)) return true
  return false
}

const getHoldingSession = async (request: NextRequest) => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey) return null

  try {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll() {},
      },
    })
    return await prepareSupabaseSessionUser(
      supabase.auth,
      undefined,
      (user, sessionId) => approveHoldingStaff(user, sessionId, request.headers),
      () => staffPasswordAllowed(undefined, request.headers),
    )
  } catch {
    return null
  }
}

const nextWithRequestHeaders = (request: NextRequest, headersToSet: Record<string, string | null>): NextResponse => {
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set(FRONTEND_PATH_HEADER, request.nextUrl.pathname)
  requestHeaders.delete(FRONTEND_PREVIEW_LOCALE_HEADER)
  const [previewLocale, ...otherLocales] = request.nextUrl.searchParams.getAll('locale')
  if ((previewLocale === 'de' || previewLocale === 'en') && otherLocales.length === 0) {
    requestHeaders.set(FRONTEND_PREVIEW_LOCALE_HEADER, previewLocale)
  }
  requestHeaders.delete(UI_COPY_LOCALE_HEADER)
  const uiCopyLocale = uiCopyLocaleFromPath(request.nextUrl.pathname, request.nextUrl.searchParams)
  if (uiCopyLocale) requestHeaders.set(UI_COPY_LOCALE_HEADER, uiCopyLocale)
  requestHeaders.delete(PUBLIC_SITE_MODE_REQUEST_HEADER)
  requestHeaders.delete(TEMPORARY_LANDING_MODE_REQUEST_HEADER)
  requestHeaders.delete(HOLDING_VIEW_REQUEST_HEADER)
  requestHeaders.delete(SEARCH_INDEXING_REQUEST_HEADER)
  requestHeaders.delete(CMS_TRANSLATION_SOURCE_HEADER)
  requestHeaders.delete(PERSONAL_COPY_PREVIEW_HEADER)
  requestHeaders.delete(TEAM_COPY_REVIEW_HEADER)
  Object.entries(headersToSet).forEach(([key, value]) => {
    if (value === null) {
      requestHeaders.delete(key)
      return
    }

    requestHeaders.set(key, value)
  })
  return NextResponse.next({ request: { headers: requestHeaders } })
}

const withSearchRobotsHeader = (response: NextResponse): NextResponse => {
  response.headers.set(SEARCH_ROBOTS_HEADER, SEARCH_ROBOTS_HEADER_VALUE)
  return response
}

const nextWithTemporaryLandingHeaders = (request: NextRequest, publicMode: PublicSiteMode = 'holding'): NextResponse =>
  nextWithRequestHeaders(request, {
    [HOLDING_VIEW_REQUEST_HEADER]: 'standalone',
    [PUBLIC_SITE_MODE_REQUEST_HEADER]: publicMode,
    [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: publicMode === 'holding' ? '1' : null,
    [SEARCH_INDEXING_REQUEST_HEADER]: isTemporaryLandingIndexablePath(request.nextUrl.pathname) ? null : 'noindex',
  })

const nextWithTemporaryLandingPublicHeaders = (
  request: NextRequest,
  publicMode: PublicSiteMode = 'holding',
  translationSource: string | null = null,
): NextResponse =>
  nextWithRequestHeaders(request, {
    [CMS_TRANSLATION_SOURCE_HEADER]: translationSource,
    [HOLDING_VIEW_REQUEST_HEADER]: 'public',
    [PUBLIC_SITE_MODE_REQUEST_HEADER]: publicMode,
    [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: publicMode === 'holding' ? '1' : null,
    [SEARCH_INDEXING_REQUEST_HEADER]: isTemporaryLandingIndexablePath(request.nextUrl.pathname) ? null : 'noindex',
  })

const nextWithPublicMode = (
  request: NextRequest,
  publicMode: PublicSiteMode,
  translationSource: string | null,
): NextResponse =>
  nextWithRequestHeaders(request, {
    [CMS_TRANSLATION_SOURCE_HEADER]: translationSource,
    [HOLDING_VIEW_REQUEST_HEADER]: publicMode === 'holding' ? HOLDING_PLATFORM_VIEW : null,
    [PUBLIC_SITE_MODE_REQUEST_HEADER]: publicMode,
    [TEMPORARY_LANDING_MODE_REQUEST_HEADER]: null,
  })

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl

  if (request.method === 'OPTIONS' && isPathFamily(pathname, '/api')) {
    return nextWithRequestHeaders(request, {})
  }

  if (shouldBypassProxy(pathname)) {
    return nextWithRequestHeaders(request, {})
  }

  if (isPathFamily(pathname, '/api')) return nextWithRequestHeaders(request, {})

  if (isPathFamily(pathname, COPY_EDITOR_SHELL_ROOT) && request.nextUrl.origin === vercelCopyEditor()?.websiteOrigin) {
    return nextWithRequestHeaders(request, {})
  }

  const previewDraft = personalCopyPreviewRequest(pathname)
  const teamPreview = isPathFamily(pathname, TEAM_COPY_REVIEW_ROOT)
  if (previewDraft || teamPreview) {
    const editor = previewDraft ? copyEditorBrowserMode() : null
    if (editor?.mode === 'same-origin' && request.nextUrl.origin !== editor.origin) {
      return withSearchRobotsHeader(
        new NextResponse(null, {
          status: 404,
          headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' },
        }),
      )
    }
    const segments = pathname.split('/').filter(Boolean)
    const identity = segments.slice(1, 3).join('/')
    const teamReview = teamPreview && teamCopyReviewIdentity(identity) ? identity : null
    const response = nextWithRequestHeaders(request, {
      [PERSONAL_COPY_PREVIEW_HEADER]: previewDraft?.identity ?? null,
      [TEAM_COPY_REVIEW_HEADER]: teamReview,
      [PUBLIC_SITE_MODE_REQUEST_HEADER]: 'full',
      [UI_COPY_LOCALE_HEADER]: copyPreviewTarget(previewDraft?.page ?? segments.slice(3))?.locale ?? 'de',
      [SEARCH_INDEXING_REQUEST_HEADER]: 'noindex',
    })
    response.headers.set('Cache-Control', 'private, no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.headers.set('Content-Security-Policy', `frame-ancestors ${editor?.origin ?? "'none'"}; form-action 'none'`)
    return withSearchRobotsHeader(response)
  }

  logCrawlerRequest(request)

  const previewDeployment = isPreviewRuntime()
  const discovery =
    PUBLIC_DISCOVERY_PATHS.has(pathname) ||
    isTemporaryLandingPublicDiscoveryPath(pathname) ||
    pathname.endsWith('-sitemap.xml')
  let session: ReturnType<typeof getHoldingSession> | undefined
  const getSession = () => (session ??= getHoldingSession(request))
  const getVerifiedUser = async () => (await getSession())?.user ?? null
  const holdingMode = (
    await resolveHoldingMode(request.nextUrl, process.env, discovery ? undefined : request.headers, getVerifiedUser)
  ).mode
  const privateResponse = (response: NextResponse): NextResponse => {
    if (!discovery) response.headers.set('Cache-Control', 'private, no-store')
    return response
  }

  const holdingSession = holdingMode === 'holding' && !discovery ? await getSession() : null
  const patientLocale =
    holdingMode === 'holding' ? patientAuthLocaleFromPath(pathname, request.nextUrl.searchParams) : null
  const needsPlatformAccess = patientLocale
    ? patientAuthFormLocaleFromPath(pathname) !== null
    : !isTemporaryLandingModeExemptPath(pathname) || isTemporaryLandingPublicExemptPath(pathname)
  const viewer =
    needsPlatformAccess && holdingSession?.confirmWorkspace
      ? await holdingSession.confirmWorkspace().catch(() => null)
      : holdingSession
  const platformUser = isPlatformUser(viewer?.user ?? null)

  if (holdingMode === 'holding' && temporaryLandingLocaleFromPath(pathname) && !platformUser) {
    const legacyLocation =
      request.method === 'GET' || request.method === 'HEAD' ? getLegacyTemporaryLandingLocation(request.nextUrl) : null
    const response = legacyLocation
      ? NextResponse.redirect(new URL(legacyLocation, request.url), 307)
      : nextWithTemporaryLandingHeaders(request, holdingMode)
    return privateResponse(previewDeployment ? withSearchRobotsHeader(response) : response)
  }

  let translationSource: string | null = null
  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    !request.cookies.has('__prerender_bypass') &&
    !discovery &&
    (holdingMode === 'full' || isTemporaryLandingIndexablePath(pathname))
  ) {
    const source = parseCmsRedirectPath(pathname)
    if (source) {
      const result = await requestCmsRedirect(request, source, holdingMode === 'holding')
      if (result?.status === 200) {
        translationSource = result.path
      } else if (result) {
        const response = NextResponse.redirect(new URL(result.path, request.url), result.status)
        return privateResponse(previewDeployment ? withSearchRobotsHeader(response) : response)
      }
    }
  }

  if (holdingMode === 'full') {
    const response = nextWithPublicMode(request, holdingMode, translationSource)
    return privateResponse(previewDeployment || translationSource ? withSearchRobotsHeader(response) : response)
  }

  if (holdingMode === 'holding' && !platformUser) {
    if (isTemporaryLandingPublicExemptPath(pathname)) {
      if (isTemporaryLandingIndexablePath(pathname)) {
        const response = nextWithTemporaryLandingPublicHeaders(request, holdingMode, translationSource)
        return privateResponse(previewDeployment || translationSource ? withSearchRobotsHeader(response) : response)
      }

      const response =
        blogArchiveLocaleFromPath(pathname) === 'en'
          ? nextWithTemporaryLandingPublicHeaders(request, holdingMode)
          : nextWithTemporaryLandingHeaders(request, holdingMode)
      return privateResponse(withSearchRobotsHeader(response))
    }

    if (isTemporaryLandingModeExemptPath(pathname) || patientLocale === 'en') {
      return privateResponse(withSearchRobotsHeader(nextWithTemporaryLandingHeaders(request, holdingMode)))
    }

    const locale = publicPageLocaleFromPath(pathname)
    const response = new NextResponse(packagedPublicErrors(locale)('notFound'), {
      status: 404,
      headers: { 'Content-Language': locale },
    })
    return privateResponse(withSearchRobotsHeader(response))
  }

  return privateResponse(withSearchRobotsHeader(nextWithPublicMode(request, holdingMode, translationSource)))
}

export const config = {
  matcher: ['/api/:path*', '/((?!api(?:/|$)|_next/static|_next/image|_next/data).*)'],
}
