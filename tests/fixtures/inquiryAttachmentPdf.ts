import { createHash } from 'node:crypto'

const size = 5 * 1024 * 1024

/** A valid PDF with uncompressed synthetic image data, sized at the attachment limit. */
export function createInquiryAttachmentLimitPdf(seed = 'registered attachment HTTP') {
  const width = 1024
  const height = 5118
  const pixels = createHash('shake256', { outputLength: width * height })
    .update(seed)
    .digest()
  const page = 'q 200 0 0 200 0 0 cm /Image1 Do Q\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /XObject << /Image1 5 0 R >> >> >>',
    `<< /Length ${page.length} >>\nstream\n${page}endstream`,
    Buffer.concat([
      Buffer.from(
        `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${pixels.length} >>\nstream\n`,
      ),
      pixels,
      Buffer.from('\nendstream'),
    ]),
  ]
  const header = Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')
  const parts = [header]
  const offsets = ['0000000000 65535 f \n']
  let length = header.length
  for (const [index, object] of objects.entries()) {
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), Buffer.from(object), Buffer.from('\nendobj\n')])
    offsets.push(`${String(length).padStart(10, '0')} 00000 n \n`)
    parts.push(part)
    length += part.length
  }
  const footer = Buffer.from(
    `xref\n0 ${offsets.length}\n${offsets.join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`,
  )
  // Whitespace before the trailer keeps the document length exact without relying on trailing data.
  const padding = Buffer.alloc(size - length - footer.length, 32)
  const adjustedFooter = Buffer.from(footer.toString().replace(`\n${length}\n`, `\n${length + padding.length}\n`))
  return Buffer.concat([...parts, padding, adjustedFooter])
}
