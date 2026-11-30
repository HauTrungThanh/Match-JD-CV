import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { sampleDeadlineAfter } from '../sample-job-dates.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { endOfVietnamDay, vietnamDateInput } from '../../shared/job-dates.mjs'

test('publication dates persist through API and seeds; deadlines validate on the server', async () => {
  const parent = await realpath(tmpdir())
  const directory = await mkdtemp(join(parent, 'jd-match-dates-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const origin = 'http://127.0.0.1:4174'
  let session
  const request = (path, data, method = data ? 'POST' : 'GET') => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  }))
  try {
    const credentials = { email: 'dates@example.com', password: 'Test-date-password-32!' }
    const sample = {
      id: 'sample-dates', title: 'Backend', company: 'Dates Co', department: 'Engineering', location: 'Hà Nội',
      summary: 'Dự án mẫu.', responsibilities: ['Xây dựng API.'], experience: 'Không yêu cầu kinh nghiệm',
      criteria: [{ id: 'api', label: 'API', weight: 100, required: true }],
      publishedAt: '2026-11-01T09:00:00+07:00', applicationDeadline: '2026-12-01T16:59:59.999Z',
    }
    await bootstrapAdmin(store, { ...credentials, seedJobs: [sample] })
    const seeded = await store.get('job:' + sample.id)
    assert.equal(seeded.publishedAt, '2026-11-01T02:00:00.000Z')
    await bootstrapAdmin(store, { ...credentials, seedJobs: [{ ...sample, publishedAt: new Date().toISOString() }] })
    assert.deepEqual(await store.get('job:' + sample.id), seeded)

    const legacySeed = { ...sample, id: 'sample-legacy-deadline', publishedAt: '2025-08-14T17:30:00.000Z', applicationDeadline: undefined }
    const preservedTitle = 'Job nội bộ đã chỉnh sửa'
    await store.create('job:' + legacySeed.id, { ...legacySeed, title: preservedTitle, criteriaVersion: 4 }, { scope: 'jobs' })
    await bootstrapAdmin(store, { ...credentials, seedJobs: [legacySeed] })
    const migrated = await store.get('job:' + legacySeed.id)
    assert.equal(migrated.publishedAt, legacySeed.publishedAt)
    assert.equal(migrated.applicationDeadline, sampleDeadlineAfter(legacySeed.publishedAt))
    assert.equal(migrated.title, preservedTitle)
    assert.equal(migrated.criteriaVersion, 4)

    const login = await request('/api/auth/login', credentials)
    assert.equal(login.status, 200)
    session = login.headers.get('set-cookie').split(';')[0]
    const data = { ...sample, confirmed: true, applicationDeadline: vietnamDateInput(new Date().toISOString()) }
    const before = Date.now()
    const response = await request('/api/admin/jobs', data)
    assert.equal(response.status, 201)
    const job = await response.json()
    assert.ok(Date.parse(job.publishedAt) >= before) // Ignore client-supplied publishedAt.
    assert.equal(job.applicationDeadline, endOfVietnamDay(data.applicationDeadline))
    const saved = await store.get('job:' + job.id)
    assert.equal(saved.applicationDeadline, job.applicationDeadline)
    const publicJob = (await (await request('/api/jobs')).json()).find((item) => item.id === job.id)
    assert.equal(publicJob.publishedAt, job.publishedAt)
    assert.equal(publicJob.applicationDeadline, job.applicationDeadline)
    const adminJob = (await (await request('/api/admin/jobs')).json()).find((item) => item.id === job.id)
    assert.equal(adminJob.publishedAt, job.publishedAt)
    assert.equal(adminJob.applicationDeadline, job.applicationDeadline)
    assert.equal(publicJob.experience, 'Không yêu cầu kinh nghiệm')
    assert.equal(publicJob.criteria, undefined)
    assert.equal(publicJob.ownerId, undefined)

    for (const deadline of ['2026-02-30', 'invalid', '2026-11-29T12:00:00', '2000-01-01', {}, 42]) {
      const failure = await request('/api/admin/jobs', { ...data, applicationDeadline: deadline })
      assert.equal(failure.status, 400, JSON.stringify(deadline))
      assert.match((await failure.json()).error, /Hạn nộp hồ sơ/)
    }
    const noDeadline = await request('/api/admin/jobs', { ...data, applicationDeadline: undefined })
    assert.equal(noDeadline.status, 201)
    assert.equal((await noDeadline.json()).applicationDeadline, null)

    // Legacy records must not acquire an invented publication history on reads.
    for (const [id, publishedAt] of [['missing', undefined], ['invalid', 'bad-date'], ['future', '2099-01-01T00:00:00Z']]) {
      await store.create('job:' + id, { ...sample, id, publishedAt, applicationDeadline: undefined }, { scope: 'jobs' })
    }
    const listing = await request('/api/jobs')
    assert.equal(listing.status, 200)
    const jobs = await listing.json()
    assert.equal(jobs.find((item) => item.id === 'missing').publishedAt, null)
    assert.equal(jobs.find((item) => item.id === 'invalid').publishedAt, null)
    assert.equal(jobs.find((item) => item.id === 'future').publishedAt, '2099-01-01T00:00:00.000Z')
    assert.equal((await store.get('job:missing')).publishedAt, undefined)
    assert.equal((await request('/api/admin/jobs')).status, 200)
  } finally {
    store.close()
    if (dirname(directory) === parent) await rm(directory, { recursive: true, force: true })
  }
})
