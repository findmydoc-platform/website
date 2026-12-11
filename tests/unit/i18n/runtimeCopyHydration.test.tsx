// @vitest-environment jsdom
import de from '@findmydoc-platform/ui-copy/de.json'
import { act, fireEvent, within } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'

import { ResetPasswordRequestForm } from '@/app/(frontend)/auth/password/reset/ResetPasswordRequestForm'
import { recoveryRequestCopy } from '@/features/uiCopy/passwordRecovery'
import getRequestConfig from '@/i18n/request'
import { previewStorage } from '../../fixtures/uiCopyStorage'

const commit = 'd'.repeat(40)
vi.mock('@payload-config', () => ({ default: {} }))
vi.mock('payload', () => ({ getPayload: async () => ({ findGlobal: async () => ({ activeCommit: commit }) }) }))
vi.mock('next/headers', () => ({
  headers: async () =>
    new Headers({ 'x-findmydoc-ui-copy-locale': 'de', 'x-findmydoc-frontend-path': '/auth/password/reset' }),
}))
vi.mock('next-intl/server', () => ({
  getRequestConfig: (configure: typeof getRequestConfig) => configure,
  getLocale: async () => 'de',
  getTranslations: async (namespace: 'auth.passwordRecovery.request') => {
    const { locale, messages } = await getRequestConfig({ requestLocale: Promise.resolve(undefined) })
    if (!messages) throw new Error('Missing request catalog')
    return createTranslator({ locale, messages, namespace })
  },
}))

afterEach(() => vi.unstubAllEnvs())

it('keeps the approved German reset label through server rendering and form hydration', async () => {
  const storage = await previewStorage()
  const label = 'Testlink anfordern'
  const catalog = structuredClone(de)
  catalog.auth.passwordRecovery.request.submit = label
  storage.files.set(`/private-copy/catalogs/${commit}/de.json`, JSON.stringify(catalog))
  const host = document.createElement('div')
  document.body.appendChild(host)
  let root: ReturnType<typeof hydrateRoot> | undefined
  try {
    const { form } = await recoveryRequestCopy()
    const onRequest = vi.fn().mockResolvedValue('retry')
    const view = <ResetPasswordRequestForm copy={form} onRequest={onRequest} />
    host.innerHTML = renderToString(view)
    const page = within(host)
    expect(page.getByRole('button').textContent).toBe(label)
    const onRecoverableError = vi.fn()
    await act(async () => {
      root = hydrateRoot(host, view, { onRecoverableError })
    })
    expect(onRecoverableError).not.toHaveBeenCalled()
    fireEvent.change(page.getByRole('textbox'), { target: { value: 'sample@example.test' } })
    fireEvent.click(page.getByRole('button', { name: label }))
    await page.findByRole('alert')
    expect(onRequest).toHaveBeenCalledOnce()
  } finally {
    await act(async () => root?.unmount())
    host.remove()
    await storage.close()
  }
})
