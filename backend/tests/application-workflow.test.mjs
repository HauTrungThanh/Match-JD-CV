import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applicationStatuses, applicationTransition, isApplicationStatus } from '../../shared/application-workflow.mjs'

test('persisted workflow labels remain ordered and immutable', () => {
  assert.deepEqual(applicationStatuses, ['Đã nộp', 'Đang xem xét', 'Mời phỏng vấn', 'Đã kết thúc'])
  assert.ok(Object.isFrozen(applicationStatuses))
  assert.throws(() => applicationStatuses.push('Hired'), TypeError)
})

test('all 16 transitions preserve forward skips, same-state idempotency and no rollback', () => {
  for (const [fromIndex, current] of applicationStatuses.entries()) {
    assert.equal(isApplicationStatus(current), true)
    for (const [toIndex, requested] of applicationStatuses.entries()) {
      const expected = toIndex < fromIndex ? 'backward' : toIndex === fromIndex ? 'unchanged' : 'forward'
      assert.equal(applicationTransition(current, requested), expected, `${current} / ${requested}`)
    }
  }
})

test('unknown or malformed statuses fail closed without coercion', () => {
  const invalid = [undefined, null, '', 'Hired', 'Đã nộp ', 'đã nộp', 0, false, [], {}, new String('Đã nộp')]
  for (const value of invalid) {
    assert.equal(isApplicationStatus(value), false)
    assert.equal(applicationTransition('Đã nộp', value), 'invalid-target')
    assert.equal(applicationTransition(value, 'Đã nộp'), 'invalid-current')
  }
  assert.equal(applicationTransition('unknown', 'unknown'), 'invalid-target')
})
