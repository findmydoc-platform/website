import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PriceSummary } from '@/components/molecules/PriceSummary'
import { RatingSummary } from '@/components/molecules/RatingSummary'

describe('summary molecules', () => {
  it('renders PriceSummary with label and formatted currency', () => {
    const markup = renderToStaticMarkup(
      React.createElement(PriceSummary, {
        priceFrom: { label: 'From', value: 7500, currency: 'EUR' },
        locale: 'de-DE',
      }),
    )

    expect(markup).toContain('From')
    expect(markup.replace(/[\u00a0\u202f]/g, ' ')).toContain('7.500 €')
  })

  it('renders RatingSummary with value and count', () => {
    const markup = renderToStaticMarkup(
      React.createElement(RatingSummary, {
        value: 4.5,
        count: 120,
      }),
    )

    expect(markup).toContain('4.5')
    expect(markup).toContain('(120)')
  })
})
