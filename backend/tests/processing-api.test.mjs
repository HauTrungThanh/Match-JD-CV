import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApi, bootstrapAdmin } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { cvPdf } from './helpers/pdf.mjs'
import { claimTask, taskKey } from '../processing/tasks.mjs'
import { readdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

test('default local server starts a separate worker and completes an uploaded synthetic CV', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'processing-startup-'))
  const probe = createServer()
  await new Promise((resolvePromise) => probe.listen(0, '127.0.0.1', resolvePromise))
  const port = probe.address().port
  await new Promise((resolvePromise, reject) => probe.close((error) => error ? reject(error) : resolvePromise()))
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const child = spawn(process.execPath, ['backend/index.mjs', '--data', directory, '--port', String(port)], { cwd: root, windowsHide: true, stdio: 'ignore' })
  const base = `http://127.0.0.1:${port}`
  try {
    let ready = false
    for (let i = 0; i < 100 && !ready; i++) {
      if (child.exitCode !== null) throw new Error('Local server exited before ready')
      try { ready = (await fetch(base + '/api/auth/options')).ok } catch { await delay(100) }
    }
    assert.equal(ready, true, 'local server did not start')
    const registered = await fetch(base + '/api/auth/register', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Synthetic', email: 'startup@example.invalid', password: 'Synthetic-Only-Password42!' }) })
    assert.equal(registered.status, 201)
    const cookie = registered.headers.get('set-cookie').split(';')[0]
    const form = new FormData(); form.set('cv', cvPdf('Synthetic PDF with enough text for worker startup verification.'))
    const uploaded = await fetch(base + '/api/cvs', { method: 'POST', headers: { Origin: base, Cookie: cookie }, body: form })
    assert.equal(uploaded.status, 201)
    const cv = await uploaded.json()
    let state = cv.currentVersion.processingState
    for (let i = 0; i < 100 && state !== 'Completed'; i++) {
      await delay(100)
      const response = await fetch(base + '/api/cvs', { headers: { Cookie: cookie } })
      state = (await response.json())[0]?.currentVersion.processingState
    }
    assert.equal(state, 'Completed', 'separate worker did not finish task')
  } finally {
    if (child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([once(child, 'exit'), delay(3000)]).catch(() => {})
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    await rm(directory, { recursive: true, force: true })
  }
})

test('upload atomically queues real Pending task; status is private and file usable before processing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-api-')), store = await openLocalStore(dir)
  const api = createApi(store, { documentProcessing: { notify: async () => { throw new Error('synthetic enqueue loss') } } })
  const origin = 'http://127.0.0.1:4174', password = 'Synthetic-Only-Password42!'
  const request = (path, session, data, method = data ? 'POST' : 'GET') => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data && !(data instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    body: data instanceof FormData ? data : data ? JSON.stringify(data) : undefined,
  }))
  try {
    const registration = await request('/api/auth/register', null, { name: 'Synthetic', email: 'processing@example.invalid', password })
    const session = registration.headers.get('set-cookie').split(';')[0]
    const other = (await request('/api/auth/register', null, { name: 'Other', email: 'other@example.invalid', password })).headers.get('set-cookie').split(';')[0]
    await bootstrapAdmin(store, { email: 'hr@example.invalid', password })
    const hr = (await request('/api/auth/login', null, { email: 'hr@example.invalid', password })).headers.get('set-cookie').split(';')[0]
    const form = new FormData(); form.set('cv', cvPdf('Synthetic PDF with enough readable text for processing later.'))
    const response = await request('/api/cvs', session, form)
    assert.equal(response.status, 201)
    const cv = await response.json(), id = cv.currentVersion.processingTaskId
    assert.equal(cv.currentVersion.processingState, 'Pending')
    assert.ok(id)
    assert.equal((await store.get(taskKey(id))).state, 'Pending')
    const statusPath = '/api/processing-tasks/' + id
    assert.equal((await request(statusPath)).status, 401)
    assert.equal((await request(statusPath, other)).status, 404)
    assert.equal((await request(statusPath, hr)).status, 404)
    const status = await (await request(statusPath, session)).json()
    assert.equal(status.state, 'Pending')
    for (const key of ['sourceKey', 'sourceHash', 'ownerId', 'history', 'result', 'token']) assert.equal(key in status, false)
    const claim = await claimTask(store, id)
    assert.ok(claim)
    assert.equal((await (await request(statusPath, session)).json()).state, 'Processing')
    const listed = await (await request('/api/cvs', session)).json()
    assert.equal(listed[0].currentVersion.processingState, 'Processing')
    assert.equal((await request(`/api/cvs/${cv.id}/versions/${cv.currentVersionId}/file`, session)).status, 200)
    const parsed = await (await request(`/api/cvs/${cv.id}/versions/${cv.currentVersionId}/parsed`, session)).json()
    assert.equal(parsed.processingState, 'Processing'); assert.equal(parsed.document, null)
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})

test('producer database conflict rolls back CV and task together and removes proven unused files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'processing-producer-')), store = await openLocalStore(dir)
  let refuse = false
  const wrapped = { ...store, transact: (operations) => refuse ? Promise.resolve(false) : store.transact(operations) }
  const api = createApi(wrapped, { documentProcessing: {} })
  const origin = 'http://127.0.0.1:4174'
  try {
    const registered = await api(new Request(origin + '/api/auth/register', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Synthetic', email: 'rollback@example.invalid', password: 'Synthetic-Only-Password42!' }) }))
    const session = registered.headers.get('set-cookie').split(';')[0]
    refuse = true
    const form = new FormData(); form.set('cv', cvPdf('Synthetic document with enough text to exercise rollback.'))
    const uploaded = await api(new Request(origin + '/api/cvs', { method: 'POST', headers: { Origin: origin, Cookie: session }, body: form }))
    assert.equal(uploaded.status, 409)
    assert.deepEqual(await store.list('processing-tasks'), [])
    assert.deepEqual((await readdir(join(dir, 'uploads'))).filter((name) => name !== 'logos'), [])
  } finally { store.close(); await rm(dir, { recursive: true, force: true }) }
})
