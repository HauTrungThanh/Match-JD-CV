import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCvPages, parseJdPages } from '../documents/structured.mjs'
import { ingestCv } from '../documents/ingestion.mjs'
import { cvPdf } from './helpers/pdf.mjs'
import { unicodePdf } from './helpers/unicode-pdf.mjs'

test('Vietnamese and English structured text retain exact evidence and unknown != zero', () => {
  const vietnamese = 'Họ tên: Ứng viên tổng hợp\nEmail: synthetic@example.invalid\nKỹ năng: React.js, AWS, React.js\nKinh nghiệm làm việc\nLập trình viên 01/2022 - hiện tại\nHọc vấn\nCử nhân công nghệ thông tin\nChứng chỉ\nAWS Cloud Practitioner\nDự án\nNền tảng thử nghiệm\nNgoại ngữ: Tiếng Việt, English'
  const parsed = parseCvPages([vietnamese], { documentId: 'synthetic', at: '2026-11-29T00:00:00Z' })
  assert.equal(parsed.personal.name.value, 'Ứng viên tổng hợp')
  assert.equal(parsed.personal.phone, null)
  assert.deepEqual(parsed.skills.map((x) => x.value), ['React.js', 'AWS'])
  assert.equal(parsed.experience[0].period.start.year, 2022)
  assert.equal(parsed.experience[0].period.current, true)
  assert.equal(parsed.declaredExperienceYears, null)
  assert.ok(parsed.education[0].text.includes('Cử nhân'))
  assert.ok(parsed.certifications[0].text.includes('AWS'))
  assert.ok(parsed.projects[0].text.includes('Nền tảng'))
  assert.equal(parsed.languages.length, 2)
  function verify(node) {
    if (!node || typeof node !== 'object') return
    if (node.evidence) for (const span of Array.isArray(node.evidence) ? node.evidence : [node.evidence]) {
      assert.equal(parsed.normalizedText.slice(span.start, span.end), span.quote)
    }
    for (const value of Object.values(node)) if (value && typeof value === 'object') verify(value)
  }
  verify(parsed)
  const english = parseCvPages(['Name: Synthetic Example\nSkills: Python, PostgreSQL\nWork experience\nEngineer 02/2020 - 02/2022\nSummary: 3 years of experience.'])
  assert.equal(english.declaredExperienceYears.value, 3)
  assert.equal(english.experience[0].period.end.month, 2)
  const absent = parseCvPages(['An unstructured document without relevant sections.'])
  assert.equal(absent.personal.name, null)
  assert.equal(absent.skills, null)
  assert.equal(absent.experience, null)
  assert.equal(absent.declaredExperienceYears, null)
  assert.ok(absent.warnings.includes('missing-experience-section'))
  assert.equal('gender' in parsed.personal, false)
  assert.equal('age' in parsed.personal, false)
  assert.throws(() => parseCvPages(['x'.repeat(120_001)]), /limit/)
})

test('PDF pipeline really extracts synthetic text; unreadable/low text preserves manual state', async () => {
  const valid = await ingestCv(new Uint8Array(await cvPdf('Built Python services with PostgreSQL and AWS for synthetic projects.').arrayBuffer()), 'synthetic-v1')
  assert.equal(valid.processingState, 'Completed')
  assert.match(valid.parsed.normalizedText, /Python services/)
  const empty = await ingestCv(new Uint8Array(await cvPdf(' ').arrayBuffer()), 'synthetic-empty')
  assert.equal(empty.processingState, 'Failed')
  assert.equal(empty.processingError, 'no-readable-text')
  assert.equal(empty.parsed, null)
})

test('JD fields are suggestions with evidence, never a publication decision or internal rubric', () => {
  const parsed = parseJdPages(['Vị trí: Backend Developer\nCông ty: Synthetic Company\nĐịa điểm: Hồ Chí Minh\nNhiệm vụ\nXây dựng API\nYêu cầu: Python, PostgreSQL\nƯu tiên: AWS\nQuyền lợi\nĐào tạo hàng tháng'])
  assert.equal(parsed.fields.title.value, 'Backend Developer')
  assert.equal(parsed.fields.salary, null)
  assert.equal(parsed.requirements.length, 1)
  assert.equal(parsed.preferredSkills[0].value, 'AWS')
  assert.ok(parsed.warnings.includes('hr-confirmation-required'))
  assert.equal('criteria' in parsed, false)
  assert.equal('publishedAt' in parsed, false)
})

test('real Vietnamese PDF Unicode extraction and page bound before extraction', async () => {
  const result = await ingestCv(unicodePdf(['Họ tên: Ứng viên tổng hợp', 'Kỹ năng: React.js, AWS', 'Học vấn', 'Cử nhân công nghệ thông tin']), 'synthetic-vi')
  assert.equal(result.processingState, 'Completed')
  assert.equal(result.parsed.personal.name.value, 'Ứng viên tổng hợp')
  assert.deepEqual(result.parsed.skills.map((s) => s.value), ['React.js', 'AWS'])
  const oversized = await ingestCv(unicodePdf(['Synthetic document with enough text to be readable.'], 41), 'synthetic-pages')
  assert.equal(oversized.processingState, 'Failed')
  assert.equal(oversized.processingError, 'page-limit')
})
