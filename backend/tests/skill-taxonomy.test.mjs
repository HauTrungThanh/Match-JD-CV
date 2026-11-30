import test from 'node:test'
import assert from 'node:assert/strict'
import { createSkillTaxonomy, taxonomy } from '../taxonomy/skills.mjs'
import { parseCvPages, parseJdPages } from '../documents/structured.mjs'

test('versioned catalog resolves aliases, boundaries and ambiguity without engine edits', () => {
  for (const [alias, id] of [['Amazon Web Services', 'aws'], ['React.js', 'react'], ['JS', 'javascript'], ['K8s', 'kubernetes'], ['Postgres', 'postgresql']]) assert.equal(taxonomy.exact(alias).id, id)
  const text = 'JavaScript React.js K8s AWSome Java C++ C# GitHub MySQL PostgreSQL SQL'
  const hits = taxonomy.extract(text)
  assert.deepEqual(hits.map((h) => h.id), ['javascript', 'react', 'kubernetes', 'java', 'cpp', 'csharp', 'postgresql', 'sql'])
  for (const hit of hits) assert.equal(text.slice(hit.start, hit.end), hit.alias)
  for (const value of ['R', 'Go', 'TS', 'AI', 'Node', 'reactive']) assert.equal(taxonomy.exact(value), null)
  assert.deepEqual(taxonomy.extract('React Native developer').map((h) => h.id), ['react-native'])
  const extended = createSkillTaxonomy({ version: 'synthetic-v2', skills: [{ id: 'custom', label: 'Custom', category: 'test', aliases: ['SyntheticTechnology'] }] })
  assert.equal(extended.extract('Uses SyntheticTechnology.')[0].taxonomyVersion, 'synthetic-v2')
  assert.throws(() => createSkillTaxonomy({ version: 'collision', skills: [
    { id: 'one', label: 'One', category: 'test', aliases: ['same'] }, { id: 'two', label: 'Two', category: 'test', aliases: ['Same'] },
  ] }), /Colliding/)
})

test('structured documents preserve separate required/preferred skills and exact evidence', () => {
  const cv = parseCvPages(['Kỹ năng: JS, React.js, Amazon Web Services\nCông cụ: K8s, AWS'])
  assert.deepEqual(cv.normalizedSkills.map((s) => s.id), ['javascript', 'react', 'aws', 'kubernetes'])
  assert.equal(cv.normalizedSkills.find((s) => s.id === 'aws').evidence.length, 2)
  for (const skill of cv.normalizedSkills) for (const e of skill.evidence) assert.equal(cv.normalizedText.slice(e.start, e.end), e.quote)
  const jd = parseJdPages(['Yêu cầu: Kinh nghiệm React.js và JS\nƯu tiên: Amazon Web Services và K8s'])
  assert.deepEqual(jd.normalizedRequiredSkills.map((s) => s.id), ['react', 'javascript'])
  assert.deepEqual(jd.normalizedPreferredSkills.map((s) => s.id), ['aws', 'kubernetes'])
  assert.deepEqual(parseCvPages(['Skills: TS, Go, R']).normalizedSkills, [])
})
