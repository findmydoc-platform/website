import { describe, expect, it } from 'vitest'

import { normalizePlaybackRate } from '@/components/molecules/ImmersiveVideoHero/logic'

describe('normalizePlaybackRate', () => {
  it('uses default when value is missing', () => {
    expect(normalizePlaybackRate(undefined)).toBe(1)
  })

  it('clamps the value into supported boundaries', () => {
    expect(normalizePlaybackRate(0.4)).toBe(0.5)
    expect(normalizePlaybackRate(1.3)).toBe(1.2)
    expect(normalizePlaybackRate(0.88)).toBe(0.88)
  })
})
