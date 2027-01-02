import { workspaceRuntime } from '@/auth/workspace/configuration'
import { LogoutStatus } from '../../_components/LogoutStatus.client'
import { signOutAction } from '../../logout/signOutAction'
import AdminLogout from './AdminLogout.client'

export default function LogoutPage() {
  if (!workspaceRuntime()) return <AdminLogout />
  return (
    <LogoutStatus
      title="Logging out..."
      description="Please wait while we sign you out."
      errorMessage="We could not confirm that you signed out. Please try again."
      retryLabel="Try again"
      signOutAction={signOutAction}
      exitPreviewPath={`/next/exit-preview?redirect=${encodeURIComponent('/admin/login')}`}
    />
  )
}
