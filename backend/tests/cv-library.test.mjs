import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bootstrapAdmin, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf } from './helpers/pdf.mjs'
import { listCvs, uploadCv } from '../documents/cvs.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-only-Password42!'
function upload(file = cvPdf(), extra = {}) {
  const form = new FormData()
  form.set('cv', file)
  for (const [key, value] of Object.entries(extra)) form.set(key, String(value))
  return form
}

test('CV library API: private CRUD/default/version and immutable application pin', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-cvs-'))
  const store = await openLocalStore(directory)
  const api = createApi(store)
  async function request(path, { method = 'GET', session, data, form } = {}) {
    const headers = new Headers({ Origin: origin })
    if (session) headers.set('Cookie', session)
    if (data) headers.set('Content-Type', 'application/json')
    return api(new Request(origin + path, { method, headers, body: form ?? (data ? JSON.stringify(data) : undefined) }))
  }
  async function register(email) {
    const response = await request('/api/auth/register', { method: 'POST', data: { name: 'Synthetic Candidate', email, password } })
    assert.equal(response.status, 201)
    return response.headers.get('set-cookie').split(';')[0]
  }
  try {
    await bootstrapAdmin(store, { email: 'hr@example.invalid', password })
    const hr = (await request('/api/auth/login', { method: 'POST', data: { email: 'hr@example.invalid', password } })).headers.get('set-cookie').split(';')[0]
    const session = await register('c1@example.invalid')
    const other = await register('c2@example.invalid')
    assert.equal((await request('/api/cvs')).status, 401)
    assert.equal((await request('/api/cvs', { session: hr })).status, 403)
    const first = await request('/api/cvs', { method: 'POST', session, form: upload() })
    assert.equal(first.status, 201)
    let cv = await first.json()
    assert.equal(cv.isDefault, true)
    assert.equal(cv.currentVersion.number, 1)
    assert.equal(cv.currentVersion.processingState, 'Completed')
    const parsedPath = `/api/cvs/${cv.id}/versions/${cv.currentVersionId}/parsed`
    const parsed = await (await request(parsedPath, { session })).json()
    assert.equal(parsed.document.documentId, cv.currentVersionId)
    assert.match(parsed.document.normalizedText, /Python/)
    assert.equal((await request(parsedPath, { session: other })).status, 404)
    assert.equal((await request(parsedPath, { session: hr })).status, 403)
    assert.equal('fileKey' in cv.currentVersion, false)
    const firstVersion = cv.currentVersionId
    const originalFile = await (await request(`/api/cvs/${cv.id}/versions/${firstVersion}/file`, { session })).arrayBuffer()
    assert.equal((await request(`/api/cvs/${cv.id}/versions/${firstVersion}/file`, { session: other })).status, 404)
    assert.equal((await request(`/api/cvs/${cv.id}`, { method: 'DELETE', session: other, data: { revision: cv.revision } })).status, 404)
    assert.equal((await request(`/api/cvs/${cv.id}`, { method: 'PATCH', session, data: { revision: 0, name: 'New' } })).status, 409)
    const renamed = await request(`/api/cvs/${cv.id}`, { method: 'PATCH', session, data: { revision: cv.revision, name: 'Backend CV' } })
    cv = await renamed.json()
    assert.equal(cv.name, 'Backend CV')
    const second = await (await request('/api/cvs', { method: 'POST', session, form: upload() })).json()
    assert.equal(second.isDefault, false)
    assert.equal((await request(`/api/cvs/${second.id}`, { method: 'PATCH', session, data: { revision: second.revision, isDefault: true } })).status, 200)
    assert.equal((await (await request('/api/cvs', { session })).json()).find((x) => x.id === second.id).isDefault, true)

    const job = await (await request('/api/admin/jobs', { method: 'POST', session: hr, data: {
      confirmed: true, title: 'Backend', company: 'Synthetic Company', department: 'Engineering', location: 'HCM', summary: 'Build API', responsibilities: ['Build services'],
      criteria: [{ label: 'Python', weight: 100, required: true }],
    } })).json()
    const form = new FormData()
    form.set('jobId', job.id); form.set('cvId', cv.id); form.set('cvVersionId', firstVersion)
    const submitted = await request('/api/applications', { method: 'POST', session, form })
    assert.equal(submitted.status, 201)
    const application = await submitted.json()
    assert.equal(application.cvVersionId, firstVersion)
    const next = await request(`/api/cvs/${cv.id}/versions`, { method: 'POST', session, form: upload(cvPdf('New resume text about React and AWS.'), { revision: cv.revision }) })
    assert.equal(next.status, 201)
    cv = await next.json()
    assert.equal(cv.currentVersion.number, 2)
    assert.notEqual(cv.currentVersionId, firstVersion)
    const versions = await (await request(`/api/cvs/${cv.id}/versions`, { session })).json()
    assert.deepEqual(versions.map((v) => v.number), [2, 1])
    const preview = await request(`/api/cvs/${cv.id}/versions/${firstVersion}/file`, { session })
    assert.equal(preview.headers.get('cache-control'), 'no-store')
    assert.match(preview.headers.get('content-disposition'), /^inline;/)
    assert.deepEqual(await preview.arrayBuffer(), originalFile)
    assert.equal((await request(`/api/cvs/${cv.id}`, { method: 'DELETE', session, data: { revision: cv.revision } })).status, 200)
    assert.equal((await request(`/api/cvs/${cv.id}/versions/${firstVersion}/file`, { session })).status, 404)
    const hrFile = await request(`/api/admin/applications/${application.id}/cv`, { session: hr })
    assert.deepEqual(await hrFile.arrayBuffer(), originalFile)
    assert.equal((await (await request('/api/applications', { session })).json())[0].cvVersionId, firstVersion)
    const defaultNow = (await (await request('/api/cvs', { session })).json())[0]
    assert.equal(defaultNow.id, second.id)
    assert.equal((await request(`/api/cvs/${second.id}`, { method: 'DELETE', session, data: { revision: defaultNow.revision } })).status, 200)
    assert.equal((await (await request('/api/profile', { session })).json()).cv, null)
    assert.equal((await request('/api/cvs', { method: 'POST', session, form: upload(new File(['bad'], 'bad.pdf', { type: 'application/pdf' })) })).status, 400)
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})

test('legacy reader does not migrate; competing version writes clean loser and retain winner', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-cv-race-'))
  const store = await openLocalStore(directory)
  const account = { id: 'synthetic-owner', role: 'candidate' }
  const req = (form) => new Request(origin + '/api/cvs', { method: 'POST', body: form })
  try {
    const legacy = { accountId: account.id, resume: { fileKey: 'legacy.pdf', fileName: 'legacy.pdf', uploadedAt: '2026-01-01T00:00:00Z' }, custom: 'keep' }
    await store.putFile('legacy.pdf', new Uint8Array(await cvPdf().arrayBuffer()))
    await store.create('candidate-profile:' + account.id, legacy)
    const [projected] = await listCvs(store, account)
    assert.equal((await store.list('cvs:' + account.id)).length, 0)
    assert.deepEqual(await store.get('candidate-profile:' + account.id), legacy)
    const initial = await uploadCv(store, req(upload(cvPdf(), { revision: projected.revision })), account, projected.id)
    assert.equal(initial.currentVersion.number, 2)
    const originalTransact = store.transact.bind(store)
    let arrived = 0
    let release
    const barrier = new Promise((resolve) => { release = resolve })
    store.transact = async (ops) => { if (++arrived === 2) release(); await barrier; return originalTransact(ops) }
    const outcomes = await Promise.allSettled([1, 2].map(() => uploadCv(store, req(upload(cvPdf(), { revision: initial.revision })), account, initial.id)))
    assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(outcomes.find((x) => x.status === 'rejected').reason.status, 409)
    assert.equal((await listCvs(store, account))[0].currentVersion.number, 3)
    assert.equal((await readdir(join(directory, 'uploads'))).filter((x) => x.endsWith('.pdf')).length, 3)
    assert.equal((await store.get('candidate-profile:' + account.id)).custom, 'keep')
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})
