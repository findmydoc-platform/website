import { describe, it, expect, afterEach, vi } from 'vitest'
import { getServerSideURL, getClientSideURL } from '@/utilities/getURL'

describe('getURL utilities', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  describe('getServerSideURL', () => {
    it('should return Vercel production URL when NEXT_PUBLIC_SERVER_URL is not set', () => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', '')
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'my-vercel-app.vercel.app')
      expect(getServerSideURL()).toBe('https://my-vercel-app.vercel.app')
    })

    it('should return localhost fallback when no environment variables are set', () => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', '')
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '')
      expect(getServerSideURL()).toBe('http://localhost:3000')
    })

    it('should prioritize NEXT_PUBLIC_SERVER_URL over Vercel URL', () => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://custom-domain.com')
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'my-vercel-app.vercel.app')
      expect(getServerSideURL()).toBe('https://custom-domain.com')
    })

    it('should treat whitespace-only NEXT_PUBLIC_SERVER_URL as unset', () => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', '   ')
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'example.vercel.app')
      expect(getServerSideURL()).toBe('https://example.vercel.app')
    })

    it('should avoid duplicating protocol for Vercel production URL', () => {
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', '')
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'https://example.vercel.app')
      expect(getServerSideURL()).toBe('https://example.vercel.app')
    })
  })

  describe('getClientSideURL', () => {
    it('should return fallback to Vercel URL when not in browser environment', () => {
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'my-app.vercel.app')
      expect(getClientSideURL()).toBe('https://my-app.vercel.app')
    })

    it('should return empty string when no fallbacks available', () => {
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', '')
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', '')
      expect(getClientSideURL()).toBe('')
    })

    it('should handle environment variables correctly', () => {
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'vercel-app.vercel.app')
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', 'https://custom-domain.com')

      const result = getClientSideURL()
      expect(result).toBe('https://vercel-app.vercel.app')
    })

    it('should normalize Vercel URL that already includes protocol', () => {
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'https://my-project.vercel.app')

      expect(getClientSideURL()).toBe('https://my-project.vercel.app')
    })
  })

  describe('environment integration', () => {
    it('should work consistently between server and client in production', () => {
      const productionURL = 'https://my-production-app.com'
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', undefined)
      vi.stubEnv('NEXT_PUBLIC_SERVER_URL', productionURL)

      const serverURL = getServerSideURL()

      const clientURL = getClientSideURL()

      expect(serverURL).toBe(productionURL)
      expect(clientURL).toBe(productionURL)
    })
  })
})
