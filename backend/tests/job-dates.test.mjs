import assert from 'node:assert/strict'
import { test } from 'node:test'
import { endOfVietnamDay, formatPublishedTime, formatVietnamDate, toIsoDateTime, vietnamDateInput, vietnamDayNumber } from '../../shared/job-dates.mjs'
import { withSampleJobDates } from '../sample-job-dates.mjs'
import { starterJobs } from '../fixtures.mjs'
import { additionalDemoJobs } from '../demo-jobs.mjs'

test('absolute dates use DD/MM/YYYY and Vietnam calendar days', () => {
  assert.equal(formatVietnamDate('2026-11-28T17:00:00.000Z'), '29/11/2026')
  assert.equal(formatVietnamDate('2026-01-01'), '01/01/2026')
  assert.equal(formatVietnamDate('2024-02-29T23:00:00-05:00'), '01/03/2024')
  assert.equal(vietnamDateInput('2026-12-31T23:00:00Z'), '2027-01-01')
})

test('relative time counts calendar days, including midnight, month and year boundaries', () => {
  assert.equal(formatPublishedTime('2026-11-29T00:01:00+07:00', '2026-11-29T23:59:00+07:00'), 'Đăng hôm nay')
  assert.equal(formatPublishedTime('2026-11-28T23:59:59+07:00', '2026-11-29T00:00:00+07:00'), 'Đăng 1 ngày trước')
  assert.equal(formatPublishedTime('2026-11-27', '2026-11-29'), 'Đăng 2 ngày trước')
  assert.equal(formatPublishedTime('2026-11-22', '2026-11-29'), 'Đăng 7 ngày trước')
  assert.equal(formatPublishedTime('2026-12-31T16:59:59Z', '2026-12-31T17:00:00Z'), 'Đăng 1 ngày trước')
  assert.equal(formatPublishedTime('2024-02-28', '2024-03-01'), 'Đăng 2 ngày trước')
})

test('missing and invalid inputs never become dates or unsafe UI strings', () => {
  for (const input of [undefined, null, '', 'invalid', '2026-02-29', '2026-02-30T12:00:00Z', '2026-13-01',
    '2026-00-01', '0000-01-01', '2026-11-29T24:00:00Z', '2026-11-29T12:00:00', '11/29/2026', 0, {}, []]) {
    assert.equal(toIsoDateTime(input), null, String(input))
    assert.equal(endOfVietnamDay(input), null)
    assert.equal(vietnamDayNumber(input), null)
    assert.equal(formatVietnamDate(input), 'Chưa công bố')
    assert.equal(formatPublishedTime(input, '2026-11-29'), 'Chưa công bố ngày đăng')
  }
})

test('future days have a neutral label; future instants on today still belong to today', () => {
  assert.equal(formatPublishedTime('2026-11-30', '2026-11-29'), 'Chưa đến ngày đăng')
  assert.equal(formatPublishedTime('2026-11-29T23:00:00+07:00', '2026-11-29T08:00:00+07:00'), 'Đăng hôm nay')
  assert.equal(formatPublishedTime('2026-11-29', 'invalid'), 'Chưa công bố ngày đăng')
})

test('deadline includes the full Vietnam calendar day and normalizes ISO offsets', () => {
  assert.equal(endOfVietnamDay('2026-11-29'), '2026-11-29T16:59:59.999Z')
  assert.equal(endOfVietnamDay('2026-11-28T17:00:00Z'), '2026-11-29T16:59:59.999Z')
  assert.equal(toIsoDateTime('2026-11-29T09:00:00+07:00'), '2026-11-29T02:00:00.000Z')
  assert.equal(formatVietnamDate(endOfVietnamDay('2026-11-29')), '29/11/2026')
})

test('every sample job has independent valid dates with a deadline on or after publication', () => {
  const jobs = [...starterJobs, ...additionalDemoJobs]
  assert.equal(jobs.length, 54)
  for (const job of jobs) {
    assert.ok(toIsoDateTime(job.publishedAt), job.id)
    assert.ok(toIsoDateTime(job.applicationDeadline), job.id)
    assert.ok(vietnamDayNumber(job.applicationDeadline) >= vietnamDayNumber(job.publishedAt), job.id)
  }
  const samples = withSampleJobDates([{ id: 'first' }, { id: 'second' }], 0, Date.parse('2026-11-29T04:00:00Z'))
  assert.equal(formatPublishedTime(samples[0].publishedAt, '2026-11-29'), 'Đăng hôm nay')
  assert.equal(formatPublishedTime(samples[1].publishedAt, '2026-11-29'), 'Đăng 1 ngày trước')
})
