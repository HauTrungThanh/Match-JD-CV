import { documentPages, sourceMetadata } from './formats.mjs'
import { cvParserVersion, parseCvPages } from './structured.mjs'

// Synchronous fallback when durable document processing is disabled. Preserve original file.
export async function ingestCv(bytes, versionId, sourceType = 'pdf') {
  try {
    const parsed = sourceMetadata(parseCvPages(await documentPages(bytes, sourceType), { documentId: versionId }), sourceType)
    if (Buffer.byteLength(JSON.stringify(parsed)) > 1536 * 1024) return { parsed: null, processingState: 'Failed', parserVersion: cvParserVersion, processingError: 'text-limit' }
    return { parsed, processingState: 'Completed', parserVersion: cvParserVersion, processingError: null }
  } catch (error) {
    return { parsed: null, processingState: 'Failed', parserVersion: cvParserVersion,
      processingError: ['page-limit', 'text-limit', 'no-readable-text', 'unreadable-pdf', 'unreadable-docx', 'unsafe-docx', 'docx-expansion-limit'].includes(error.code) ? error.code : 'parse-failed' }
  }
}
