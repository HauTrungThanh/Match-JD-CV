import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { unicodePdf } from './helpers/unicode-pdf.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-Only-Password42!'
const fields = { title: 'Backend Developer', company: 'Synthetic JD Company', department: 'Engineering', location: 'TP. Hồ Chí Minh',
  summary: 'Xây dựng API cho dữ liệu giả lập.', responsibilities: ['Xây dựng dịch vụ Node.js.'], requirements: ['Kinh nghiệm Node.js và AWS.'],
  applicationDeadline: '2099-12-31', criteria: [{ label: 'Node.js', required: true, weight: 100 }] }
const sourceText = 'Vị trí: Backend Developer\nĐịa điểm: TP. Hồ Chí Minh\nNhiệm vụ:\nXây dựng API\nYêu cầu:\nNode.js, AWS\nQuyền lợi:\nĐào tạo hàng tháng\nHạn nộp hồ sơ: 31/12/2099'

test('JD draft stays private; ownership, review, CAS, publish replay and date stability', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-drafts-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const request = (path, { session, method = 'GET', data, form } = {}) => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  async function hr(email) {
    await bootstrapAdmin(store, { email, password })
    return (await request('/api/auth/login', { method: 'POST', data: { email, password } })).headers.get('set-cookie').split(';')[0]
  }
  try {
    const session = await hr('hr1@example.invalid')
    const outsider = await hr('hr2@example.invalid')
    const reg = await request('/api/auth/register', { method: 'POST', data: { name: 'Synthetic Candidate', email: 'c@example.invalid', password } })
    const candidate = reg.headers.get('set-cookie').split(';')[0]
    assert.equal((await request('/api/admin/job-drafts')).status, 401)
    assert.equal((await request('/api/admin/job-drafts', { session: candidate })).status, 403)
    assert.equal((await request('/api/admin/jobs', { session, method: 'POST', data: fields })).status, 400, 'manual publish also requires explicit confirmation')
    const created = await request('/api/admin/job-drafts', { session, method: 'POST', data: { company: fields.company, text: sourceText } })
    assert.equal(created.status, 201)
    const draft = await created.json()
    assert.equal(draft.state, 'Draft')
    assert.equal(draft.fields.title, fields.title)
    assert.equal(draft.fields.applicationDeadline, '2099-12-31T16:59:59.999Z')
    assert.equal('criteria' in draft.fields, false)
    assert.equal((await (await request('/api/jobs')).json()).length, 0)
    assert.equal((await (await request('/api/admin/jobs', { session })).json()).length, 0)
    assert.equal((await (await request('/api/admin/job-drafts', { session: outsider })).json()).length, 0)
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}`, { session: outsider })).status, 404)
    const detail = await (await request(`/api/admin/job-drafts/${draft.id}`, { session })).json()
    assert.equal(detail.parsed.normalizedText, sourceText)
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}/publish`, { session, method: 'POST', data: { revision: 1 } })).status, 400)
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}/publish`, { session, method: 'POST', data: { revision: 1, confirmed: true } })).status, 400, 'missing required reviewed fields/rubric')
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}`, { session, method: 'PATCH', data: { revision: 0, fields } })).status, 409)
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}`, { session, method: 'PATCH', data: { revision: 1, fields: { ...fields, company: 'Other' } } })).status, 400)
    const saved = await (await request(`/api/admin/job-drafts/${draft.id}`, { session, method: 'PATCH', data: { revision: 1, fields: { ...fields, publishedAt: '2000-01-01' } } })).json()
    assert.equal(saved.revision, 2)
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}/publish`, { session, method: 'POST', data: { revision: 1, confirmed: true } })).status, 409)
    const published = await request(`/api/admin/job-drafts/${draft.id}/publish`, { session, method: 'POST', data: { revision: 2, confirmed: true } })
    assert.equal(published.status, 201)
    const job = await published.json()
    assert.equal(job.jdVersion, 2)
    assert.ok(Date.parse(job.publishedAt) > Date.parse('2026-01-01'))
    const replay = await request(`/api/admin/job-drafts/${draft.id}/publish`, { session, method: 'POST', data: { revision: 2, confirmed: true } })
    assert.equal(replay.status, 200)
    assert.equal((await replay.json()).id, job.id)
    assert.equal((await store.list('jobs')).length, 1)
    assert.equal((await request(`/api/admin/job-drafts/${draft.id}`, { session, method: 'PATCH', data: { revision: 3, fields } })).status, 409)
    const pub = (await (await request('/api/jobs')).json())[0]
    for (const key of ['jdDraftId', 'jdParsedKey', 'confirmedBy', 'criteria', 'ownerId', 'parsed']) assert.equal(key in pub, false)
    const before = await store.get('job:' + job.id)
    assert.equal(before.schemaVersion, 2)
    assert.ok(before.confirmedBy)
    assert.equal((await request(`/api/admin/jobs/${job.id}/criteria`, { session, method: 'PATCH', data: { criteriaVersion: job.criteriaVersion,
      criteria: [{ label: 'AWS', weight: 100, required: true }] } })).status, 200)
    assert.equal((await store.get('job:' + job.id)).publishedAt, before.publishedAt)

    const form = new FormData()
    form.set('company', fields.company)
    form.set('jd', new File([unicodePdf(['Vị trí: Frontend Developer', 'Nhiệm vụ', 'Xây dựng giao diện với React và TypeScript'])], 'synthetic-jd.pdf', { type: 'application/pdf' }))
    const pdf = await request('/api/admin/job-drafts', { session, method: 'POST', form })
    assert.equal(pdf.status, 201)
    assert.equal((await pdf.json()).fields.title, 'Frontend Developer')
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})

test('concurrent draft edits and publish/create transaction never publish a stale edit or duplicate job', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-draft-race-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  let session
  const request = (path, data, method = data ? 'POST' : 'GET') => api(new Request(origin + path, { method,
    headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined }))
  try {
    await bootstrapAdmin(store, { email: 'race@example.invalid', password })
    session = (await request('/api/auth/login', { email: 'race@example.invalid', password })).headers.get('set-cookie').split(';')[0]
    let draft = await (await request('/api/admin/job-drafts', { company: fields.company, text: sourceText })).json()
    const edits = await Promise.all([1, 2].map((i) => request(`/api/admin/job-drafts/${draft.id}`, { revision: 1, fields: { ...fields, title: `Backend ${i}` } }, 'PATCH')))
    assert.deepEqual(edits.map((r) => r.status).sort(), [200, 409])
    draft = await (await request(`/api/admin/job-drafts/${draft.id}`)).json()
    const publishes = await Promise.all([1, 2].map(() => request(`/api/admin/job-drafts/${draft.id}/publish`, { revision: draft.revision, confirmed: true })))
    assert.deepEqual(publishes.map((r) => r.status).sort(), [200, 201])
    const jobs = await store.list('jobs')
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].title, draft.fields.title)
    assert.equal(jobs[0].jdVersion, draft.revision)
    let pending = await (await request('/api/admin/job-drafts', { company: fields.company, text: sourceText })).json()
    pending = await (await request(`/api/admin/job-drafts/${pending.id}`, { revision: pending.revision, fields }, 'PATCH')).json()
    const transact = store.transact.bind(store)
    store.transact = async (ops) => {
      if (ops[0].key.startsWith('job:')) {
        const key = 'job-draft:' + pending.id
        const current = await store.get(key)
        await store.update(key, { ...current, revision: current.revision + 1, fields: { ...current.fields, title: 'Changed during confirmation' } }, current)
      }
      return transact(ops)
    }
    assert.equal((await request(`/api/admin/job-drafts/${pending.id}/publish`, { revision: pending.revision, confirmed: true })).status, 409)
    assert.equal((await store.list('jobs')).length, 1, 'failed publish transaction does not leave a public job')
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})
