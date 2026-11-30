import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, bootstrapDemoCandidate, createApi } from '../api.mjs'
import { starterJobs } from '../fixtures.mjs'
import { openLocalStore } from '../storage/local-store.mjs'

const origin = 'https://jdmatch.example'
const password = 'Test-password-original'
const candidateEmail = 'candidate@example.com'

function request(handler, path, data, session) {
  const headers = new Headers()
  if (data) {
    headers.set('Origin', origin)
    headers.set('Content-Type', 'application/json')
  }
  if (session) headers.set('Cookie', session)
  return handler(new Request(origin + '/api' + path, {
    method: data ? 'POST' : 'GET',
    headers,
    body: data ? JSON.stringify(data) : undefined,
  }))
}

test('demo login is opt-in and limited to the demo accounts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-demo-auth-'))
  const store = await openLocalStore(directory)
  try {
    const plain = createApi(store)
    assert.deepEqual(await (await request(plain, '/auth/options')).json(), { demo: false })
    assert.equal((await request(plain, '/auth/demo', { role: 'recruiter' })).status, 404)

    const candidate = await bootstrapDemoCandidate(store, { email: candidateEmail, password })
    const recruiter = await bootstrapAdmin(store, { email: 'hr@example.com', password, seedJobs: starterJobs })
    const demo = createApi(store, { demoAccounts: { candidate, recruiter } })
    assert.deepEqual(await (await request(demo, '/auth/options')).json(), { demo: true })
    for (const role of ['candidate', 'recruiter']) {
      const response = await request(demo, '/auth/demo', { role })
      assert.equal(response.status, 200)
      assert.equal((await response.json()).role, role)
      const session = response.headers.get('set-cookie').split(';', 1)[0]
      assert.equal((await request(demo, '/admin/jobs', undefined, session)).status, role === 'recruiter' ? 200 : 403)
    }
    const regularJob = { ...starterJobs[0], id: 'regular-hr-backend', company: 'Synthetic Independent Company' }
    const regular = await bootstrapAdmin(store, { email: 'regular-hr@example.invalid', password, seedJobs: [regularJob] })
    const login = await request(plain, '/auth/login', { email: regular.email, password })
    assert.equal(login.status, 200)
    const session = login.headers.get('set-cookie').split(';', 1)[0]
    for (const handler of [plain, demo]) {
      const jobs = await (await request(handler, '/admin/jobs', undefined, session)).json()
      assert.deepEqual(jobs.map((job) => job.id), [regularJob.id], 'regular HR sees only authorized jobs, even on demo-enabled server')
      assert.equal((await request(handler, `/admin/jobs/${starterJobs[0].id}/applications`, undefined, session)).status, 404)
      assert.equal((await request(handler, `/admin/jobs/${regularJob.id}/applications`, undefined, session)).status, 200)
    }
    const demoLogin = await request(demo, '/auth/demo', { role: 'recruiter' })
    const demoSession = demoLogin.headers.get('set-cookie').split(';', 1)[0]
    const demoJobs = await (await request(demo, '/admin/jobs', undefined, demoSession)).json()
    assert.equal(demoJobs.length, starterJobs.length)
    assert.equal(demoJobs.some((job) => job.id === regularJob.id), false, 'demo login does not grant access to another HR company')
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('remembered sessions persist and a reset link is consumed once', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-password-reset-'))
  const store = await openLocalStore(directory)
  const messages = []
  const handler = createApi(store, { sendPasswordReset: async (message) => { messages.push(message) } })
  const credentials = { email: candidateEmail, password }
  try {
    const register = await request(handler, '/auth/register', { ...credentials, name: 'Test candidate' })
    assert.equal(register.status, 201)
    const transient = await request(handler, '/auth/login', credentials)
    assert.equal(transient.status, 200)
    assert.doesNotMatch(transient.headers.get('set-cookie'), /Max-Age=/)

    const login = await request(handler, '/auth/login', { ...credentials, remember: true })
    const cookie = login.headers.get('set-cookie')
    assert.match(cookie, /HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/)
    const session = cookie.split(';', 1)[0]
    assert.equal((await (await request(handler, '/session', undefined, session)).json()).email, candidateEmail)

    const known = await request(handler, '/auth/forgot-password', { email: candidateEmail })
    const unknown = await request(handler, '/auth/forgot-password', { email: 'unknown@example.com' })
    assert.equal(known.status, 202)
    assert.equal(unknown.status, 202)
    assert.deepEqual(await known.json(), await unknown.json())
    assert.equal(messages.length, 1)
    assert.equal(messages[0].email, candidateEmail)
    const link = new URL(messages[0].link)
    assert.equal(link.origin, origin)
    const token = new URLSearchParams(link.hash.split('?')[1]).get('token')
    const updated = { token, password: 'New-test-password' }
    const racing = await Promise.all([
      request(handler, '/auth/reset-password', updated),
      request(handler, '/auth/reset-password', updated),
    ])
    assert.deepEqual(racing.map((response) => response.status).sort(), [200, 400])
    assert.equal((await request(handler, '/auth/reset-password', updated)).status, 400)
    assert.equal(await (await request(handler, '/session', undefined, session)).json(), null)
    assert.equal((await request(handler, '/auth/login', credentials)).status, 401)
    assert.equal((await request(handler, '/auth/login', { email: candidateEmail, password: updated.password })).status, 200)
  } finally {
    store.close()
    await rm(directory, { recursive: true, force: true })
  }
})
