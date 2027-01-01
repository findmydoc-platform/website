import type { ReactNode } from 'react'
import { Alert } from '@/components/atoms/alert'
import { Logo } from '@/components/molecules/Logo/Logo'
import * as LoginForm from '@/components/organisms/Auth/LoginForm'
import { CookieConsentLauncherSlot } from '@/features/cookieConsent/CookieConsentLauncherSlot.client'
import { WorkspaceSignIn } from './WorkspaceSignIn'

type StaffLoginViewProps = {
  redirectPath: string
  google: boolean
  password: boolean
  showPreviewLogo?: boolean
  showPreviewBadge?: boolean
  statusMessage?: string
  statusVariant?: 'success' | 'info' | 'warning'
  children?: ReactNode
}

export function StaffLoginView({
  redirectPath,
  google,
  password,
  showPreviewLogo,
  showPreviewBadge,
  statusMessage,
  statusVariant,
  children,
}: StaffLoginViewProps) {
  const passwordForm = password ? (
    <LoginForm.Form>
      <LoginForm.EmailField placeholder="staff@example.com" />
      <LoginForm.PasswordField forgotPasswordHref="/auth/password/reset" />
      <LoginForm.SubmitButton>Sign in</LoginForm.SubmitButton>
    </LoginForm.Form>
  ) : null

  return (
    <div className="flex min-h-svh flex-col">
      <div className="flex flex-1 flex-col items-center justify-start gap-5 px-6 pt-6 md:justify-center md:gap-6 md:px-10 md:pt-10">
        {showPreviewLogo ? (
          <Logo loading="eager" priority="high" className="h-16" showPreviewBadge={showPreviewBadge} />
        ) : null}
        <LoginForm.Root userTypes="platform" redirectPath={redirectPath} className="w-full max-w-md">
          <LoginForm.Header title="Platform Login" description="Sign in to the platform administration area" />
          <LoginForm.Status message={statusMessage} variant={statusVariant} />
          {children}
          {google ? <WorkspaceSignIn redirectPath={redirectPath}>{passwordForm}</WorkspaceSignIn> : passwordForm}
          {!google && !password && (
            <Alert variant="warning">Staff sign-in is unavailable. Please try again later.</Alert>
          )}
        </LoginForm.Root>
      </div>
      <CookieConsentLauncherSlot />
    </div>
  )
}
