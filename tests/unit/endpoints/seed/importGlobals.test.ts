import { describe, expect, it, vi } from 'vitest'
import type { Payload } from 'payload'
import { importGlobals } from '@/endpoints/seed/utils/import-globals'

describe('importGlobals', () => {
  it('seeds all baseline globals', async () => {
    const updateGlobal = vi.fn().mockResolvedValue(undefined)
    const find = vi.fn().mockResolvedValue({
      docs: [{ id: 42 }],
    })
    const payload = {
      find,
      findGlobal: vi.fn().mockResolvedValue({}),
      updateGlobal,
      logger: {
        info: vi.fn(),
      },
    } as unknown as Payload

    const result = await importGlobals(payload)

    expect(updateGlobal).toHaveBeenCalledTimes(6)
    expect(updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'header',
        data: expect.objectContaining({
          navItems: [
            expect.objectContaining({
              link: expect.objectContaining({ url: '/partners/clinics' }),
            }),
            expect.objectContaining({
              link: expect.objectContaining({ url: '/listing-comparison' }),
            }),
            expect.objectContaining({ link: expect.objectContaining({ url: '/posts' }) }),
          ],
        }),
      }),
    )
    expect(updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'footer',
        data: expect.objectContaining({
          aboutLinks: [
            expect.objectContaining({ link: expect.objectContaining({ url: '/about' }) }),
            expect.objectContaining({ link: expect.objectContaining({ url: '/contact' }) }),
          ],
          serviceLinks: [
            expect.objectContaining({
              link: expect.objectContaining({ url: '/listing-comparison' }),
            }),
            expect.objectContaining({
              link: expect.objectContaining({ url: '/partners/clinics' }),
            }),
            expect.objectContaining({
              link: expect.objectContaining({ url: '/register/clinic' }),
            }),
            expect.objectContaining({ link: expect.objectContaining({ url: '/admin/login' }) }),
          ],
          informationLinks: [
            expect.objectContaining({ link: expect.objectContaining({ url: '/posts' }) }),
            expect.objectContaining({
              link: expect.objectContaining({ url: '/privacy-policy' }),
            }),
            expect.objectContaining({ link: expect.objectContaining({ url: '/imprint' }) }),
          ],
        }),
      }),
    )
    expect(updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'cookieConsent',
        locale: 'en',
        fallbackLocale: false,
        data: expect.objectContaining({
          enabled: true,
          consentVersion: 3,
          privacyPolicyPage: 42,
          optionalCategorySettings: expect.objectContaining({
            functional: expect.objectContaining({
              tools: ['openstreetmap'],
            }),
            analytics: expect.objectContaining({
              tools: ['posthog'],
            }),
            marketing: expect.objectContaining({
              tools: [],
            }),
          }),
        }),
      }),
    )
    expect(updateGlobal).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: 'landingPages',
        locale: 'all',
        fallbackLocale: false,
        context: { disableRevalidate: true },
        data: expect.objectContaining({
          home: expect.objectContaining({
            hero: expect.objectContaining({
              title: { de: expect.any(String), en: expect.any(String) },
              image: 42,
            }),
          }),
          clinicPartners: expect.objectContaining({
            cta: expect.objectContaining({
              link: expect.objectContaining({
                type: 'custom',
                url: { de: '/contact', en: '/en/contact' },
              }),
            }),
            registrationIntro: expect.objectContaining({
              title: { de: expect.any(String), en: expect.any(String) },
              description: { de: expect.any(String), en: expect.any(String) },
            }),
            teamCta: expect.objectContaining({
              buttonText: { de: expect.any(String), en: expect.any(String) },
              link: expect.objectContaining({
                type: 'custom',
                url: { de: '/about', en: '/en/about' },
              }),
            }),
          }),
        }),
      }),
    )
    for (const slug of ['aboutLanding', 'partnerLanding']) {
      expect(updateGlobal).toHaveBeenCalledWith(
        expect.objectContaining({
          slug,
          locale: 'all',
          publishAllLocales: true,
          data: expect.objectContaining({ hero: expect.objectContaining({ image: 42 }) }),
        }),
      )
    }
    expect(result).toEqual({ created: 0, updated: 4, warnings: [], failures: [] })
  })
})
