import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { FormSubmissionError, submitFormData } from '@/utilities/submitForm'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

describe('submitFormData', () => {
  let originalEnv: NodeJS.ProcessEnv

  beforeEach(() => {
    originalEnv = { ...process.env }
    mockFetch.mockClear()
  })

  afterEach(() => {
    process.env = originalEnv
    vi.clearAllMocks()
  })

  it('should submit form data successfully', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({
        id: 'submission-123',
        message: 'Form submitted successfully',
      }),
    }

    mockFetch.mockResolvedValue(mockResponse)
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://example.com'

    const formData = {
      formId: 'contact-form-id',
      values: {
        name: 'John Doe',
        email: 'john@example.com',
        message: 'Hello, this is a test message',
      },
    }

    const result = await submitFormData(formData)

    expect(mockFetch).toHaveBeenCalledExactlyOnceWith('https://example.com/api/form-submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        form: 'contact-form-id',
        submissionData: [
          { field: 'name', value: 'John Doe' },
          { field: 'email', value: 'john@example.com' },
          { field: 'message', value: 'Hello, this is a test message' },
        ],
      }),
    })

    expect(result).toEqual({
      id: 'submission-123',
      message: 'Form submitted successfully',
    })
  })

  it('keeps server-prepared deployment access and application authentication on the same origin', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://configured.example.com'
    mockFetch.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ id: 'submission-preview' }),
    })

    await submitFormData({
      formId: 'contact-form-id',
      requestContext: {
        origin: 'https://generated-preview.vercel.app',
        headers: {
          authorization: 'Bearer verified-token',
          cookie: 'sb-project-auth-token=verified-session',
          'x-vercel-trusted-oidc-idp-token': 'website-current-invocation',
        },
      },
      values: { name: 'Jane Doe' },
    })

    expect(mockFetch).toHaveBeenCalledWith('https://generated-preview.vercel.app/api/form-submissions', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer verified-token',
        'Content-Type': 'application/json',
        Cookie: 'sb-project-auth-token=verified-session',
        'x-vercel-trusted-oidc-idp-token': 'website-current-invocation',
      },
      body: JSON.stringify({
        form: 'contact-form-id',
        submissionData: [{ field: 'name', value: 'Jane Doe' }],
      }),
    })
  })

  it('should transform values to string format and collapse nullish values', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://example.com'
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({ success: true }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    const formData = {
      formId: 'test-form',
      values: {
        age: 25,
        isSubscribed: true,
        score: 98.5,
        items: null,
        description: undefined,
      },
    }

    await submitFormData(formData)

    expect(mockFetch).toHaveBeenCalledExactlyOnceWith('https://example.com/api/form-submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        form: 'test-form',
        submissionData: [
          { field: 'age', value: '25' },
          { field: 'isSubscribed', value: 'true' },
          { field: 'score', value: '98.5' },
          { field: 'items', value: '' },
          { field: 'description', value: '' },
        ],
      }),
    })
  })

  it('should use empty server URL when environment variable not set', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = ''

    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({ success: true }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    await submitFormData({
      formId: 'test-form',
      values: { name: 'Test' },
    })

    expect(mockFetch).toHaveBeenCalledWith('/api/form-submissions', expect.any(Object))
  })

  it('should trim trailing slash from server URL to avoid double slashes', async () => {
    process.env.NEXT_PUBLIC_SERVER_URL = 'https://example.com/'

    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({ success: true }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    await submitFormData({
      formId: 'test-form',
      values: { name: 'Test' },
    })

    expect(mockFetch).toHaveBeenCalledWith('https://example.com/api/form-submissions', expect.any(Object))
  })

  it.each([
    { status: 400, response: { error: 'Validation failed' }, message: 'Validation failed' },
    { status: 500, response: { error: 'Server Error' }, message: 'Server Error' },
    { status: 400, response: { message: 'Bad Request' }, message: 'Bad Request' },
  ])('should preserve HTTP $status with message "$message"', async ({ status, response, message }) => {
    mockFetch.mockResolvedValue({
      ok: false,
      status,
      json: vi.fn().mockResolvedValue(response),
    })

    const submission = submitFormData({
      formId: 'test-form',
      values: { name: 'Test' },
    })

    await expect(submission).rejects.toBeInstanceOf(FormSubmissionError)
    await expect(submission).rejects.toMatchObject({ status, message })
  })

  it('should expose upstream status through FormSubmissionError', async () => {
    const mockResponse = {
      ok: false,
      status: 422,
      json: vi.fn().mockResolvedValue({
        error: 'Invalid form payload',
      }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    await expect(
      submitFormData({
        formId: 'test-form',
        values: { name: 'Test' },
      }),
    ).rejects.toMatchObject({
      message: 'Invalid form payload',
      name: 'FormSubmissionError',
      status: 422,
    } satisfies Pick<FormSubmissionError, 'message' | 'name' | 'status'>)
  })

  it('should throw generic error when response has no error details', async () => {
    const mockResponse = {
      ok: false,
      status: 500,
      json: vi.fn().mockResolvedValue({}),
    }

    mockFetch.mockResolvedValue(mockResponse)

    await expect(
      submitFormData({
        formId: 'test-form',
        values: { name: 'Test' },
      }),
    ).rejects.toThrow('Form submission failed: 500')
  })

  it('should handle JSON parsing errors in error response', async () => {
    const mockResponse = {
      ok: false,
      status: 422,
      json: vi.fn().mockRejectedValue(new Error('Invalid JSON')),
    }

    mockFetch.mockResolvedValue(mockResponse)

    await expect(
      submitFormData({
        formId: 'test-form',
        values: { name: 'Test' },
      }),
    ).rejects.toThrow('Form submission failed: 422')
  })

  it('should handle network errors', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'))

    await expect(
      submitFormData({
        formId: 'test-form',
        values: { name: 'Test' },
      }),
    ).rejects.toThrow('Network error')
  })

  it('should handle empty values object', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({ success: true }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    await submitFormData({
      formId: 'test-form',
      values: {},
    })

    const callArgs = mockFetch.mock.calls[0]!
    const body = JSON.parse((callArgs[1] as unknown as { body: string }).body)

    expect(body.submissionData).toEqual([])
  })

  it('should handle values with special characters', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({ success: true }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    const formData = {
      formId: 'test-form',
      values: {
        'field-with-dashes': 'value with spaces',
        field_with_underscores: 'value@with#special$chars',
        'unicode-field': 'café naïve résumé',
      },
    }

    await submitFormData(formData)

    const callArgs = mockFetch.mock.calls[0]!
    const body = JSON.parse((callArgs[1] as unknown as { body: string }).body)

    expect(body.submissionData).toEqual([
      { field: 'field-with-dashes', value: 'value with spaces' },
      { field: 'field_with_underscores', value: 'value@with#special$chars' },
      { field: 'unicode-field', value: 'café naïve résumé' },
    ])
  })

  it('should handle large form data', async () => {
    const mockResponse = {
      ok: true,
      json: vi.fn().mockResolvedValue({ success: true }),
    }

    mockFetch.mockResolvedValue(mockResponse)

    const values: Record<string, string> = {}
    for (let i = 0; i < 100; i++) {
      values[`field_${i}`] = `value_${i}`.repeat(10)
    }

    await submitFormData({
      formId: 'large-form',
      values,
    })

    const callArgs = mockFetch.mock.calls[0]!
    const body = JSON.parse((callArgs[1] as unknown as { body: string }).body)

    expect(body.submissionData).toHaveLength(100)
    expect(body.submissionData[0]).toEqual({
      field: 'field_0',
      value: 'value_0'.repeat(10),
    })
  })
})
