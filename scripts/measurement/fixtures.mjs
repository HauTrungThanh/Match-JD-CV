export function syntheticPdf(kind, targetBytes = 128 * 1024) {
  const text = kind === 'keyword' ? 'Skills include Python and PostgreSQL. Synthetic applicant for a controlled benchmark.' :
    'Built Python services and deployed PostgreSQL databases. Synthetic applicant for a controlled benchmark.'
  const content = kind === 'image' ? 'q 128 0 0 128 72 600 cm /Im1 Do Q' :
    `BT /F1 12 Tf 72 700 Td (${text}) Tj ET`
  const resources = kind === 'image' ? '/XObject << /Im1 5 0 R >>' : '/Font << /F1 5 0 R >>'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << ${resources} >> /Contents 4 0 R >>`,
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    kind === 'image' ? '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 3 >>\nstream\n80>\nendstream' :
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf)
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const xref = Buffer.byteLength(pdf)
  const trailer = `xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  let padding = targetBytes - Buffer.byteLength(pdf + trailer)
  let finalTrailer = trailer.replace(`startxref\n${xref}\n`, `startxref\n${xref + padding}\n`)
  padding = targetBytes - Buffer.byteLength(pdf + finalTrailer)
  finalTrailer = trailer.replace(`startxref\n${xref}\n`, `startxref\n${xref + padding}\n`)
  if (padding < 2) throw new Error('PDF target size too small')
  return Buffer.from(pdf + '%' + 'x'.repeat(padding - 2) + '\n' + finalTrailer)
}

