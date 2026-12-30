import React from 'react'
import '@testing-library/jest-dom'
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type TweenLike = { kill: () => void }

type GsapToVars = {
  current: number
  duration?: number
  ease?: string
  onUpdate?: () => void
  onComplete?: () => void
}

const gsapMocks = vi.hoisted(() => {
  const toMock = vi.fn((target: { current: number }, vars: GsapToVars): TweenLike => {
    target.current = vars.current
    vars.onUpdate?.()
    vars.onComplete?.()
    return { kill: () => undefined }
  })

  return { toMock }
})

vi.mock('gsap', () => ({
  default: {
    to: gsapMocks.toMock,
  },
}))

import { BadgeCheck, FileText, Hospital, MapPin } from 'lucide-react'

import { TrustQualitySection } from '@/components/organisms/TrustQualitySection'

const createMatchMedia = (prefersReducedMotion: boolean) => {
  return ((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? prefersReducedMotion : false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia
}

describe('TrustQualitySection', () => {
  const originalMatchMedia = window.matchMedia
  const originalIntersectionObserver = window.IntersectionObserver

  beforeEach(() => {
    window.matchMedia = createMatchMedia(false)
    window.IntersectionObserver = undefined as unknown as typeof window.IntersectionObserver
  })

  afterEach(() => {
    window.matchMedia = originalMatchMedia
    window.IntersectionObserver = originalIntersectionObserver
    gsapMocks.toMock.mockClear()
  })

  it('supports section-level locale for numeric stats', async () => {
    render(
      <TrustQualitySection
        title="Comparison details for scenario 554"
        subtitle="Synthetic comparison introduction for scenario 554."
        detailsLabel="Vergleich 554"
        numberLocale="de-DE"
        stats={[
          { value: 1200, suffix: '+', label: 'verified clinics', Icon: Hospital },
          { value: 48, label: 'treatment types', Icon: BadgeCheck },
          { value: 12, label: 'cities', Icon: MapPin },
          { value: 86, label: 'price entries', Icon: FileText },
        ]}
        badges={['Verified clinic profiles', 'Fixture badge 772']}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Comparison details for scenario 554' })).toBeInTheDocument()
    expect(screen.getByText('Synthetic comparison introduction for scenario 554.')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getAllByText('1.200+')[0]).toBeInTheDocument()
    })

    expect(screen.getByRole('list', { name: 'Comparison details for scenario 554' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Vergleich 554' })).toBeInTheDocument()
    expect(screen.getAllByText('86')[0]).toBeInTheDocument()
    expect(screen.getByText('Fixture badge 772')).toBeInTheDocument()
  })

  it('allows per-stat locale overrides', async () => {
    render(
      <TrustQualitySection
        title="Comparison details for scenario 554"
        numberLocale="de-DE"
        stats={[{ value: 1200, suffix: '+', label: 'verified clinics', Icon: Hospital, locale: 'en-US' }]}
      />,
    )

    await waitFor(() => {
      expect(screen.getAllByText('1,200+')[0]).toBeInTheDocument()
    })
  })
})
