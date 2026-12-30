'use server'

import { createClient } from '@/auth/utilities/supaBaseServer'
import { workspaceRuntime } from '@/auth/workspace/configuration'

export async function signOutAction(): Promise<boolean> {
  try {
    if (workspaceRuntime()) {
      const { logoutWorkspace } = await import('@/auth/workspace/signOut')
      const revoked = await logoutWorkspace(async () => {
        const [{ getPayload }, { default: config }] = await Promise.all([import('payload'), import('@payload-config')])
        return getPayload({ config })
      })
      if (revoked) return true
    }
    const supabase = await createClient()
    const { error } = await supabase.auth.signOut()
    if (!error) return true
  } catch {}

  return false
}
