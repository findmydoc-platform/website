// @vitest-environment jsdom
import '@testing-library/jest-dom'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const formState = vi.hoisted(() => ({
  fields: {} as Record<string, { value?: unknown }>,
  operation: 'create' as 'create' | 'update',
}))

vi.mock('@payloadcms/ui', () => ({
  FieldError: ({ message, showError }: { message?: string; showError?: boolean }) =>
    showError ? <span>{message}</span> : null,
  useFormFields: (selector: (context: [Record<string, { value?: unknown }>, unknown]) => unknown) =>
    selector([formState.fields, undefined]),
  useOperation: () => formState.operation,
}))

import { ReviewCreationRequirementError } from '@/app/(payload)/components/ReviewCreationRequirementError'

describe('ReviewCreationRequirementError', () => {
  beforeEach(() => {
    formState.fields = {}
    formState.operation = 'create'
  })

  it('renders the create-only patient requirement at the field', () => {
    const { container } = render(<ReviewCreationRequirementError path="patient" />)
    expect(container.querySelector('p')).toBeVisible()
  })

  it('does not add the create-only error during updates', () => {
    formState.operation = 'update'

    const { container } = render(<ReviewCreationRequirementError path="patient" />)
    expect(container.querySelector('p')).not.toBeInTheDocument()
  })
})
