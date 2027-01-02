import '@testing-library/jest-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import {
  COOKIE_CONSENT_COOKIE_NAME,
  DEFAULT_COOKIE_CONSENT_CONFIG,
  createCookieConsentState,
  parseCookieConsentState,
  type CookieConsentConfig,
} from '@/features/cookieConsent'
import { normalizeCookieConsentGlobal } from '@/features/cookieConsent/normalizeGlobal'
import { serializeCookieConsentState } from '@/features/cookieConsent/cookie'
import { renderToString } from 'react-dom/server'
import { hydrateRoot } from 'react-dom/client'

import {
  CookieConsentLauncherSlot,
  CookieConsentLauncherSlotProvider,
} from '@/features/cookieConsent/CookieConsentLauncherSlot.client'
import { CookieConsentClientAdapter } from '@/features/cookieConsent/CookieConsentClientAdapter.client'
import { CmsDocumentLanguage, DocumentLanguage } from '@/features/uiCopy/DocumentLanguage.client'

const posthogClientMocks = vi.hoisted(() => ({
  setPostHogAnalyticsConsent: vi.fn(),
}))

vi.mock('@/posthog/client-api', () => ({
  setPostHogAnalyticsConsent: posthogClientMocks.setPostHogAnalyticsConsent,
  usePostHogAnalyticsReady: () => false,
  getPostHogBrowserDiagnostics: () => ({
    analyticsAllowed: false,
    sdkReady: false,
    sessionAvailable: false,
    reason: 'consent_required',
  }),
}))

const navigation = vi.hoisted(() => ({ pathname: '/', search: new URLSearchParams() }))

vi.mock('next/navigation', () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.search,
}))

const config: CookieConsentConfig = DEFAULT_COOKIE_CONSENT_CONFIG

function clearConsentCookie() {
  document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=; Max-Age=0; Path=/`
}

describe('CookieConsentManager', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    Reflect.deleteProperty(document, 'cookie')
    clearConsentCookie()
    navigation.pathname = '/'
    navigation.search = new URLSearchParams()
    document.documentElement.lang = ''
    vi.clearAllMocks()
  })

  it('preserves a search entered before the page registers its cookie settings slot', async () => {
    const content = (
      <main>
        <input aria-label="Treatment" />
        <CookieConsentLauncherSlot />
      </main>
    )
    const host = document.createElement('div')
    host.innerHTML = renderToString(content)
    const input = host.querySelector('input')!
    input.value = 'implant'
    const onRecoverableError = vi.fn()
    let root: ReturnType<typeof hydrateRoot> | undefined
    try {
      await act(async () => {
        root = hydrateRoot(host, <CookieConsentLauncherSlotProvider>{content}</CookieConsentLauncherSlotProvider>, {
          onRecoverableError,
        })
      })
      expect(host.querySelector('input')).toHaveValue('implant')
      expect(onRecoverableError).not.toHaveBeenCalled()
    } finally {
      await act(async () => root?.unmount())
    }
  })

  it('uses the rendered article language on legacy URLs and keeps consent across navigations', async () => {
    const configs = { de: { ...config, locale: 'de' as const }, en: { ...config, locale: 'en' as const } }
    const page = (locale: 'de' | 'en') => (
      <DocumentLanguage initialLocale="de">
        <CmsDocumentLanguage locale={locale} as="article">
          Article
        </CmsDocumentLanguage>
        <CookieConsentClientAdapter config={configs} initialConsent={null} />
      </DocumentLanguage>
    )
    navigation.pathname = '/posts/other'
    const view = render(page('de'))
    expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'de')
    navigation.pathname = '/posts/legacy'
    view.rerender(page('en'))
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'en'))
    navigation.pathname = '/posts/other'
    view.rerender(page('de'))
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'de'))
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    const decision = document.cookie
    navigation.pathname = '/posts/legacy'
    view.rerender(page('en'))
    fireEvent.click(screen.getByRole('button', { name: config.reopenLabel }))
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'en'))
    expect(document.cookie).toBe(decision)
  })

  it('follows confirmation type changes on the same path and preserves the Holding language policy', () => {
    const configs = { de: { ...config, locale: 'de' as const }, en: { ...config, locale: 'en' as const } }
    const page = () => (
      <DocumentLanguage>
        <CookieConsentClientAdapter config={configs} initialConsent={null} />
      </DocumentLanguage>
    )
    navigation.pathname = '/auth/confirm'
    navigation.search = new URLSearchParams({ type: 'invite' })
    const view = render(page())
    expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'en')
    for (const type of ['patient-verification', 'recovery']) {
      navigation.search = new URLSearchParams({ type })
      view.rerender(page())
      expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'de')
    }
    navigation.pathname = '/auth/en/confirm'
    view.rerender(page())
    expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'en')
    navigation.pathname = '/tr'
    view.rerender(
      <DocumentLanguage>
        <CmsDocumentLanguage locale="tr">Holding</CmsDocumentLanguage>
        <CookieConsentClientAdapter config={configs} initialConsent={null} />
      </DocumentLanguage>,
    )
    expect(document.documentElement.lang).toBe('tr')
    expect(screen.getByRole('dialog')).toHaveAttribute('lang', 'en')
  })

  it('offers a named modal with visible explanation and dismisses without optional consent', async () => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)

    const prompt = screen.getByRole('dialog', { name: config.banner.title })
    expect(prompt).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText(config.banner.description)).toBeVisible()
    expect(screen.getByRole('heading', { name: config.banner.title })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(parseCookieConsentState(document.cookie.split('=')[1], config.consentVersion)).toMatchObject({
      choice: 'rejected',
      categories: { analytics: false, functional: false, marketing: false },
    })
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
  })

  it('rejects optional categories with Escape and keeps that choice after remount', () => {
    const view = render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const storedCookie = document.cookie
    view.unmount()
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.cookie).toBe(storedCookie)
    expect(screen.getByRole('button', { name: config.reopenLabel })).toBeEnabled()
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
  })

  it('returns to the first prompt after cancelling initial settings without saving', () => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: config.banner.customizeLabel }))
    expect(screen.queryByRole('button', { name: config.banner.acceptLabel })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Analytics cookies' }))
    fireEvent.click(screen.getByRole('button', { name: config.settings.cancelLabel }))
    expect(screen.getByRole('dialog', { name: config.banner.title })).toBeInTheDocument()
    expect(document.cookie).not.toContain(COOKIE_CONSENT_COOKIE_NAME)
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
  })

  it.each(['Cancel', 'Close', 'Escape'])('preserves accepted consent when later settings close with %s', (action) => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: config.banner.acceptLabel }))
    const acceptedCookie = document.cookie
    fireEvent.click(screen.getByRole('button', { name: config.reopenLabel }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Analytics cookies' }))
    if (action === 'Escape') fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    else fireEvent.click(screen.getByRole('button', { name: action }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.cookie).toBe(acceptedCookie)
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: config.reopenLabel }))
    expect(screen.getByRole('checkbox', { name: 'Analytics cookies' })).toBeChecked()
  })

  it('starts settings on the title and returns focus to the initial prompt after cancel', () => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: config.banner.customizeLabel }))
    expect(screen.getByRole('heading', { name: config.settings.title })).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: config.settings.cancelLabel }))
    expect(screen.getByRole('heading', { name: config.banner.title })).toHaveFocus()
  })

  it.each(['/privacy-policy', '/imprint'])('keeps %s readable before a decision and still offers settings', (path) => {
    navigation.pathname = path
    const view = render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.cookie).not.toContain(COOKIE_CONSENT_COOKIE_NAME)
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    fireEvent.click(screen.getByRole('button', { name: config.reopenLabel }))
    expect(screen.getByRole('dialog', { name: config.settings.title })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: config.settings.cancelLabel }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    navigation.pathname = '/login/patient'
    view.rerender(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    expect(screen.getByRole('dialog', { name: config.banner.title })).toBeInTheDocument()
    expect(document.cookie).not.toContain(COOKIE_CONSENT_COOKIE_NAME)
  })

  it('stores acceptance and enables analytics', async () => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)

    expect(screen.getByRole('link', { name: /Privacy Policy/ })).toHaveAttribute('target', '_blank')

    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))

    await waitFor(() => {
      expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)
    })

    const cookieValue = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith(`${COOKIE_CONSENT_COOKIE_NAME}=`))
      ?.split('=')
      .slice(1)
      .join('=')

    expect(parseCookieConsentState(cookieValue ?? null, 3)).toMatchObject({
      choice: 'accepted',
      categories: {
        analytics: true,
        functional: true,
      },
      version: 3,
    })
    expect(screen.queryByText(config.banner.title)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cookie settings' })).toBeInTheDocument()
  })

  it('keeps the current cookie authoritative when server props are refreshed after acceptance', async () => {
    const view = render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)

    view.rerender(
      <CookieConsentClientAdapter
        config={{ ...config, categories: config.categories.map((category) => ({ ...category })) }}
        initialConsent={null}
      />,
    )

    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('button', { name: 'Cookie settings' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept all' })).not.toBeInTheDocument()
  })

  it('requires a new choice when the configured consent version changes', () => {
    const view = render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    view.rerender(<CookieConsentClientAdapter config={{ ...config, consentVersion: 4 }} initialConsent={null} />)
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('button', { name: 'Accept all' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)
    expect(screen.getByRole('button', { name: 'Cookie settings' })).toBeEnabled()
  })

  it.each(['ignored', 'throws'] as const)('keeps analytics closed when cookie persistence %s', (failure) => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {
      if (failure === 'throws') throw new Error('synthetic cookie write failure')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    expect(screen.getByRole('button', { name: 'Accept all' })).toBeInTheDocument()
  })

  it('keeps analytics closed after a failed withdrawal even when server props refresh', () => {
    const view = render(<CookieConsentClientAdapter config={config} initialConsent={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))
    const failedWrite = vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }))
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    view.rerender(
      <CookieConsentClientAdapter config={{ ...config, categories: [...config.categories] }} initialConsent={null} />,
    )
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    failedWrite.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))
    expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)
  })

  it('discards an accepted HTML snapshot when the current cookie is absent', () => {
    render(
      <CookieConsentClientAdapter
        config={config}
        initialConsent={createCookieConsentState({ choice: 'accepted', categories: { analytics: true }, version: 3 })}
      />,
    )
    expect(posthogClientMocks.setPostHogAnalyticsConsent).not.toHaveBeenCalledWith(true)
    expect(screen.getByRole('button', { name: 'Accept all' })).toBeEnabled()
  })

  it.each([
    ['/', null],
    ['/login/patient', null],
    ['/', createCookieConsentState({ choice: 'accepted', categories: { analytics: true }, version: 3 })],
    ['/login/patient', createCookieConsentState({ choice: 'accepted', categories: { analytics: true }, version: 3 })],
  ] as const)(
    'disables server-rendered consent actions until hydration reconciles the cookie on %s, snapshot=%s',
    async (pathname, initialConsent) => {
      navigation.pathname = pathname
      if (initialConsent) {
        document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=${serializeCookieConsentState(initialConsent)}; Path=/`
      }
      const element = <CookieConsentClientAdapter config={config} initialConsent={initialConsent} />
      const host = document.createElement('div')
      host.innerHTML = renderToString(element)
      document.body.append(host)
      const buttons = host.querySelectorAll('button')
      expect(buttons.length).toBe(initialConsent ? 1 : 0)
      for (const button of buttons) expect(button).toBeDisabled()
      buttons[0]?.click()
      expect(posthogClientMocks.setPostHogAnalyticsConsent).not.toHaveBeenCalled()

      let root: ReturnType<typeof hydrateRoot> | undefined
      await act(async () => {
        root = hydrateRoot(host, element)
      })
      for (const button of host.querySelectorAll('button')) expect(button).toBeEnabled()
      await act(async () => root?.unmount())
      host.remove()
    },
  )

  it('can switch from accepted to rejected and disables analytics again', async () => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)

    fireEvent.click(screen.getByRole('button', { name: 'Accept all' }))

    await waitFor(() => {
      expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(true)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))
    expect(screen.getByRole('dialog', { name: 'Cookie settings' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }))

    await waitFor(() => {
      expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    })

    const cookieValue = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith(`${COOKIE_CONSENT_COOKIE_NAME}=`))
      ?.split('=')
      .slice(1)
      .join('=')

    expect(parseCookieConsentState(cookieValue ?? null, 3)).toMatchObject({
      choice: 'rejected',
      categories: {
        analytics: false,
        functional: false,
      },
      version: 3,
    })
    expect(screen.queryByRole('dialog', { name: 'Cookie settings' })).not.toBeInTheDocument()
  })

  it('opens settings, stores a customized preference, and disables analytics', async () => {
    render(<CookieConsentClientAdapter config={config} initialConsent={null} />)

    fireEvent.click(screen.getByRole('button', { name: config.banner.customizeLabel }))

    expect(screen.getByRole('dialog', { name: 'Cookie settings' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy-policy')

    fireEvent.click(screen.getByRole('checkbox', { name: 'Functional cookies' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }))

    await waitFor(() => {
      expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    })

    const cookieValue = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith(`${COOKIE_CONSENT_COOKIE_NAME}=`))
      ?.split('=')
      .slice(1)
      .join('=')

    expect(parseCookieConsentState(cookieValue ?? null, 3)).toMatchObject({
      choice: 'customized',
      categories: {
        analytics: false,
        functional: true,
      },
      version: 3,
    })
    expect(screen.queryByRole('dialog', { name: 'Cookie settings' })).not.toBeInTheDocument()
  })

  it('hides disabled categories and keeps PostHog disabled when analytics is switched off in the CMS', async () => {
    const disabledAnalyticsConfig = normalizeCookieConsentGlobal({
      enabled: true,
      consentVersion: 3,
      bannerTitle: 'Cookies on findmydoc',
      bannerDescription: 'We use cookies.',
      acceptLabel: 'Accept all',
      rejectLabel: 'Reject all',
      customizeLabel: 'Customize',
      settingsTitle: 'Cookie settings',
      settingsDescription: 'Choose optional cookies.',
      essentialLabel: 'Essential cookies',
      essentialDescription: 'Required for core functionality.',
      optionalCategorySettings: {
        functional: {
          enabled: true,
          label: 'Functional cookies',
          tools: ['openstreetmap'],
        },
        analytics: {
          enabled: false,
          label: 'Analytics cookies',
          tools: ['posthog'],
        },
        marketing: {
          enabled: true,
          label: 'Marketing cookies',
          tools: [],
        },
      },
      cancelLabel: 'Cancel',
      saveLabel: 'Save preferences',
      reopenLabel: 'Cookie settings',
      privacyPolicyLabel: 'Privacy Policy',
      privacyPolicyPage: { slug: 'privacy-policy' },
    } as never)

    const initialConsent = createCookieConsentState({
      choice: 'accepted',
      categories: {
        analytics: true,
        functional: true,
      },
      version: 3,
      decidedAt: '2026-03-31T10:00:00.000Z',
    })

    document.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=${serializeCookieConsentState(initialConsent)}; Path=/`
    render(<CookieConsentClientAdapter config={disabledAnalyticsConfig} initialConsent={initialConsent} />)

    await waitFor(() => {
      expect(posthogClientMocks.setPostHogAnalyticsConsent).toHaveBeenLastCalledWith(false)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }))

    expect(screen.getByRole('dialog', { name: 'Cookie settings' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Analytics cookies' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Functional cookies' })).toBeInTheDocument()
  })
})
