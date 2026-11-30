import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applicationAvailabilityMessage, jobApplicationAvailability } from '../../shared/job-eligibility.mjs'

test('deadline includes the final millisecond of the Vietnam day for dates and ISO offsets', () => {
  for (const deadline of ['2026-11-29', '2026-11-29T23:59:59.999+07:00', '2026-11-29T16:59:59.999Z']) {
    const job = { applicationDeadline: deadline }
    for (const at of ['2026-11-28T17:00:00Z', '2026-11-29T16:59:59.998Z', '2026-11-29T16:59:59.999Z']) {
      assert.deepEqual(jobApplicationAvailability(job, at), { accepting: true, reason: 'open' })
    }
    assert.deepEqual(jobApplicationAvailability(job, '2026-11-29T17:00:00Z'), { accepting: false, reason: 'expired' })
  }
})

test('legacy missing deadlines stay open; malformed dates and clocks fail closed', () => {
  const at = '2026-11-29T00:00:00Z'
  for (const applicationDeadline of [undefined, null, '']) {
    assert.equal(jobApplicationAvailability({ applicationDeadline }, at).accepting, true)
  }
  for (const applicationDeadline of ['bad', '2026-02-30', '2026-11-29T12:00:00', 42, {}, false]) {
    const result = jobApplicationAvailability({ applicationDeadline }, at)
    assert.deepEqual(result, { accepting: false, reason: 'invalid-deadline' })
    assert.ok(!/undefined|null|NaN|Invalid Date/.test(applicationAvailabilityMessage(result)))
  }
  assert.equal(jobApplicationAvailability({}, 'bad').accepting, false)
  assert.equal(jobApplicationAvailability(null, at).accepting, false)
})
