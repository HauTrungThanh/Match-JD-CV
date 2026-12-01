import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf } from './helpers/pdf.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-only-Password42!'

test('ATS history is private to authorized HR, append-only, one-way, and retry-idempotent', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-ats-history-api-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  const request = (path, { method = 'GET', data, form, session } = {}) => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  const signIn = async (email) => (await request('/api/auth/login', { method: 'POST', data: { email, password } })).headers.get('set-cookie').split(';')[0]
  try {
    await bootstrapAdmin(store, { email: 'history-hr@example.invalid', password })
    await bootstrapAdmin(store, { email: 'history-other-hr@example.invalid', password })
    const hr = await signIn('history-hr@example.invalid')
    const otherHr = await signIn('history-other-hr@example.invalid')
    const registration = await request('/api/auth/register', { method: 'POST', data: {
      name: 'Synthetic Candidate', email: 'history-candidate@example.invalid', password,
    } })
    const candidate = registration.headers.get('set-cookie').split(';')[0]
    const jobResponse = await request('/api/admin/jobs', { method: 'POST', session: hr, data: {
      confirmed: true, title: 'Synthetic Developer', company: 'History Test Company', department: 'Engineering',
      location: 'TP. Hồ Chí Minh', summary: 'Test-only opening.', responsibilities: ['Test-only task.'],
      requirements: ['Python'], benefits: ['Test benefit.'], criteria: [{ label: 'Manual evidence review', weight: 100, required: true }],
    } })
    assert.equal(jobResponse.status, 201, await jobResponse.clone().text())
    const job = await jobResponse.json()
    const form = new FormData(); form.set('jobId', job.id); form.set('cv', cvPdf())
    const submitted = await request('/api/applications', { method: 'POST', session: candidate, form })
    assert.equal(submitted.status, 201)
    const application = await submitted.json()

    const listPath = `/api/admin/jobs/${job.id}/applications`
    let hrItems = await (await request(listPath, { session: hr })).json()
    let privateApplication = hrItems.find((item) => item.id === application.id)
    assert.equal(privateApplication.statusHistory.length, 1)
    assert.equal(privateApplication.statusHistory[0].newStatus, 'Đã nộp')
    assert.equal(privateApplication.statusHistory[0].changedByRole, 'candidate')

    const candidateItems = await (await request('/api/applications', { session: candidate })).json()
    assert.equal(candidateItems[0].status, 'Đã nộp')
    assert.equal('statusHistory' in candidateItems[0], false)
    assert.equal('note' in candidateItems[0], false)
    assert.equal((await request(listPath, { session: otherHr })).status, 404)

    const requestId = '123e4567-e89b-42d3-a456-426614174000'
    const updatePath = `/api/admin/applications/${application.id}`
    const body = { status: 'Mời phỏng vấn', note: 'Mời trao đổi kỹ thuật.', requestId }
    const [first, retry] = await Promise.all([
      request(updatePath, { method: 'PATCH', data: body, session: hr }),
      request(updatePath, { method: 'PATCH', data: body, session: hr }),
    ])
    assert.equal(first.status, 200)
    assert.equal(retry.status, 200)
    const updated = await first.json()
    assert.equal(updated.statusHistory.length, 2)
    assert.deepEqual(updated.statusHistory[1], {
      eventType: 'status-transition', previousStatus: 'Đã nộp', newStatus: 'Mời phỏng vấn',
      changedBy: (await store.get('user:history-hr@example.invalid')).id,
      changedByName: 'Quản trị tuyển dụng', changedByRole: 'recruiter',
      changedAt: updated.statusHistory[1].changedAt, note: body.note, requestId,
    })
    assert.equal((await retry.json()).statusHistory.length, 2)
    assert.equal((await request(updatePath, { method: 'PATCH', data: { ...body, note: 'Different replay payload' }, session: hr })).status, 409)
    const backward = await request(updatePath, { method: 'PATCH', data: { status: 'Đã nộp' }, session: hr })
    assert.equal(backward.status, 409)
    const longNote = await request(updatePath, { method: 'PATCH', data: { status: 'Đã kết thúc', note: 'x'.repeat(501) }, session: hr })
    assert.equal(longNote.status, 400)
    const candidateWrite = await request(updatePath, { method: 'PATCH', data: { status: 'Đã kết thúc' }, session: candidate })
    assert.equal(candidateWrite.status, 403)

    hrItems = await (await request(listPath, { session: hr })).json()
    privateApplication = hrItems.find((item) => item.id === application.id)
    assert.equal(privateApplication.statusHistory.length, 2)
    assert.equal(privateApplication.statusHistory[1].note, body.note)
    const finalPublic = await (await request('/api/applications', { session: candidate })).json()
    assert.equal(finalPublic[0].status, 'Mời phỏng vấn')
    assert.equal('statusHistory' in finalPublic[0], false)
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})
