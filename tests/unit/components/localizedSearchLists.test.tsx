import '@testing-library/jest-dom'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { Combobox } from '@/components/atoms/combobox'
import { ClinicInquiryPicker } from '@/components/organisms/ClinicProfile/ClinicInquiryPicker'
import { ClinicProfileCopyContext } from '@/components/organisms/ClinicProfile/clinicProfileCopy'
import { getClinicProfileCopy } from '@/stories/fixtures/clinicProfileCopy'
import { stubResizeObserver } from '../helpers/resizeObserver'

beforeEach(() => {
  stubResizeObserver()
  vi.stubGlobal('scrollBy', vi.fn())
  HTMLElement.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

it('names the open search results after their field', () => {
  render(
    <Combobox
      options={[{ label: 'Option A', value: '1' }]}
      value=""
      onValueChange={vi.fn()}
      ariaLabel="Testgebiet"
      placeholder="Bitte wählen"
      searchPlaceholder="Suchen"
    />,
  )
  fireEvent.click(screen.getByRole('combobox'))
  expect(screen.getByRole('listbox')).toHaveAccessibleName('Testgebiet')
})

it.each(['doctor', 'treatment'] as const)('names the inquiry %s list with the localized picker label', (kind) => {
  const label = kind === 'doctor' ? 'Praxisteam' : 'Testangebot'
  render(
    <ClinicProfileCopyContext.Provider value={getClinicProfileCopy('de')}>
      <ClinicInquiryPicker
        id={kind}
        kind={kind}
        label={label}
        options={[{ id: '1', name: 'Option A' }]}
        value=""
        describedBy=""
        invalid={false}
        onChange={vi.fn()}
      />
    </ClinicProfileCopyContext.Provider>,
  )
  fireEvent.click(screen.getByRole('combobox', { name: label }))
  expect(screen.getByRole('listbox')).toHaveAccessibleName(label)
})
