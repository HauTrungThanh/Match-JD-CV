import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { jobLifecycle } from '../jobs/lifecycle.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf } from './helpers/pdf.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-job-lifecycle-42!'
async function fixture(work) {
  const directory = await mkdtemp(join(tmpdir(), 'jd-job-lifecycle-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const request = (path, { data, form, method = data || form ? 'POST' : 'GET', session, handler = api } = {}) => handler(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  const login = async (email) => (await request('/api/auth/login', { data: { email, password } })).headers.get('set-cookie').split(';')[0]
  const candidate = async (email) => (await request('/api/auth/register', { data: { email, password, name: 'Synthetic Candidate' } })).headers.get('set-cookie').split(';')[0]
  try {
    await bootstrapAdmin(store, { email: 'lifecycle-hr@example.invalid', password })
    await bootstrapAdmin(store, { email: 'lifecycle-other@example.invalid', password })
    const hr = await login('lifecycle-hr@example.invalid')
    const otherHr = await login('lifecycle-other@example.invalid')
    const c1 = await candidate('lifecycle-c1@example.invalid')
    const c2 = await candidate('lifecycle-c2@example.invalid')
    const response = await request('/api/admin/jobs', { session: hr, data: {
      title: 'Frontend Developer', company: 'Synthetic Lifecycle Studio', department: 'Engineering', location: 'HCM',
      summary: 'Develop accessible web interfaces.', responsibilities: ['Develop React applications.'],
      criteria: [{ label: 'React', weight: 100, required: true }], confirmed: true,
    } })
    assert.equal(response.status, 201)
    const job = await response.json()
    await work({ store, directory, request, hr, otherHr, c1, c2, job })
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
}
const applicationForm = (jobId) => { const form = new FormData(); form.set('jobId', jobId); form.set('cv', cvPdf()); return form }

test('job lifecycle is versioned, tenant scoped, terminal, and application keeps public JD snapshot', async () => {
  assert.equal(jobLifecycle({ state: 'Published', applicationDeadline: '2026-11-29' }, '2026-11-29T17:00:00.000Z'), 'Expired')
  assert.equal(jobLifecycle({ state: 'Published', applicationDeadline: '2026-11-29' }, '2026-11-29T16:59:59.999Z'), 'Published')
  assert.equal(jobLifecycle({ state: 'Unknown' }), 'Unknown')
  await fixture(async ({ store, request, hr, otherHr, c1, c2, job }) => {
    const path = `/api/admin/jobs/${job.id}/lifecycle`
    assert.equal((await request(path, { method: 'PATCH', session: otherHr, data: { state: 'Closed', lifecycleVersion: 1 } })).status, 404)
    assert.equal((await request(path, { method: 'PATCH', session: c1, data: { state: 'Closed', lifecycleVersion: 1 } })).status, 403)
    assert.equal((await request(path, { method: 'PATCH', session: hr, data: { state: 'Archived', lifecycleVersion: 1 } })).status, 409)
    const apply = await request('/api/applications', { session: c1, form: applicationForm(job.id) })
    assert.equal(apply.status, 201)
    const application = await apply.json()
    assert.equal(application.jobSnapshot.title, job.title)
    for (const field of ['criteria', 'ownerId', 'jdParsedKey', 'assessment']) assert.equal(application.jobSnapshot[field], undefined)
    const closed = await request(path, { method: 'PATCH', session: hr, data: { state: 'Closed', lifecycleVersion: 1 } })
    assert.equal(closed.status, 200)
    const next = await closed.json()
    assert.equal(next.effectiveState, 'Closed')
    assert.equal(next.lifecycleVersion, 2)
    assert.equal(next.publishedAt, job.publishedAt)
    assert.equal(next.applicationAvailability.accepting, false)
    assert.equal((await request(path, { method: 'PATCH', session: hr, data: { state: 'Archived', lifecycleVersion: 1 } })).status, 409)
    assert.equal((await request('/api/applications', { session: c2, form: applicationForm(job.id) })).status, 404)
    assert.equal((await (await request('/api/jobs')).json()).some((row) => row.id === job.id), false)
    assert.equal((await request(path, { method: 'PATCH', session: hr, data: { state: 'Archived', lifecycleVersion: 2 } })).status, 200)
    assert.equal((await request(path, { method: 'PATCH', session: hr, data: { state: 'Published', lifecycleVersion: 3 } })).status, 400)
    const saved = (await (await request('/api/applications', { session: c1 })).json())[0]
    assert.equal(saved.jobSnapshot.title, job.title)
    assert.equal(saved.jobSnapshot.publishedAt, job.publishedAt)
    assert.equal((await store.get('job:' + job.id)).state, 'Archived')
    const companies = await (await request('/api/admin/companies', { session: hr })).json()
    assert.equal(companies.some((company) => company.name === job.company), true, 'HR retains company management after all jobs are archived')
  })
})

test('closing a previously locked job races safely with submission and cleans uncommitted upload', async () => {
  await fixture(async ({ store, directory, request, hr, c1, c2, job }) => {
    assert.equal((await request('/api/applications', { session: c1, form: applicationForm(job.id) })).status, 201)
    const filesBefore = await readdir(join(directory, 'uploads'))
    const transact = store.transact.bind(store)
    let closed = false
    const racing = createApi({ ...store, async transact(ops) {
      if (!closed && ops.some((op) => op.type === 'create' && op.key.startsWith('application:'))) {
        closed = true
        const response = await request(`/api/admin/jobs/${job.id}/lifecycle`, { method: 'PATCH', session: hr, data: { state: 'Closed', lifecycleVersion: 1 } })
        assert.equal(response.status, 200)
      }
      return transact(ops)
    } })
    const response = await request('/api/applications', { session: c2, form: applicationForm(job.id), handler: racing })
    assert.equal(response.status, 404)
    assert.equal((await store.list('job:' + job.id)).length, 1)
    assert.deepEqual(await readdir(join(directory, 'uploads')), filesBefore)
    assert.equal((await store.get('job:' + job.id)).state, 'Closed')
  })
})
