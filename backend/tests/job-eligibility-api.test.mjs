import assert from 'node:assert/strict'
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf } from './helpers/pdf.mjs'

test('application and recommendation endpoints enforce the same Vietnam deadline policy', async (t) => {
  const vietnamToday = new Date(Date.now() + 7 * 60 * 60 * 1000)
  const deadlineStart = Date.UTC(vietnamToday.getUTCFullYear(), vietnamToday.getUTCMonth(), vietnamToday.getUTCDate() + 1)
  const deadline = new Date(deadlineStart).toISOString().slice(0, 10)
  const nextDeadline = new Date(deadlineStart + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const lastDeadlineMillisecond = deadlineStart + 24 * 60 * 60 * 1000 - 7 * 60 * 60 * 1000 - 1
  t.mock.timers.enable({ apis: ['Date'], now: lastDeadlineMillisecond })
  const parent = await realpath(tmpdir())
  const directory = await mkdtemp(join(parent, 'jd-match-eligibility-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const origin = 'http://127.0.0.1:4174'
  const request = (path, { data, form, method = data || form ? 'POST' : 'GET', session, handler = api } = {}) => handler(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  const payload = (jobId) => { const form = new FormData(); form.set('jobId', jobId); form.set('cv', cvPdf()); return form }
  try {
    const hrCredentials = { email: 'deadline-hr@example.com', password: 'Test-deadline-password-32!' }
    await bootstrapAdmin(store, hrCredentials)
    const hr = (await request('/api/auth/login', { data: hrCredentials })).headers.get('set-cookie').split(';')[0]
    const candidateResponse = await request('/api/auth/register', { data: {
      name: 'Synthetic Candidate', email: 'deadline-candidate@example.com', password: 'Test-candidate-password-32!',
    } })
    const candidate = candidateResponse.headers.get('set-cookie').split(';')[0]
    const jobData = { title: 'Backend Python', department: 'Engineering', location: 'Hà Nội',
      summary: 'Built REST API services in Python and PostgreSQL.', responsibilities: ['Build REST API'],
      criteria: [{ label: 'Python', weight: 100, required: true }], applicationDeadline: deadline, confirmed: true }
    const publish = async () => {
      const response = await request('/api/admin/jobs', { data: jobData, session: hr })
      assert.equal(response.status, 201)
      return response.json()
    }
    const onTime = await publish()
    const delayed = await publish()
    const applied = await request('/api/applications', { form: payload(onTime.id), session: candidate })
    assert.equal(applied.status, 201, 'Final millisecond is still eligible')

    const filesBefore = await readdir(join(directory, 'uploads'))
    const delayedApi = createApi({ ...store, async putFile(...args) {
      await store.putFile(...args)
      t.mock.timers.tick(1) // Upload crosses midnight before the acceptance decision.
    } })
    const rejected = await request('/api/applications', { form: payload(delayed.id), session: candidate, handler: delayedApi })
    assert.equal(rejected.status, 409)
    assert.match((await rejected.json()).error, /hết hạn/)
    assert.equal((await store.list('job:' + delayed.id)).length, 0)
    assert.deepEqual(await readdir(join(directory, 'uploads')), filesBefore, 'Rejected upload must be cleaned')
    const expiredAgain = await request('/api/applications', { form: payload(delayed.id), session: candidate })
    assert.equal(expiredAgain.status, 409)
    assert.deepEqual(await readdir(join(directory, 'uploads')), filesBefore)
    assert.equal((await store.get('job:' + delayed.id)).publishedAt, delayed.publishedAt)
    assert.equal((await store.get('job:' + delayed.id)).criteriaLocked, false)

    const original = await store.get('job:' + delayed.id)
    for (const [id, jobDeadline] of [['still-open', nextDeadline], ['no-deadline', undefined], ['invalid-deadline', 'bad']]) {
      await store.create('job:' + id, { ...original, id, applicationDeadline: jobDeadline }, { scope: 'jobs' })
    }
    const invalid = await request('/api/applications', { form: payload('invalid-deadline'), session: candidate })
    assert.equal(invalid.status, 409)
    assert.deepEqual(await readdir(join(directory, 'uploads')), filesBefore)
    const jobs = await (await request('/api/jobs')).json()
    assert.deepEqual(jobs.find((job) => job.id === delayed.id).applicationAvailability, { accepting: false, reason: 'expired' })
    const invalidPublic = jobs.find((job) => job.id === 'invalid-deadline')
    assert.equal(invalidPublic.applicationDeadline, null)
    assert.deepEqual(invalidPublic.applicationAvailability, { accepting: false, reason: 'invalid-deadline' })

    const cvForm = new FormData(); cvForm.set('cv', cvPdf())
    assert.equal((await request('/api/profile/cv', { form: cvForm, session: candidate })).status, 201)
    assert.equal((await request('/api/profile/recommendations', { session: candidate })).status, 403)
    const enable = await request('/api/profile', { method: 'PATCH', session: candidate,
      data: { name: 'Synthetic Candidate', recommendationsEnabled: true } })
    assert.equal(enable.status, 200)
    const response = await request('/api/profile/recommendations', { session: candidate })
    assert.equal(response.status, 200)
    const recommendations = await response.json()
    assert.deepEqual(recommendations.map(({ job }) => job.id).sort(), ['no-deadline', 'still-open'])
    for (const { job } of recommendations) { assert.equal(job.criteria, undefined); assert.equal(job.ownerId, undefined) }
    assert.equal((await request('/api/applications', { form: payload('no-deadline'), session: candidate })).status, 201)
  } finally {
    store.close()
    if (dirname(directory) === parent) await rm(directory, { recursive: true, force: true })
    t.mock.timers.reset()
  }
})
