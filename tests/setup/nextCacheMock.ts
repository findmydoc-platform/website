import { vi } from 'vitest'

const cacheMocks = vi.hoisted(() => ({
  revalidateTag: vi.fn(() => undefined),
  revalidatePath: vi.fn(() => undefined),
  unstable_cache: vi.fn((fn) => fn),
}))

vi.mock('next/cache', () => cacheMocks)
vi.mock('next/cache.js', () => cacheMocks)
