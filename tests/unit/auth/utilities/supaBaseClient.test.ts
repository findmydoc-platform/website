import { createBrowserClient } from '@supabase/ssr'
import { afterEach, expect, it, vi } from 'vitest'
import { createClient } from '@/auth/utilities/supaBaseClient'

vi.mock('@supabase/ssr', () => ({ createBrowserClient: vi.fn() }))

afterEach(() => {
  vi.unstubAllEnvs()
})

it('keeps URL credentials out of the browser session until the invitation flow verifies them', () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'offline')
  createClient()
  expect(createBrowserClient).toHaveBeenCalledWith(
    'https://example.supabase.co',
    'offline',
    expect.objectContaining({ auth: expect.objectContaining({ detectSessionInUrl: false }) }),
  )
})
