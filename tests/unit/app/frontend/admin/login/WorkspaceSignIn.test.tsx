import '@testing-library/jest-dom'
import { randomUUID } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import LoginPage from '@/app/(frontend)/admin/login/page'
import { productionRelease, productionWorkspace, workspaceProvider } from '../../../../../fixtures/workspaceSignIn'
import { WorkspaceSignIn } from '@/app/(frontend)/admin/login/WorkspaceSignIn'
import { beginWorkspaceSignIn } from '@/auth/browser/workspaceSignIn'
import * as LoginForm from '@/components/organisms/Auth/LoginForm'
import { mockAbortTimeout } from '../../../../helpers/abortTimeout'
import { stubResizeNotifications } from '../../../../helpers/resizeObserver'

const requestHeaders = vi.hoisted(() => vi.fn())
vi.mock('next/headers', () => ({ headers: requestHeaders }))
vi.mock('@payload-config', () => ({ default: {} }))
const find = vi.hoisted(() => vi.fn())
vi.mock('payload', () => ({ getPayload: async () => ({ logger: {}, find }) }))
vi.mock('@/auth/utilities/firstAdminCheck', () => ({
  getLocalPlatformStaffUserState: async () => ({ status: 'has_platform_staff', hasPlatformAdmin: true }),
}))
vi.mock('@/auth/utilities/jwtValidation', () => ({ extractSupabaseUserData: async () => null }))
vi.mock('@/auth/utilities/userLookup', () => ({ findUserBySupabaseId: vi.fn() }))
vi.mock('@/app/(frontend)/_components/AuthFlashStatus', () => ({ AuthFlashStatus: () => null }))
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }))
const script = vi.hoisted(() => ({ load: vi.fn(), ready: vi.fn(), fail: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/script', () => ({
  default: ({ src, onReady, onError }: { src: string; onReady: () => void; onError: () => void }) => {
    script.load(src)
    script.ready.mockImplementation(onReady)
    script.fail.mockImplementation(onError)
    return null
  },
}))

const challenge = { clientId: 'fixture-client', nonce: 'f'.repeat(64) }
const credential = 'fixture-credential'
const next = '/admin/collections/posts'
let callback: (result: { credential?: string }) => void
const initialize = vi.fn(({ callback: receive }) => {
  callback = receive
})
const renderButton = vi.fn((target: HTMLElement) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Fixture identity'
  button.onclick = () => callback({ credential })
  target.appendChild(button)
})
const transport = vi.fn()

function deferNextResponse() {
  let finish!: (response: Response) => void
  transport.mockReturnValueOnce(
    new Promise<Response>((resolve) => {
      finish = resolve
    }),
  )
  return finish
}

function mount() {
  render(
    <LoginForm.Root userTypes="platform">
      <WorkspaceSignIn redirectPath={next}>
        <LoginForm.Form>
          <LoginForm.EmailField label="Fixture email" />
          <LoginForm.PasswordField label="Fixture password" />
          <LoginForm.SubmitButton>Fixture password sign-in</LoginForm.SubmitButton>
        </LoginForm.Form>
      </WorkspaceSignIn>
    </LoginForm.Root>,
  )
}

describe('Google sign-in inside the staff form', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    transport.mockReset()
    vi.stubGlobal('google', { accounts: { id: { initialize, renderButton } } })
    vi.stubGlobal('fetch', transport)
    transport.mockResolvedValueOnce(Response.json(challenge))
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.useRealTimers()
  })

  async function ready() {
    mount()
    await act(async () => {
      script.ready()
    })
    return screen.findByRole('button', { name: 'Fixture identity' })
  }

  it.each([
    ['development', 'localhost:3000', true],
    ['development', 'localhost:3001', false],
    ['preview', 'preview.findmydoc.eu', true],
    ['preview', 'branch.vercel.app', false],
  ] as const)('offers staff sign-in on %s at %s', async (target, host, enabled) => {
    const provider = await workspaceProvider('offline', 'staff@findmydoc.eu', target)
    provider.install()
    vi.stubGlobal('fetch', transport)
    requestHeaders.mockResolvedValue(new Headers({ host }))
    render(await LoginPage())
    if (enabled) {
      await act(async () => {
        script.ready()
      })
      expect(await screen.findByRole('button', { name: 'Fixture identity' })).toBeVisible()
    } else {
      expect(script.load).not.toHaveBeenCalled()
      expect(screen.queryByRole('button', { name: 'Fixture identity' })).not.toBeInTheDocument()
    }
    expect(screen.getByLabelText('Email')).toBeVisible()
    expect(screen.getByLabelText('Password')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  })
  it.each([
    [undefined, '/admin'],
    ['/posts/example', '/posts/example'],
    ['https://outside.example.test', '/admin'],
  ] as const)('submits only staff credentials and navigates to a safe destination for %s', async (path, expected) => {
    const email = 'staff@findmydoc.eu'
    const password = randomUUID()
    const provider = await workspaceProvider('offline', email, 'development')
    provider.install()
    vi.stubGlobal('fetch', transport)
    requestHeaders.mockResolvedValue(new Headers({ host: 'localhost:3000' }))
    transport.mockReset().mockResolvedValueOnce(
      Response.json({
        success: true,
        redirectUrl: '/admin',
        user: { id: 'offline', email, userType: 'platform' },
      }),
    )
    render(await LoginPage({ searchParams: Promise.resolve({ next: path }) }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: email } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(expected))
    expect(router.refresh).toHaveBeenCalledOnce()
    expect(transport).toHaveBeenCalledExactlyOnceWith('/api/auth/login', expect.objectContaining({ method: 'POST' }))
    expect(JSON.parse(String(transport.mock.calls[0]?.[1].body))).toEqual({
      email,
      password,
      allowedUserTypes: ['platform'],
    })
  })

  it.each(['ready', 'script failure', 'missing configuration', 'unreadable policy'] as const)(
    'omits staff passwords and recovery throughout production Google sign-in with %s',
    async (state) => {
      const provider = await workspaceProvider('offline', 'staff@findmydoc.eu', 'production')
      provider.install()
      vi.stubGlobal('fetch', transport)
      requestHeaders.mockResolvedValue(new Headers({ host: 'findmydoc.eu' }))
      const scope = 'auth-workspace:v1:production:policy:'
      const decision = { phase: 'google-only', release: productionRelease, workspace: productionWorkspace }
      find.mockResolvedValueOnce({
        docs:
          state === 'unreadable policy'
            ? []
            : [
                { key: scope + 'current', id: 3, data: decision },
                { key: scope + 'cutover', id: 4, data: { revision: 3, authOrigin: productionRelease.authOrigin } },
              ],
      })
      if (state === 'missing configuration') vi.stubEnv('GOOGLE_WORKSPACE_CLIENT_ID', undefined)
      const { container } = render(await LoginPage())
      function expectNoPassword() {
        expect(container.querySelector('input, form, fieldset, a[href="/auth/password/reset"]')).toBeNull()
        expect(container.querySelector('button[type="submit"]')).toBeNull()
      }
      expectNoPassword()
      if (state === 'ready') {
        await act(async () => {
          script.ready()
        })
        expect(await screen.findByRole('button', { name: 'Fixture identity' })).toBeVisible()
        transport.mockResolvedValueOnce(new Response(null, { status: 403 }))
        fireEvent.click(screen.getByRole('button', { name: 'Fixture identity' }))
        expect(await screen.findByRole('alert')).toHaveFocus()
      } else {
        if (state === 'script failure')
          await act(async () => {
            script.fail()
          })
        else expect(script.load).not.toHaveBeenCalled()
        expect(await screen.findByRole('alert')).toBeVisible()
      }
      expectNoPassword()
    },
  )

  it('requests English from both the Google script and the button renderer for the staff form', async () => {
    const button = await ready()
    expect(script.load).toHaveBeenCalledWith('https://accounts.google.com/gsi/client?hl=en')
    expect(renderButton).toHaveBeenCalledWith(button.parentElement, expect.objectContaining({ locale: 'en' }))
  })

  it.each(['iframe', 'div'])(
    'keeps a collapsed Google %s out of keyboard navigation while the button is available',
    async (tag) => {
      const { resize, activeCount } = stubResizeNotifications()
      const button = await ready()
      let available = true
      Object.defineProperties(button, {
        offsetWidth: { get: () => (available ? 285 : 0) },
        offsetHeight: { get: () => (available ? 40 : 0) },
      })
      const hiddenByProvider = document.createElement('button')
      hiddenByProvider.setAttribute('inert', '')
      const extra = document.createElement(tag)
      if (tag === 'div') {
        extra.setAttribute('role', 'button')
        extra.tabIndex = 0
      }
      let size = 0
      Object.defineProperties(extra, { offsetWidth: { get: () => size }, offsetHeight: { get: () => size } })
      const styles = document.createElement('style')
      styles.textContent = '.fixture-preparing { visibility: hidden }'
      button.after(extra, hiddenByProvider, styles)
      await waitFor(() => expect(extra).toHaveAttribute('inert'))
      expect(button).not.toHaveAttribute('inert')
      available = false
      resize(button)
      expect(extra).not.toHaveAttribute('inert')
      available = true
      resize(button)
      expect(extra).toHaveAttribute('inert')
      const slot = button.parentElement!
      slot.classList.add('fixture-preparing')
      await waitFor(() => expect(extra).not.toHaveAttribute('inert'))
      slot.classList.remove('fixture-preparing')
      await waitFor(() => expect(extra).toHaveAttribute('inert'))
      size = 40
      resize(extra)
      expect(extra).not.toHaveAttribute('inert')
      size = 0
      resize(extra)
      expect(extra).toHaveAttribute('inert')
      button.setAttribute('aria-hidden', 'true')
      await waitFor(() => expect(extra).not.toHaveAttribute('inert'))
      button.removeAttribute('aria-hidden')
      await waitFor(() => expect(extra).toHaveAttribute('inert'))
      button.remove()
      await waitFor(() => expect(extra).not.toHaveAttribute('inert'))
      expect(hiddenByProvider).toHaveAttribute('inert')
      expect(screen.getByLabelText('Fixture email')).toBeEnabled()
      cleanup()
      expect(activeCount()).toBe(0)
    },
  )

  it('uses the server challenge once and navigates only after the server approves this session', async () => {
    const approve = deferNextResponse()
    const button = await ready()
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: challenge.clientId, nonce: challenge.nonce, auto_select: false }),
    )
    expect(transport).toHaveBeenCalledWith(
      '/api/auth/workspace',
      expect.objectContaining({ body: JSON.stringify({ action: 'start' }), method: 'POST' }),
    )
    expect(router.replace).not.toHaveBeenCalled()
    fireEvent.click(button)
    await act(async () => {
      callback({ credential })
    })
    expect(transport).toHaveBeenCalledTimes(2)
    expect(transport).toHaveBeenLastCalledWith(
      '/api/auth/workspace',
      expect.objectContaining({ body: JSON.stringify({ action: 'complete', credential }), method: 'POST' }),
    )
    expect(screen.getByRole('button', { name: 'Fixture password sign-in' })).toBeDisabled()
    expect(router.replace).not.toHaveBeenCalled()
    approve(Response.json({ ok: true }))
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(next))
    expect(router.refresh).toHaveBeenCalledOnce()
  })

  it('keeps both sign-in methods available when the popup closes without a callback', async () => {
    const button = await ready()
    fireEvent.focus(button)
    fireEvent.blur(button)
    fireEvent.focus(window)
    expect(screen.getByRole('status', { name: /\S/ })).toBeVisible()
    expect(button.parentElement).not.toHaveAttribute('inert')
    expect(screen.getByRole('button', { name: 'Fixture password sign-in' })).toBeEnabled()
    expect(transport).toHaveBeenCalledOnce()
    expect(router.replace).not.toHaveBeenCalled()
    transport.mockResolvedValueOnce(Response.json({ ok: true }))
    fireEvent.click(button)
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(next))
  })

  it('returns to password sign-in when Google returns without a credential', async () => {
    await ready()
    await act(async () => callback({}))
    expect(screen.getByRole('alert')).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Fixture password sign-in' })).toBeEnabled()
    expect(transport).toHaveBeenCalledOnce()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('warns before expiry, preserves the password form during an extension and accepts the live callback', async () => {
    const button = await readyWithTimers()
    const email = screen.getByRole('textbox', { name: 'Fixture email' })
    fireEvent.change(email, { target: { value: 'fixture@example.invalid' } })
    email.focus()
    const status = screen.getByRole('status', { name: /\S/ })
    const initial = status.textContent
    await advance(239999)
    expect(screen.queryByRole('button', { name: /Get more time/ })).toBeNull()
    await advance(1)
    expect(email).toHaveFocus()
    const warning = status.textContent
    expect(warning).not.toEqual(initial)
    const extend = screen.getByRole('button', { name: /Get more time/ })
    expect(extend).toBeEnabled()
    transport.mockResolvedValueOnce(Response.json({ ok: true, canExtend: true }))
    await act(async () => {
      extend.focus()
      fireEvent.click(extend)
    })
    expect(transport).toHaveBeenLastCalledWith(
      '/api/auth/workspace',
      expect.objectContaining({ body: JSON.stringify({ action: 'extend', nonce: challenge.nonce }) }),
    )
    expect(status.textContent).not.toEqual(warning)
    expect(status).toHaveFocus()
    expect(email).toHaveValue('fixture@example.invalid')
    expect(initialize).toHaveBeenCalledOnce()
    await advance(61000)
    expect(screen.queryByRole('alert')).toBeNull()
    transport.mockResolvedValueOnce(Response.json({ ok: true }))
    await act(async () => {
      fireEvent.click(button)
    })
    expect(router.replace).toHaveBeenCalledWith(next)
  })

  it('discards late credentials after expiry with the password form still available', async () => {
    await readyWithTimers()
    await advance(300000)
    expect(screen.getByRole('alert')).toBeVisible()
    await act(async () => {
      callback({ credential })
    })
    expect(transport).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Fixture password sign-in' })).toBeEnabled()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('stops offering more time after the last confirmed extension', async () => {
    await readyWithTimers()
    await advance(240000)
    transport.mockResolvedValueOnce(Response.json({ ok: true, canExtend: false }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Get more time/ }))
    })
    const status = screen.getByRole('status', { name: /\S/ })
    const confirmation = status.textContent
    await advance(240000)
    expect(status.textContent).not.toEqual(confirmation)
    expect(screen.queryByRole('button', { name: /Get more time/ })).toBeNull()
    await advance(60000)
    expect(screen.getByRole('alert')).toBeVisible()
  })

  it.each([false, true])(
    'returns focus after a failed extension unless focus moved to the password form, moved %s',
    async (moved) => {
      await readyWithTimers()
      await advance(240000)
      const finish = deferNextResponse()
      const extend = screen.getByRole('button', { name: /Get more time/ })
      const password = screen.getByLabelText('Fixture password')
      extend.focus()
      fireEvent.click(extend)
      if (moved) password.focus()
      await act(async () => finish(Response.json({ canExtend: true })))
      const alert = screen.getByRole('alert')
      expect(alert).toBeVisible()
      expect(moved ? password : alert).toHaveFocus()
      await act(async () => callback({ credential }))
      expect(transport).toHaveBeenCalledTimes(2)
      expect(router.replace).not.toHaveBeenCalled()
    },
  )

  it.each([true, false])('waits for a pending extension before handling a Google response, renewal %s', async (ok) => {
    const button = await readyWithTimers()
    await advance(240000)
    const finish = deferNextResponse()
    transport.mockResolvedValueOnce(Response.json({ ok: true }))
    fireEvent.click(screen.getByRole('button', { name: /Get more time/ }))
    fireEvent.click(button)
    expect(transport).toHaveBeenCalledTimes(2)
    await act(async () => {
      finish(Response.json({ ok, canExtend: true }))
    })
    expect(transport).toHaveBeenCalledTimes(ok ? 3 : 2)
    expect(router.replace).toHaveBeenCalledTimes(ok ? 1 : 0)
    if (!ok) expect(screen.getByRole('alert')).toHaveFocus()
  })

  it('closes a browser attempt on request cancellation without sending a credential', async () => {
    const controller = new AbortController()
    const attempt = await beginWorkspaceSignIn(controller.signal, vi.fn(), vi.fn())
    controller.abort()
    await expect(attempt.complete(credential)).rejects.toThrow('Sign-in expired')
    expect(transport).toHaveBeenCalledOnce()
  })

  it('consumes an attempt even when the provider returns no credential', async () => {
    const attempt = await beginWorkspaceSignIn(new AbortController().signal, vi.fn(), vi.fn())
    await expect(attempt.complete()).rejects.toThrow('Sign-in not confirmed')
    await expect(attempt.complete(credential)).rejects.toThrow('Sign-in expired')
    expect(transport).toHaveBeenCalledOnce()
  })

  async function readyWithTimers() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    mockAbortTimeout()
    mount()
    await act(async () => {
      script.ready()
    })
    return screen.getByRole('button', { name: 'Fixture identity' })
  }
  async function advance(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  it('leaves password sign-in available on rejection and never displays the credential', async () => {
    transport.mockResolvedValueOnce(Response.json({ ok: false, detail: credential }, { status: 403 }))
    const button = await ready()
    const submit = screen.getByRole('button', { name: 'Fixture password sign-in' })
    expect(submit).toBeEnabled()
    fireEvent.click(button)
    const alert = await screen.findByRole('alert')
    expect(alert).not.toHaveTextContent(credential)
    expect(alert).toHaveFocus()
    expect(submit).toBeEnabled()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('preserves the password form when the identity script is unavailable', async () => {
    mount()
    await act(async () => {
      script.fail()
    })
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Fixture password sign-in' })).toBeEnabled()
    expect(transport).not.toHaveBeenCalled()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('does not trust a successful response without explicit approval', async () => {
    transport.mockResolvedValueOnce(Response.json({}))
    fireEvent.click(await ready())
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(router.replace).not.toHaveBeenCalled()
  })
})
