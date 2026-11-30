import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { bootstrapAdmin, bootstrapAdministrator, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { taskPlan } from '../processing/tasks.mjs'
import { dynamoPageCursor, dynamoPageQuery } from '../storage/paging.mjs'
import { cvPdf } from './helpers/pdf.mjs'

const origin = 'http://127.0.0.1:4174'
const password = 'Synthetic-operator-test-42!'

test('Administrator is separate from HR, operations are paged/redacted, and CV access requires permission plus durable audit', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'jd-operator-api-'))
  const store = await openLocalStore(directory)
  const api = createApi(store, { documentProcessing: {} })
  const request = (path, { data, form, method = data || form ? 'POST' : 'GET', session, handler = api, requestOrigin = origin } = {}) => handler(new Request(origin + path, {
    method, headers: { Origin: requestOrigin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  const login = async (email) => (await request('/api/auth/login', { data: { email, password } })).headers.get('set-cookie').split(';')[0]
  try {
    await bootstrapAdmin(store, { email: 'operator-hr@example.invalid', password })
    const admin = await bootstrapAdministrator(store, { email: 'operator@example.invalid', password })
    const privileged = await bootstrapAdministrator(store, { email: 'operator-support@example.invalid', password, allowCvRead: true })
    assert.deepEqual(admin.permissions, [])
    await assert.rejects(bootstrapAdministrator(store, { email: 'operator-hr@example.invalid', password }), /another role/)
    const unchanged = await bootstrapAdministrator(store, { email: admin.email, password, allowCvRead: true })
    assert.deepEqual(unchanged.permissions, [], 'bootstrap must not silently elevate an existing operator')
    assert.equal((await request('/api/auth/register', { data: { name: 'Fake Admin', email: 'fake-admin@example.invalid', password, role: 'administrator' } })).status, 403)
    const operator = await login(admin.email)
    const support = await login(privileged.email)
    const hr = await login('operator-hr@example.invalid')
    const registered = await request('/api/auth/register', { data: { name: 'Synthetic Candidate', email: 'operator-candidate@example.invalid', password } })
    const candidate = registered.headers.get('set-cookie').split(';')[0]
    const path = '/api/administrator/processing'
    assert.equal((await request(path)).status, 401)
    assert.equal((await request(path, { session: candidate })).status, 403)
    assert.equal((await request(path, { session: hr })).status, 403)
    assert.equal((await request('/api/admin/jobs', { session: operator })).status, 403, 'operator role does not inherit recruiter permissions')
    assert.equal((await request('/api/cvs', { session: operator })).status, 403)
    assert.deepEqual(await (await request('/api/administrator/access', { session: operator })).json(), { operationsRead: true, auditRead: true, cvRead: false })

    const upload = new FormData(); upload.set('cv', cvPdf())
    const cvResponse = await request('/api/cvs', { session: candidate, form: upload })
    assert.equal(cvResponse.status, 201)
    const cv = await cvResponse.json()
    for (let index = 0; index < 2; index++) {
      const plan = taskPlan({ kind: 'cv-parse', ownerId: 'synthetic-owner-' + index, documentId: 'synthetic-document-' + index,
        sourceKey: 'synthetic-private.pdf', sourceHash: 'a'.repeat(64), sourceType: 'pdf', parserVersion: 'test-v1', taxonomyVersion: 'test-v1' })
      plan.operation.value = { ...plan.task, state: 'Failed', errorCode: 'unreadable-pdf', deadLetter: true, normalizedText: 'private-cv-text', token: 'private-lease-token' }
      assert.equal(await store.transact([plan.operation]), true)
    }
    const firstResponse = await request(path + '?limit=2', { session: operator })
    assert.equal(firstResponse.status, 200)
    const first = await firstResponse.json()
    assert.equal(first.items.length, 2)
    assert.equal(typeof first.cursor, 'string')
    const second = await (await request(path + '?limit=2&cursor=' + encodeURIComponent(first.cursor), { session: operator })).json()
    assert.equal(second.items.length, 1)
    assert.equal(second.cursor, null)
    assert.equal(new Set([...first.items, ...second.items].map((item) => item.id)).size, 3)
    const publicText = JSON.stringify([...first.items, ...second.items])
    for (const forbidden of ['sourceKey', 'sourceHash', 'token', 'normalizedText', 'private-cv-text', 'private-lease-token', 'ownerId', 'result']) assert.equal(publicText.includes(forbidden), false)
    assert.equal((await request(path + '?limit=101', { session: operator })).status, 400)
    assert.equal((await request(path + '?limit=-1', { session: operator })).status, 400)

    const filePath = `/api/administrator/cv-versions/${cv.currentVersionId}/file`
    const data = { reason: 'support-request' }
    assert.equal((await request(filePath, { session: operator, data })).status, 403)
    assert.equal((await request(filePath, { session: hr, data })).status, 403)
    assert.equal((await request(filePath, { session: support, data: { reason: 'free text should not enter logs' } })).status, 400)
    assert.equal((await request(filePath, { session: support, data, requestOrigin: 'https://untrusted.invalid' })).status, 403)
    let fileReads = 0
    const unavailableAudit = createApi({ ...store, async create(key, ...args) {
      if (key.startsWith('audit:')) return false
      return store.create(key, ...args)
    }, async getFile(...args) { fileReads += 1; return store.getFile(...args) } })
    assert.equal((await request(filePath, { session: support, data, handler: unavailableAudit })).status, 503)
    assert.equal(fileReads, 0, 'audit failure must prevent all CV bytes from being read')
    const result = await request(filePath, { session: support, data })
    assert.equal(result.status, 200)
    assert.equal(result.headers.get('cache-control'), 'no-store')
    assert.match(result.headers.get('content-type'), /application\/pdf/)
    assert.ok((await result.arrayBuffer()).byteLength > 0)
    await store.create('audit:expired-test', { id: 'expired-test', expiresAt: 1, action: 'expired-audit' }, { scope: 'audit-events' })
    const audit = await (await request('/api/administrator/audit?limit=100', { session: operator })).json()
    const accessEvent = audit.items.find((event) => event.action === 'cv.access-requested')
    assert.equal(accessEvent.actorId, privileged.id)
    assert.equal(accessEvent.resourceId, cv.currentVersionId)
    assert.equal(accessEvent.reason, data.reason)
    assert.equal(audit.items.some((event) => event.id === 'expired-test'), false)
    for (const field of ['email', 'fileKey', 'fileName', 'password', 'verifier', 'sourceText', 'note']) assert.equal(JSON.stringify(audit).includes('"' + field + '"'), false)
    assert.equal((await request('/api/administrator/audit', { method: 'DELETE', session: operator })).status, 404)
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
})

test('DynamoDB paging query has a fixed scope, bounded page and validated opaque LastEvaluatedKey without AWS calls', () => {
  const key = { key: { S: 'processing-task:synthetic' }, scope: { S: 'processing-tasks' } }
  const cursor = dynamoPageCursor(key)
  const query = dynamoPageQuery('synthetic-table', 'processing-tasks', { cursor, limit: 5 })
  assert.equal(query.TableName, 'synthetic-table')
  assert.equal(query.IndexName, 'scope')
  assert.equal(query.Limit, 5)
  assert.deepEqual(query.ExclusiveStartKey, key)
  assert.deepEqual(query.ExpressionAttributeValues, { ':scope': { S: 'processing-tasks' } })
  assert.throws(() => dynamoPageQuery('t', 'audit-events', { cursor }), /scope/)
  assert.throws(() => dynamoPageQuery('t', 'processing-tasks', { cursor: '!' }), /cursor/)
  assert.throws(() => dynamoPageQuery('t', 'processing-tasks', { limit: 101 }), /page/)
  assert.equal(dynamoPageCursor(undefined), null)
})
