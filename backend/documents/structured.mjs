import { normalizeSkillRows, taxonomy } from '../taxonomy/skills.mjs'
export const cvParserVersion = 'cv-sections-v2'
export const jdParserVersion = 'jd-sections-v2'
export const normalizeHeading = (value) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('đ', 'd').replaceAll('Đ', 'D').toLowerCase()
const clean = (text) => text.normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\r\n?/g, '\n')
const cvHeaders = {
  skills: ['skills', 'technical skills', 'ky nang', 'ky nang chuyen mon'],
  tools: ['tools', 'technologies', 'cong cu', 'cong nghe'],
  experience: ['experience', 'work experience', 'professional experience', 'kinh nghiem', 'kinh nghiem lam viec'],
  education: ['education', 'hoc van'], certifications: ['certifications', 'certificates', 'chung chi'],
  projects: ['projects', 'du an', 'du an ca nhan'], languages: ['languages', 'ngoai ngu'],
}
const jdHeaders = {
  responsibilities: ['responsibilities', 'duties', 'nhiem vu', 'cong viec', 'mo ta cong viec'],
  requirements: ['requirements', 'required skills', 'yeu cau', 'yeu cau ung vien', 'ky nang bat buoc'],
  preferred: ['nice to have', 'preferred skills', 'uu tien', 'ky nang uu tien'],
  benefits: ['benefits', 'quyen loi', 'phuc loi'],
}

export function documentText(pages, headers) {
  const cleaned = pages.map(clean)
  const text = cleaned.join('\n')
  if (text.length > 120_000) throw new RangeError('Document text limit')
  const boundaries = []
  let offset = 0
  for (const [index, page] of cleaned.entries()) { boundaries.push({ start: offset, end: offset + page.length, page: index + 1 }); offset += page.length + 1 }
  const evidence = (start, end) => ({ start, end, quote: text.slice(start, end), page: boundaries.find((p) => start >= p.start && start <= p.end)?.page ?? null, source: 'normalized-text' })
  const lines = []
  for (const match of text.matchAll(/[^\n]+/g)) {
    const line = match[0].trim()
    if (!line) continue
    const start = match.index + match[0].indexOf(line)
    lines.push({ text: line, start, end: start + line.length })
  }
  const sections = Object.fromEntries(Object.keys(headers).map((key) => [key, []]))
  let active = null
  for (const line of lines) {
    const colon = line.text.indexOf(':')
    const heading = normalizeHeading(colon >= 0 ? line.text.slice(0, colon) : line.text).trim().replace(/[:\s]+$/g, '')
    const section = Object.keys(headers).find((key) => headers[key].includes(heading))
    if (section) {
      active = section
      if (colon >= 0 && line.text.slice(colon + 1).trim()) {
        const content = line.text.slice(colon + 1).trim()
        const start = line.end - content.length
        sections[section].push({ text: content, evidence: evidence(start, line.end) })
      }
    } else if (active) {
      // A labelled unrelated field or unrecognized uppercase heading terminates a section.
      if (/^[\p{L}\s]{2,35}:/u.test(line.text) || (/^[\p{Lu}\s]{3,40}$/u.test(line.text) && line.text.length > 12)) active = null
      else sections[active].push({ text: line.text.replace(/^[-•]\s*/, ''), evidence: evidence(line.start, line.end) })
    }
  }
  for (const key of Object.keys(sections)) {
    const seen = new Set()
    sections[key] = sections[key].filter((row) => { const token = row.text.toLowerCase(); if (seen.has(token)) return false; seen.add(token); return true }).slice(0, 80)
  }
  const labelled = (labels) => {
    for (const line of lines) {
      const match = /^([^:]+):\s*(.+)$/.exec(line.text)
      if (match && labels.includes(normalizeHeading(match[1]).trim())) {
        const start = line.end - match[2].length
        return { value: match[2], evidence: evidence(start, line.end), method: 'explicit-label' }
      }
    }
    return null
  }
  return { text, lines, sections, evidence, labelled, pages: cleaned.length }
}

function sectionValues(rows) {
  if (!rows.length) return null
  const result = []
  const seen = new Set()
  for (const row of rows) for (const part of row.text.split(/[,;|•]/)) {
    const value = part.trim().replace(/^[-•]\s*/, '')
    if (!value || value.length > 80 || seen.has(value.toLowerCase())) continue
    seen.add(value.toLowerCase())
    const index = row.evidence.quote.indexOf(value)
    const start = row.evidence.start + Math.max(0, index)
    result.push({ value, evidence: { ...row.evidence, start, end: start + value.length, quote: value }, method: 'section-token' })
  }
  return result.slice(0, 80)
}

function period(value) {
  const match = /^(?:(0?[1-9]|1[0-2])[/.\-])?((?:19|20)\d{2})$/.exec(value)
  return match ? { year: Number(match[2]), month: match[1] ? Number(match[1]) : null } : null
}

export function parseCvPages(pages, { documentId = null, at = new Date().toISOString() } = {}) {
  const source = documentText(pages, cvHeaders)
  const { text, sections, labelled, evidence } = source
  const email = /[\w.!#$%&'*+/=?^`{|}~-]+@[\w.-]+\.[a-z]{2,}/i.exec(text)
  const declared = /(\d{1,2}(?:[.,]\d)?)\+?\s*(?:years?\s+(?:of\s+)?experience|nam\s+kinh nghiem)/.exec(normalizeHeading(text))
  const experiences = sections.experience.length ? sections.experience.map((row) => {
    const normalized = normalizeHeading(row.text)
    const range = /((?:(?:0?[1-9]|1[0-2])[/.\-])?(?:19|20)\d{2})\s*(?:–|—|-|to|den)\s*((?:(?:0?[1-9]|1[0-2])[/.\-])?(?:19|20)\d{2}|present|current|nay|hien tai)/.exec(normalized)
    return { ...row, period: range ? { start: period(range[1]), end: period(range[2]), current: /^(present|current|nay|hien tai)$/.test(range[2]) } : null }
  }) : null
  const warnings = ['heuristic-parser-review-required']
  for (const field of ['skills', 'experience', 'education']) if (!sections[field].length) warnings.push('missing-' + field + '-section')
  if (source.text.length < 100) warnings.push('limited-readable-text')
  return {
    schemaVersion: 1, kind: 'cv', documentId, parserVersion: cvParserVersion, parsedAt: at,
    normalizedText: text, pageCount: source.pages,
    personal: { name: labelled(['ho ten', 'ho va ten', 'full name', 'name']),
      email: email ? { value: email[0], evidence: evidence(email.index, email.index + email[0].length), method: 'explicit-text' } : null,
      phone: labelled(['phone', 'telephone', 'dien thoai', 'so dien thoai']), location: labelled(['location', 'dia diem', 'dia chi']) },
    skills: sectionValues(sections.skills), tools: sectionValues(sections.tools), experience: experiences,
    taxonomyVersion: taxonomy.version, normalizedSkills: normalizeSkillRows([...sections.skills, ...sections.tools]),
    declaredExperienceYears: declared && Number(declared[1].replace(',', '.')) <= 60
      ? { value: Number(declared[1].replace(',', '.')), evidence: evidence(declared.index, declared.index + declared[0].length), method: 'declared-not-verified' } : null,
    education: sections.education.length ? sections.education : null, certifications: sections.certifications.length ? sections.certifications : null,
    projects: sections.projects.length ? sections.projects : null, languages: sectionValues(sections.languages), warnings,
  }
}

export function parseJdPages(pages, { documentId = null, at = new Date().toISOString() } = {}) {
  const source = documentText(pages, jdHeaders)
  const { text, sections, labelled } = source
  return { schemaVersion: 1, kind: 'jd', documentId, parserVersion: jdParserVersion, parsedAt: at, normalizedText: text, pageCount: source.pages,
    fields: {
      title: labelled(['job title', 'title', 'vi tri', 'chuc danh']), company: labelled(['company', 'cong ty']),
      location: labelled(['location', 'dia diem', 'dia diem lam viec']), salary: labelled(['salary', 'luong', 'muc luong']),
      experience: labelled(['experience required', 'required experience', 'kinh nghiem yeu cau', 'kinh nghiem']),
      employmentType: labelled(['employment type', 'loai viec lam']), workMode: labelled(['work mode', 'hinh thuc lam viec']),
      applicationDeadline: labelled(['application deadline', 'deadline', 'han nop ho so']),
      department: labelled(['department', 'bo phan']), seniority: labelled(['seniority', 'cap bac']),
      education: labelled(['education', 'hoc van']), category: labelled(['category', 'nganh nghe']),
    },
    responsibilities: sections.responsibilities, requirements: sections.requirements, preferred: sections.preferred,
    benefits: sections.benefits, requiredSkills: sectionValues(sections.requirements), preferredSkills: sectionValues(sections.preferred),
    taxonomyVersion: taxonomy.version, normalizedRequiredSkills: normalizeSkillRows(sections.requirements), normalizedPreferredSkills: normalizeSkillRows(sections.preferred),
    warnings: ['hr-confirmation-required', ...(!sections.requirements.length ? ['missing-requirements-section'] : [])],
  }
}
