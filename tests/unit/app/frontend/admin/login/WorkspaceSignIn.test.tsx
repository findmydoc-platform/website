import '@testing-library/jest-dom'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkspaceSignIn } from '@/app/(frontend)/admin/login/WorkspaceSignIn'
import * as LoginForm from '@/components/organisms/Auth/LoginForm'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
const script = vi.hoisted(() => ({ ready: vi.fn(), fail: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('next/script', () => ({
  default: ({ onReady, onError }: { onReady: () => void; onError: () => void }) => {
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
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function ready() {
    mount()
    await act(async () => {
      script.ready()
    })
    return screen.findByRole('button', { name: 'Fixture identity' })
  }

  it('uses the server challenge once and navigates only after the server approves this session', async () => {
    let approve!: (response: Response) => void
    transport.mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        approve = resolve
      }),
    )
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

  it('leaves password sign-in available on cancellation or rejection and never displays the credential', async () => {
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
