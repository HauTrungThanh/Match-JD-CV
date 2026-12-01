import assert from 'node:assert/strict'
import { test } from 'node:test'
import { evaluateApplication, rubricAlgorithmVersion } from '../matching/rubric.mjs'

const criteria = [
  { id: 'python', label: 'Python', weight: 70, required: true },
  { id: 'git', label: 'Git', weight: 30, required: false },
]
const job = { criteria, criteriaVersion: 2 }
const app = (states = [], overrides = {}) => ({ criteriaVersion: 2,
  review: { manualReview: false, evidence: Object.fromEntries(states.map((status, index) => [criteria[index].id, { status }])) }, ...overrides })

test('backend rubric scores and counts match the former UI formula across all evidence states', () => {
  const states = ['matched', 'missing', 'review']
  for (const python of states) for (const git of states) {
    const result = evaluateApplication(job, app([python, git]))
    assert.equal(result.algorithmVersion, rubricAlgorithmVersion)
    assert.equal(result.score, (python === 'matched' ? 70 : 0) + (git === 'matched' ? 30 : 0))
    assert.equal(result.status, python === 'matched' ? 'qualified' : 'missing')
    assert.equal(result.requiredMatched, python === 'matched' ? 1 : 0)
    assert.equal(result.requiredCount, 1)
  }
  const optional = evaluateApplication({ ...job, criteria: criteria.map((c) => ({ ...c, required: false })) }, app())
  assert.equal(optional.score, 0)
  assert.equal(optional.status, 'qualified') // Preserves existing "no mandatory criteria" meaning.
})

test('pending and manual extraction never become numerical screening scores', () => {
  assert.deepEqual([evaluateApplication(job, app(['matched'], { reviewState: 'pending' })).score,
    evaluateApplication(job, app([], { review: { manualReview: true } })).score], [null, null])
  assert.equal(evaluateApplication(job, app([], { reviewState: 'pending', review: { manualReview: true } })).status, 'pending')
  assert.equal(evaluateApplication(job, app([], { reviewState: 'manual' })).status, 'manual')
})

test('invalid criteria, evidence and version drift require manual review instead of NaN or invented zero', () => {
  for (const broken of [[], undefined, [{ ...criteria[0], weight: 0 }], [{ ...criteria[0], weight: NaN }], [criteria[0], criteria[0]]]) {
    const result = evaluateApplication({ ...job, criteria: broken }, app())
    assert.equal(result.score, null)
    assert.equal(result.status, 'manual')
    assert.ok(!JSON.stringify(result).includes('NaN'))
  }
  assert.equal(evaluateApplication(job, app([], { criteriaVersion: 1 })).reason, 'criteria-version-mismatch')
  assert.equal(evaluateApplication(job, app(['other'])).reason, 'invalid-evidence')
  assert.equal(evaluateApplication(job, app(['matched'], { criteriaSnapshot: criteria })).score, 70)
  assert.equal(evaluateApplication(job, app([], { criteriaSnapshot: [{ ...criteria[0], weight: 100 }] })).score, null)
  const reordered = criteria.map(({ id, label, weight, required }) => ({ required, weight, label, id })).reverse()
  assert.equal(evaluateApplication(job, app(['matched'], { criteriaSnapshot: reordered })).score, 70)
  for (const broken of [{ review: undefined }, { review: { evidence: [] } }, { reviewState: 'unknown' }, { criteriaVersion: NaN }]) {
    assert.equal(evaluateApplication(job, app([], broken)).score, null)
  }
})
