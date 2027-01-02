import '@testing-library/jest-dom'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DisclaimerNotice } from '@/components/molecules/DisclaimerNotice'

describe('DisclaimerNotice', () => {
  const copy = 'Synthetic disclaimer content for fixture 934.'

  it('renders route note copy without internal design guidance by default', () => {
    render(<DisclaimerNotice routeLabel="Fixture route 572" copy={copy} variant="inline-note" size="compact" />)

    expect(screen.getByText(copy)).toBeInTheDocument()
    expect(screen.getByText('Fixture route 572')).toBeInTheDocument()
  })

  it('keeps standalone route notes to icon and copy only', () => {
    render(<DisclaimerNotice routeLabel="Fixture route 572" copy={copy} variant="inline-note" standalone={true} />)

    expect(screen.getByRole('complementary')).toHaveAccessibleName('Fixture route 572')
    expect(screen.getByText(copy)).toBeInTheDocument()
    expect(screen.queryByText('Fixture route 572')).not.toBeInTheDocument()
  })

  it('keeps collapsible disclosure text hidden until expanded', () => {
    render(<DisclaimerNotice routeLabel="Fixture route 572" copy={copy} variant="collapsible-disclosure" />)

    expect(screen.queryByText(copy)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Fixture route 572' }))

    expect(screen.getByText(copy)).toBeInTheDocument()
  })
})
