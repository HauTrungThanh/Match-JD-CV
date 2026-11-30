import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi, bootstrapAdmin } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { taskKey, taskPlan, taskPolicy, digest, claimTask } from '../processing/tasks.mjs'
import { parseIsolated, processTask, processTaskPage } from '../processing/worker.mjs'
import { cvParserVersion } from '../documents/structured.mjs'
import { taxonomy } from '../taxonomy/skills.mjs'
import { unicodePdf } from './helpers/unicode-pdf.mjs'

const password = 'Synthetic-Only-Password42!', origin = 'http://127.0.0.1:4174'
const source = unicodePdf(['Họ tên: Ứng viên tổng hợp', 'Kỹ năng: React.js, JS, AWS', 'Học vấn', 'Cử nhân công nghệ thông tin'])
async function queueCv(store, id, at) {
  const plan = taskPlan({ kind: 'cv-parse', ownerId: 'synthetic', documentId: id, sourceKey: id + '.pdf',
    sourceHash: digest(source), sourceType: 'pdf', parserVersion: cvParserVersion, taxonomyVersion: taxonomy.version }, at)
  await store.putFile(id + '.pdf', source)
  await store.transact([plan.operation])
  return plan.task.id
}

test('actual isolated CV/JD parser completes API tasks; pending draft cannot edit/publish; immutable source retained', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-flow-')), store = await openLocalStore(dir)
  const api = createApi(store, { documentProcessing: {} })
  const req = (path, session, data, method = data ? 'POST' : 'GET') => api(new Request(origin + path, { method,
    headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data && !(data instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
  }))
  try {
    const session = (await req('/api/auth/register', null, { name: 'Synthetic', email: 'flow@example.invalid', password })).headers.get('set-cookie').split(';')[0]
    const form = new FormData(); form.set('cv', new File([source], 'synthetic.pdf', { type: 'application/pdf' }))
    const cv = await (await req('/api/cvs', session, form)).json()
    const before = await store.get('cv-version:' + cv.currentVersionId)
    assert.equal((await processTask(store, before.processingTaskId)).state, 'Completed')
    assert.deepEqual(await store.get('cv-version:' + before.id), before, 'source CV version is never mutated')
    assert.equal((await processTask(store, before.processingTaskId)).state, 'Skipped')
    const parsed = await (await req(`/api/cvs/${cv.id}/versions/${before.id}/parsed`, session)).json()
    assert.equal(parsed.processingState, 'Completed')
    assert.deepEqual(parsed.document.normalizedSkills.map((s) => s.id), ['react', 'javascript', 'aws'])
    assert.equal((await (await req('/api/cvs', session)).json())[0].currentVersion.processingState, 'Completed')
    await bootstrapAdmin(store, { email: 'flow-hr@example.invalid', password })
    const hr = (await req('/api/auth/login', null, { email: 'flow-hr@example.invalid', password })).headers.get('set-cookie').split(';')[0]
    const text = 'Vị trí: Frontend Developer\nĐịa điểm: TP. Hồ Chí Minh\nNhiệm vụ: Xây dựng giao diện\nYêu cầu: React.js và JS\nƯu tiên: AWS\nHạn nộp hồ sơ: 31/12/2099'
    const draft = await (await req('/api/admin/job-drafts', hr, { company: 'Synthetic Flow', text })).json()
    assert.equal(draft.processingState, 'Pending')
    assert.equal((await req(`/api/processing-tasks/${draft.processingTaskId}`, session)).status, 404)
    assert.equal((await req(`/api/processing-tasks/${draft.processingTaskId}`, hr)).status, 200)
    assert.equal((await req(`/api/admin/job-drafts/${draft.id}`, hr, { revision: 1, fields: {} }, 'PATCH')).status, 409)
    assert.equal((await req(`/api/admin/job-drafts/${draft.id}/publish`, hr, { revision: 1, confirmed: true })).status, 409)
    assert.equal((await processTask(store, draft.processingTaskId)).state, 'Completed')
    const completed = await (await req(`/api/admin/job-drafts/${draft.id}`, hr)).json()
    assert.equal(completed.processingState, 'Completed'); assert.equal(completed.revision, 2)
    assert.equal(completed.fields.title, 'Frontend Developer')
    assert.equal(completed.fields.applicationDeadline, '2099-12-31T16:59:59.999Z')
    assert.equal((await (await req('/api/jobs')).json()).length, 0, 'parsed JD remains private Draft')
    const manual = await (await req('/api/admin/job-drafts', hr, { company: 'Synthetic Flow', text, manualFields: { title: 'My manually reviewed title' } })).json()
    assert.equal(manual.processingState, 'Completed'); assert.equal(manual.fields.title, 'My manually reviewed title')
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('persisted queue survives worker crash and DB reopen; stale output cannot replace recovered result', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-restart-'))
  let store = await openLocalStore(dir)
  try {
    const id = await queueCv(store, 'restart', 1000)
    await assert.rejects(processTask(store, id, { clock: () => 1000, afterOutput: async () => { throw new Error('synthetic crash after output') } }), /synthetic crash/)
    const interrupted = await store.get(taskKey(id))
    assert.equal(interrupted.state, 'Processing'); assert.equal(interrupted.attempts, 1)
    const abandonedKey = interrupted.history[0].outputKey
    assert.ok((await store.getFile(abandonedKey)).size)
    store.close(); store = await openLocalStore(dir)
    const recovered = await processTaskPage(store, { clock: () => 1000 + taskPolicy.leaseMs })
    assert.equal(recovered.results[0].state, 'Completed')
    const done = await store.get(taskKey(id))
    assert.equal(done.attempts, 2); assert.notEqual(done.result.parsedKey, abandonedKey)
    assert.equal((await processTask(store, id)).state, 'Skipped')
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('worker timeout, transient output failure, missing source and exhausted leases recover with bounds', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-faults-')), store = await openLocalStore(dir)
  try {
    const id = await queueCv(store, 'timeout', 1000)
    const first = await processTask(store, id, { clock: () => 1000, parse: (task, bytes) => parseIsolated(task, bytes, { timeoutMs: 1 }) })
    assert.equal(first.errorCode, 'worker-timeout'); assert.equal((await store.get(taskKey(id))).state, 'Pending')
    let failOutput = true
    const failing = { ...store, putFile: async (...args) => { if (failOutput) { failOutput = false; throw new Error('synthetic storage failure') } return store.putFile(...args) } }
    assert.equal((await processTask(failing, id, { clock: () => 2000 })).state, 'FailedAttempt')
    assert.equal((await processTask(store, id, { clock: () => 4000 })).state, 'Completed')
    const missing = await queueCv(store, 'missing', 1000)
    await store.removeFile('missing.pdf')
    assert.equal((await processTask(store, missing, { clock: () => 1000 })).errorCode, 'source-missing')
    assert.equal((await store.get(taskKey(missing))).deadLetter, true)
    const crash = await queueCv(store, 'crash', 1000)
    for (let attempt = 0; attempt < 3; attempt++) assert.ok(await claimTask(store, crash, 1000 + attempt * taskPolicy.leaseMs))
    assert.equal(await claimTask(store, crash, 1000 + 3 * taskPolicy.leaseMs), null)
    assert.equal((await store.get(taskKey(crash))).state, 'Failed')
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('completion response lost after commit is recovered, and paged reconciliation advances without loading full queue', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-commit-')), store = await openLocalStore(dir)
  try {
    const id = await queueCv(store, 'commit', 1000)
    const wrapped = { ...store, transact: async (ops) => { const success = await store.transact(ops); if (success) throw new Error('synthetic response loss'); return success } }
    assert.equal((await processTask(wrapped, id, { clock: () => 1000 })).state, 'Completed')
    await queueCv(store, 'page-two', 1000)
    await queueCv(store, 'page-three', 1000)
    let cursor = '', count = 0, pages = 0
    do {
      const page = await processTaskPage(store, { cursor, limit: 1, clock: () => 1000 })
      assert.equal(page.results.length, 1); count += page.results.length; pages++; cursor = page.cursor
    } while (cursor)
    assert.equal(count, 3); assert.equal(pages, 3)
    await assert.rejects(store.page('processing-tasks', { limit: 1000 }), /Invalid local page/)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})
