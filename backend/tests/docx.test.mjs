import test from 'node:test'
import assert from 'node:assert/strict'
import { docxPages, crc32, validateDocx } from '../documents/docx.mjs'
import { ingestCv } from '../documents/ingestion.mjs'
import { syntheticDocx, zip, types, wordXml } from './helpers/docx.mjs'

test('synthetic Vietnamese/English DOCX retains body text, Unicode and exact structured evidence with logical-page warnings', async () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926)
  for (const lines of [
    ['Họ tên: Ứng viên tổng hợp', 'Kỹ năng: React.js, JavaScript, AWS', 'Học vấn', 'Cử nhân Công nghệ thông tin'],
    ['Name: Synthetic Candidate', 'Skills: React.js, JavaScript, AWS', 'Education', 'Bachelor of Information Technology'],
  ]) {
    const bytes = syntheticDocx(lines)
    assert.equal(validateDocx(bytes), true)
    assert.deepEqual(await docxPages(bytes), [lines.join('\n')])
    const result = await ingestCv(bytes, 'synthetic-version', 'docx')
    assert.equal(result.processingState, 'Completed')
    assert.equal(result.parsed.sourceType, 'docx')
    assert.equal(result.parsed.extractionVersion, 'docx-text-v1')
    assert.ok(result.parsed.warnings.includes('docx-logical-pages'))
    for (const skill of result.parsed.skills) assert.equal(result.parsed.normalizedText.slice(skill.evidence.start, skill.evidence.end), skill.evidence.quote)
  }
  const body = '<w:p><w:r><w:t>Visible synthetic body content with enough text.</w:t></w:r><w:del><w:r><w:delText>Deleted secret synthetic text</w:delText></w:r></w:del><w:r><w:instrText>External field instruction</w:instrText><w:br w:type="page"/><w:t>Second logical page, not rendered Word page.</w:t></w:r></w:p>'
  const pages = await docxPages(zip([['[Content_Types].xml', types], ['word/document.xml', wordXml(body)]]))
  assert.equal(pages.length, 2); assert.equal(pages.join('').includes('Deleted'), false); assert.equal(pages.join('').includes('instruction'), false)
})

test('DOCX rejects traversal, duplicate/macro/encrypted archives, expansion bombs, CRC/truncation and malformed/DTD XML', async () => {
  const base = ['Synthetic body content with enough text for safe document extraction.']
  for (const path of ['../escape', '/absolute', 'word/../../escape', 'word\\escape', 'C:escape', 'word/vbaProject.bin', 'word/embeddings/object.bin', 'WORD/DOCUMENT.XML']) {
    assert.throws(() => validateDocx(syntheticDocx(base, [[path, 'unsafe']])), /unsafe-docx/)
  }
  assert.throws(() => validateDocx(syntheticDocx(base, [['huge.txt', 'x'.repeat(200_000)]])), /docx-expansion-limit/)
  const macroTypes = types.replace('wordprocessingml.document.main+xml', 'wordprocessingml.template.macroEnabledTemplate.main+xml')
  assert.throws(() => validateDocx(zip([['[Content_Types].xml', macroTypes], ['word/document.xml', wordXml('<w:p/>')]])), /unsafe-docx/)
  const good = syntheticDocx(base), central = good.readUInt32LE(good.length - 6)
  const encrypted = Buffer.from(good); encrypted.writeUInt16LE(0x801, 6); encrypted.writeUInt16LE(0x801, central + 8)
  assert.throws(() => validateDocx(encrypted), /unsafe-docx/)
  const corrupt = Buffer.from(good); corrupt.writeUInt32LE(123, 14); corrupt.writeUInt32LE(123, central + 16)
  assert.throws(() => validateDocx(corrupt), /unreadable-docx/)
  assert.throws(() => validateDocx(good.subarray(0, -3)), /unreadable-docx/)
  for (const document of ['<!DOCTYPE w:document [<!ENTITY external SYSTEM "file:///never-read">]>' + wordXml('<w:p><w:r><w:t>&external;</w:t></w:r></w:p>'), wordXml('<w:p><w:r><w:t>broken</w:p>')]) {
    await assert.rejects(docxPages(zip([['[Content_Types].xml', types], ['word/document.xml', document]])), /unsafe-docx|unreadable-docx/)
  }
  const failed = await ingestCv(zip([['[Content_Types].xml', types], ['word/document.xml', wordXml('<w:p/>')]]), 'v', 'docx')
  assert.equal(failed.processingState, 'Failed'); assert.equal(failed.processingError, 'no-readable-text')
})
