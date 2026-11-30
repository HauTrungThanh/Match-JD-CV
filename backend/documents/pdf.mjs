import { extractText, getDocumentProxy } from 'unpdf'

export class PdfParseError extends Error {
  constructor(code) { super(code); this.code = code }
}
export async function pdfPages(bytes) {
  let document
  try {
    document = await getDocumentProxy(new Uint8Array(bytes), { isEvalSupported: false, maxImageSize: 16_777_216, stopAtErrors: true })
    if (document.numPages > 40) throw new PdfParseError('page-limit')
    const { text } = await extractText(document, { mergePages: false })
    const pages = Array.isArray(text) ? text : [text]
    if (pages.join('\n').length > 120_000) throw new PdfParseError('text-limit')
    if (pages.join(' ').trim().length < 30) throw new PdfParseError('no-readable-text')
    return pages
  } catch (error) {
    if (error instanceof PdfParseError) throw error
    throw new PdfParseError('unreadable-pdf')
  } finally { await document?.loadingTask.destroy().catch(() => {}) }
}
