import { skillCatalog } from './catalog.mjs'

const normalize = (text) => text.normalize('NFC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim()
const boundary = (char) => !char || !/[\p{L}\p{N}_+#]/u.test(char)
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function createSkillTaxonomy(catalog = skillCatalog) {
  if (!catalog?.version || !Array.isArray(catalog.skills) || catalog.skills.length > 2000) throw new TypeError('Invalid skill catalog')
  const aliases = new Map(), ids = new Set()
  for (const skill of catalog.skills) {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(skill.id) || ids.has(skill.id) || !skill.label || !skill.category || !Array.isArray(skill.aliases)) throw new TypeError('Invalid skill entry')
    ids.add(skill.id)
    for (const alias of skill.aliases) {
      if (typeof alias !== 'string' || !alias.trim() || alias.length > 100) throw new TypeError('Invalid skill alias')
      const key = normalize(alias)
      if ((catalog.ambiguous ?? []).some((a) => normalize(a) === key)) throw new TypeError('Ambiguous alias')
      if (aliases.has(key) && aliases.get(key).skill.id !== skill.id) throw new TypeError('Colliding skill aliases')
      aliases.set(key, { alias, skill })
    }
  }
  const patterns = [...aliases.values()].sort((a, b) => b.alias.length - a.alias.length)
    .map(({ alias, skill }) => ({ skill, pattern: new RegExp(escaped(alias).replace(/\s+/g, '\\s+'), 'giu') }))
  return {
    version: catalog.version,
    exact(value) {
      if (typeof value !== 'string') return null
      const skill = aliases.get(normalize(value))?.skill
      return skill ? { id: skill.id, label: skill.label, category: skill.category, taxonomyVersion: catalog.version } : null
    },
    extract(text) {
      if (typeof text !== 'string' || text.length > 120_000) throw new RangeError('Skill text limit')
      const occupied = [], hits = []
      for (const { skill, pattern } of patterns) for (const match of text.matchAll(pattern)) {
        const start = match.index, end = start + match[0].length
        if (!boundary(text[start - 1]) || !boundary(text[end]) || occupied.some((range) => start < range.end && end > range.start)) continue
        occupied.push({ start, end })
        hits.push({ id: skill.id, label: skill.label, category: skill.category, alias: match[0], start, end,
          taxonomyVersion: catalog.version, method: 'catalog-alias' })
      }
      return hits.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
    },
  }
}

export const taxonomy = createSkillTaxonomy()
export function normalizeSkillRows(rows) {
  const grouped = new Map()
  for (const row of rows ?? []) {
    const value = row.value ?? row.text
    for (const hit of taxonomy.extract(value)) {
      const sourceOffset = row.evidence.quote.indexOf(value)
      // Never invent source offsets for a transformed row.
      if (sourceOffset < 0) continue
      const start = row.evidence.start + sourceOffset + hit.start
      const evidence = { ...row.evidence, start, end: start + hit.alias.length, quote: hit.alias }
      const current = grouped.get(hit.id)
      if (current) current.evidence.push(evidence)
      else grouped.set(hit.id, { id: hit.id, label: hit.label, category: hit.category,
        taxonomyVersion: taxonomy.version, method: 'catalog-alias', evidence: [evidence] })
    }
  }
  return [...grouped.values()]
}
