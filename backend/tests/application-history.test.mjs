import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { appendStatusTransition, planLegacyHistoryMigration } from '../applications/history.mjs'
import { openLocalStore } from '../storage/local-store.mjs'

const legacy = (status) => ({ id: 'application-synthetic', jobId: 'job-synthetic', candidateId: 'candidate-synthetic',
  candidateName: 'Synthetic Candidate', submittedAt: '2026-11-01T04:00:00.000Z', status })

test('history migration is dry-run, idempotent, and has compare-and-set rollback', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-history-migration-'))
  const store = await openLocalStore(directory)
  const source = legacy('Đã nộp')
  try {
    assert.equal(await store.create('application:' + source.id, source, { scope: 'job:' + source.jobId }), true)
    const plan = planLegacyHistoryMigration(source)
    assert.equal(plan.migratable, true)
    assert.equal(plan.operations.length, 1)
    assert.deepEqual(await store.get('application:' + source.id), source, 'planning does not write')
    assert.equal(await store.transact(plan.operations), true)
    const migrated = await store.get('application:' + source.id)
    assert.equal(migrated.status, source.status)
    assert.equal(migrated.statusHistory[0].changedBy, source.candidateId)
    assert.equal(planLegacyHistoryMigration(migrated).operations.length, 0)
    assert.equal(await store.transact(plan.rollback), true)
    assert.deepEqual(await store.get('application:' + source.id), source)
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})

test('legacy advanced status keeps unknown history as a snapshot; ambiguous terminal and unknown statuses stay unchanged', () => {
  const advanced = planLegacyHistoryMigration(legacy('Mời phỏng vấn'))
  assert.equal(advanced.migratable, true)
  assert.equal(advanced.needsReview, true)
  assert.equal(advanced.operations[0].value.status, 'Mời phỏng vấn')
  const snapshot = advanced.operations[0].value.statusHistory[0]
  assert.equal(snapshot.eventType, 'legacy-snapshot')
  assert.equal(snapshot.changedBy, null)
  assert.equal(snapshot.changedAt, null)
  assert.equal(snapshot.note, null)

  const ended = planLegacyHistoryMigration(legacy('Đã kết thúc'))
  assert.equal(ended.migratable, false)
  assert.equal(ended.needsReview, true)
  assert.equal(ended.operations.length, 0)
  const unknown = planLegacyHistoryMigration(legacy('legacy-unknown'))
  assert.equal(unknown.migratable, false)
  assert.equal(unknown.operations.length, 0)
})

test('transitions append actor, time, note once and reject reusing a request ID with different data', () => {
  const application = { ...legacy('Đã nộp'), statusHistoryVersion: 1, statusHistoryComplete: true,
    statusHistory: [{ eventType: 'status-transition', previousStatus: null, newStatus: 'Đã nộp', requestId: null }] }
  const actor = { id: 'hr-synthetic', name: 'Synthetic HR', role: 'recruiter' }
  const requestId = '123e4567-e89b-42d3-a456-426614174000'
  const first = appendStatusTransition(application, actor, 'Mời phỏng vấn', 'Mời trao đổi kỹ thuật.', requestId, '2026-11-29T04:00:00.000Z')
  assert.equal(first.history.length, 2)
  assert.equal(first.history[1].previousStatus, 'Đã nộp')
  assert.equal(first.history[1].newStatus, 'Mời phỏng vấn')
  assert.equal(first.history[1].changedBy, actor.id)
  assert.equal(first.history[1].changedByName, actor.name)
  assert.equal(first.history[1].note, 'Mời trao đổi kỹ thuật.')

  const updated = { ...application, status: 'Mời phỏng vấn', statusHistoryVersion: 1, statusHistory: first.history }
  const duplicate = appendStatusTransition(updated, actor, 'Mời phỏng vấn', 'Mời trao đổi kỹ thuật.', requestId)
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.history.length, 2)
  assert.throws(() => appendStatusTransition(updated, actor, 'Mời phỏng vấn', 'Ghi chú khác.', requestId), /request ID reused/)
})
