import { pdfPages } from './pdf.mjs'
import { docxPages } from './docx.mjs'

export const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
export const sourceTypeForName = (name = '') => name.toLowerCase().endsWith('.docx') ? 'docx' : 'pdf'
export const mimeForName = (name) => sourceTypeForName(name) === 'docx' ? docxMime : 'application/pdf'
export const documentPages = (bytes, sourceType) => sourceType === 'docx' ? docxPages(bytes) : pdfPages(bytes)
export function sourceMetadata(parsed, sourceType) {
  if (sourceType !== 'docx') return parsed
  return { ...parsed, sourceType, extractionVersion: 'docx-text-v1', warnings: [...parsed.warnings, 'docx-text-only', 'docx-logical-pages'] }
}
export function privateDocumentResponse(file, name, download = false) {
  const extension = sourceTypeForName(name), filename = encodeURIComponent(name).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16))
  return new Response(file.bytes, { headers: {
    'Cache-Control': 'no-store', 'Content-Type': mimeForName(name), 'Content-Length': String(file.size),
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
    'Content-Disposition': `${download || extension === 'docx' ? 'attachment' : 'inline'}; filename="cv.${extension}"; filename*=UTF-8''${filename}`,
  } })
}
