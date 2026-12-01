import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { publicationPayload } from '../../scripts/measurement/scenario.mjs'
import { syntheticPdf } from '../../scripts/measurement/fixtures.mjs'

test('cloud experiment payload rehearses against local API with synthetic PDF, private projection and one-way status', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-rehearsal-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const origin = 'http://127.0.0.1:4174', password = 'Synthetic-rehearsal-password42!'
  const request = (path, { data, form, session, method = data || form ? 'POST' : 'GET' } = {}) => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(data ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Cookie: session } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  try {
    await bootstrapAdmin(store, { email: 'rehearsal-hr@example.invalid', password })
    const login = await request('/api/auth/login', { data: { email: 'rehearsal-hr@example.invalid', password } })
    const hr = login.headers.get('set-cookie').split(';')[0]
    const register = await request('/api/auth/register', { data: { name: 'Synthetic', email: 'rehearsal-candidate@example.invalid', password } })
    const candidate = register.headers.get('set-cookie').split(';')[0]
    const posted = await request('/api/admin/jobs', { session: hr, data: publicationPayload('local-rehearsal', 0) })
    assert.equal(posted.status, 201)
    const job = await posted.json()
    const bytes = syntheticPdf('text')
    assert.equal(bytes.length, 128 * 1024)
    const form = new FormData(); form.set('jobId', job.id); form.set('cv', new Blob([bytes], { type: 'application/pdf' }), 'synthetic.pdf')
    const applied = await request('/api/applications', { session: candidate, form })
    assert.equal(applied.status, 201)
    const application = await applied.json()
    for (const field of ['evidence', 'assessment', 'statusHistory']) assert.equal(field in application, false)
    assert.equal((await request(`/api/admin/applications/${application.id}`, { session: hr, method: 'PATCH', data: { status: 'Đang xem xét' } })).status, 200)
    assert.equal((await request(`/api/admin/applications/${application.id}`, { session: hr, method: 'PATCH', data: { status: 'Đã nộp' } })).status, 409)
    const list = await (await request('/api/applications', { session: candidate })).json()
    assert.equal(list[0].status, 'Đang xem xét')
    assert.equal(list[0].jobSnapshot.publishedAt, job.publishedAt)
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})
