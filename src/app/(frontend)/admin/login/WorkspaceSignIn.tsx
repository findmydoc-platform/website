'use client'

import Script from 'next/script'
import { useRouter } from 'next/navigation'
import { useCallback, useState, type ReactNode } from 'react'

import { beginWorkspaceSignIn, type WorkspaceTime } from '@/auth/browser/workspaceSignIn'
import { Alert } from '@/components/atoms/alert'
import { Button } from '@/components/atoms/button'
import { usePasswordSignInPending } from '@/components/organisms/Auth/LoginForm'

type GoogleButtons = {
  initialize(options: {
    client_id: string
    nonce: string
    auto_select: false
    ux_mode: 'popup'
    callback: (result: { credential?: string }) => void
  }): void
  renderButton(
    target: HTMLElement,
    options: { type: 'standard'; theme: 'outline'; size: 'large'; width: number; locale: 'en' },
  ): void
}

type Stage = 'loading' | 'ready' | 'checking' | 'unavailable' | 'rejected' | 'expired'

function watchGoogleControls(target: HTMLDivElement) {
  let controls: HTMLElement[] = []
  let suppressed = new Set<HTMLElement>()
  function sync() {
    const candidates = controls.filter(
      (control) => control.tabIndex >= 0 && (!control.hasAttribute('inert') || suppressed.has(control)),
    )
    const visible = candidates.find(
      (control) =>
        control.offsetWidth > 0 &&
        control.offsetHeight > 0 &&
        !control.matches(':disabled, [aria-disabled="true"], [aria-hidden="true"]') &&
        getComputedStyle(control).visibility === 'visible',
    )
    const next = new Set(
      visible
        ? candidates.filter((control) => !control.offsetWidth && !control.offsetHeight && !control.contains(visible))
        : [],
    )
    for (const control of suppressed) if (!next.has(control)) control.removeAttribute('inert')
    for (const control of next) if (!suppressed.has(control)) control.setAttribute('inert', '')
    suppressed = next
  }
  const sizes = new ResizeObserver(sync)
  function observe() {
    sizes.disconnect()
    controls = Array.from(target.querySelectorAll<HTMLElement>('button, [role="button"], iframe'))
    for (const control of controls) sizes.observe(control)
    sync()
  }
  const content = new MutationObserver((changes) => {
    if (changes.some(({ type, attributeName }) => type === 'childList' || attributeName === 'role')) observe()
    else sync()
  })
  content.observe(target, {
    childList: true,
    subtree: true,
    attributeFilter: ['aria-disabled', 'aria-hidden', 'class', 'disabled', 'role', 'style', 'tabindex'],
  })
  observe()
  return () => {
    content.disconnect()
    sizes.disconnect()
    for (const control of suppressed) control.removeAttribute('inert')
  }
}

function mountButton(client: GoogleButtons, target: HTMLDivElement) {
  let width = 0
  function render() {
    const next = Math.min(400, Math.max(200, Math.floor(target.clientWidth)))
    if (next === width) return
    width = next
    target.replaceChildren()
    client.renderButton(target, { type: 'standard', size: 'large', theme: 'outline', width, locale: 'en' })
  }
  render()
  if (typeof ResizeObserver === 'undefined') return
  const stopWatching = watchGoogleControls(target)
  const observer = new ResizeObserver(render)
  observer.observe(target)
  return () => {
    observer.disconnect()
    stopWatching()
  }
}

export function WorkspaceSignIn({ children, redirectPath }: { children?: ReactNode; redirectPath: string }) {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [stage, setStage] = useState<Stage>('loading')
  const [time, setTime] = useState<WorkspaceTime>({ kind: 'ready' })
  const passwordPending = usePasswordSignInPending()

  const focusRenewal = useCallback(
    (node: HTMLParagraphElement | null) => {
      if (time.kind === 'extended' && document.activeElement === document.body) node?.focus()
    },
    [time.kind],
  )

  const focusFailure = useCallback(
    (node: HTMLDivElement | null) => {
      const failedExtension = stage === 'expired' && time.kind === 'extending'
      if (stage === 'rejected' || (failedExtension && document.activeElement === document.body)) node?.focus()
    },
    [stage, time.kind],
  )

  const attach = useCallback(
    (target: HTMLDivElement | null) => {
      if (!target) return
      const controller = new AbortController()
      const { signal } = controller
      if (!ready) {
        AbortSignal.timeout(12000).addEventListener('abort', () => setStage('unavailable'), { once: true, signal })
        return () => controller.abort()
      }
      let used = false
      let observer: (() => void) | undefined

      async function complete(attempt: Awaited<ReturnType<typeof beginWorkspaceSignIn>>, credential?: string) {
        if (used || signal.aborted || target?.inert) return
        used = true
        setStage('checking')
        try {
          await attempt.complete(credential)
          if (signal.aborted) return
          router.replace(redirectPath)
          router.refresh()
        } catch {
          if (!signal.aborted) setStage('rejected')
        }
      }

      async function start() {
        try {
          const client = (window as Window & { google?: { accounts?: { id?: GoogleButtons } } }).google?.accounts?.id
          if (!client || !target) throw new Error('Identity services unavailable')
          const attempt = await beginWorkspaceSignIn(signal, setTime, () => {
            used = true
            setStage('expired')
          })
          if (signal.aborted) return
          client.initialize({
            client_id: attempt.clientId,
            nonce: attempt.nonce,
            auto_select: false,
            ux_mode: 'popup',
            callback: ({ credential }) => void complete(attempt, credential),
          })
          observer = mountButton(client, target)
          setStage('ready')
        } catch {
          if (!signal.aborted) {
            controller.abort()
            setStage('unavailable')
          }
        }
      }
      void start()
      return () => {
        controller.abort()
        observer?.()
        target.replaceChildren()
      }
    },
    [ready, redirectPath, router],
  )

  const failed = stage === 'unavailable' || stage === 'rejected' || stage === 'expired'
  const checking = stage === 'checking'
  const extend = stage === 'ready' && time.kind === 'warning' ? time.extend : undefined
  return (
    <>
      <Script
        src="https://accounts.google.com/gsi/client?hl=en"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
        onError={() => setStage('unavailable')}
      />
      <div className="mb-5 space-y-4">
        <div className="grid min-h-11 grid-cols-1 items-center">
          <div
            ref={attach}
            inert={passwordPending || stage !== 'ready'}
            className={
              stage === 'ready'
                ? 'flex min-w-0 justify-center'
                : 'invisible col-start-1 row-start-1 h-0 overflow-hidden'
            }
          />
          {(checking || stage === 'loading') && (
            <p role="status" className="col-start-1 row-start-1 text-center text-sm text-secondary">
              {checking ? 'Checking your Workspace access…' : 'Preparing Google sign-in…'}
            </p>
          )}
          {failed && (
            <Alert variant="warning" tabIndex={-1} ref={focusFailure} className="col-start-1 row-start-1 space-y-2">
              <p>
                {stage === 'expired'
                  ? 'Google sign-in expired.'
                  : stage === 'rejected'
                    ? 'We could not confirm your Workspace access.'
                    : 'Google sign-in is unavailable.'}
              </p>
              <Button
                type="button"
                className="min-h-11 w-full"
                variant="outline"
                disabled={passwordPending}
                onClick={() => window.location.reload()}
              >
                Reload Google sign-in
              </Button>
            </Alert>
          )}
        </div>
        {!failed && (
          <div
            className={`grid min-h-11 items-center text-center text-sm text-supporting-foreground${stage === 'ready' ? '' : 'invisible'}`}
          >
            <p
              role="status"
              aria-label="Google sign-in time"
              tabIndex={-1}
              ref={focusRenewal}
              className={extend ? 'sr-only' : undefined}
            >
              {time.kind === 'warning'
                ? 'Google sign-in expires in one minute.'
                : time.kind === 'extending'
                  ? 'Requesting more time…'
                  : time.kind === 'extended'
                    ? 'You have five more minutes to sign in.'
                    : 'If you close the Google window, you can try again.'}
            </p>
            {extend && (
              <Button
                type="button"
                className="h-auto min-h-11 w-full flex-wrap gap-1 whitespace-normal"
                variant="outline"
                disabled={passwordPending}
                onClick={extend}
              >
                1 min left · Get more time
              </Button>
            )}
          </div>
        )}
        {children && (
          <div className="flex items-center gap-3 text-sm text-secondary">
            <span className="h-px flex-1 bg-border" />
            Or use your password
            <span className="h-px flex-1 bg-border" />
          </div>
        )}
      </div>
      {children && (
        <fieldset disabled={checking} className="min-w-0">
          {children}
        </fieldset>
      )}
    </>
  )
}
