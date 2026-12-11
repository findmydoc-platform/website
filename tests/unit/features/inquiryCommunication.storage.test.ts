import { describe, expect, it, vi } from 'vitest'

import {
  buildInquiryAttachmentContentDisposition,
  createS3InquiryAttachmentStorage,
} from '@/features/inquiryCommunication/storage'

describe('inquiry attachment upload expiration', () => {
  it('only signs for the remaining reservation time after a slow reservation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-20T12:02:30.750Z'))
    try {
      const { url } = await createS3InquiryAttachmentStorage().createUpload({
        draftObjectKey: 'synthetic/draft/attachment',
        expiresAt: '2026-10-20T12:15:00.500Z',
        mimeType: 'application/pdf',
        sizeBytes: 64,
      })
      const params = new URL(url).searchParams
      expect(params.get('X-Amz-Date')).toBe('20261020T120230Z')
      expect(params.get('X-Amz-Expires')).toBe('750')
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('inquiry attachment response headers', () => {
  it('builds safe ASCII and RFC 5987 file-name parameters', () => {
    const header = buildInquiryAttachmentContentDisposition('inline', `Befund O'Brien (final).pdf`)

    expect(header).toBe(
      `inline; filename="Befund O_Brien _final_.pdf"; filename*=UTF-8''Befund%20O%27Brien%20%28final%29.pdf`,
    )
  })

  it('keeps unicode only in the percent-encoded parameter and neutralizes quotes', () => {
    const header = buildInquiryAttachmentContentDisposition('attachment', 'Ärztlicher "Befund".pdf')

    expect(header).toContain('filename="_rztlicher _Befund_.pdf"')
    expect(header).toContain("filename*=UTF-8''%C3%84rztlicher%20_Befund_.pdf")
  })

  it.each(['bad\r\nname.pdf', 'bad\u0000name.pdf', 'bad\u007fname.pdf'])(
    'rejects control characters in %s',
    (fileName) => {
      expect(() => buildInquiryAttachmentContentDisposition('attachment', fileName)).toThrow(/invalid/i)
    },
  )
})
