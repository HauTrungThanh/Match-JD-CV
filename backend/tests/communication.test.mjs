import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrapAdmin, bootstrapAdministrator, createApi } from '../api.mjs'
import { openLocalStore } from '../storage/local-store.mjs'
import { commitStatusNotification, markConversationRead, messagesPage, notificationSettings, notificationsPage, readNotification, saveNotificationSettings, sendMessage } from '../applications/communication.mjs'
import { companyIdForName } from '../companies.mjs'
import { cvPdf } from './helpers/pdf.mjs'

async function fixture(run) {
  const directory = await mkdtemp(join(tmpdir(), 'jd-communication-')), store = await openLocalStore(directory)
  const api = createApi(store), origin = 'http://127.0.0.1:4174', password = 'Synthetic-communication-Password42!'
  const request = (path, { session, data, form, method = data || form ? 'POST' : 'GET' } = {}) => api(new Request(origin + path, {
    method, headers: { Origin: origin, ...(session ? { Cookie: session } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}) },
    body: form ?? (data ? JSON.stringify(data) : undefined),
  }))
  try {
    const hrAccount = await bootstrapAdmin(store, { email: 'hr@example.invalid', password })
    const otherHrAccount = await bootstrapAdmin(store, { email: 'other-hr@example.invalid', password })
    await bootstrapAdministrator(store, { email: 'operator@example.invalid', password })
    const login = async (email) => (await request('/api/auth/login', { data: { email, password } })).headers.get('set-cookie').split(';')[0]
    const hr = await login(hrAccount.email), otherHr = await login(otherHrAccount.email), operator = await login('operator@example.invalid')
    const register = async (email) => {
      const response = await request('/api/auth/register', { data: { name: 'Synthetic Candidate', email, password } })
      return { account: await response.json(), session: response.headers.get('set-cookie').split(';')[0] }
    }
    const candidate = await register('candidate@example.invalid'), other = await register('other@example.invalid')
    const jobResponse = await request('/api/admin/jobs', { session: hr, data: { confirmed: true, title: 'Synthetic Developer',
      company: 'Communication Test Company', department: 'Engineering', location: 'Hồ Chí Minh', summary: 'Synthetic only.',
      responsibilities: ['Synthetic task'], criteria: [{ label: 'Manual evidence', weight: 100, required: true }] } })
    assert.equal(jobResponse.status, 201)
    const job = await jobResponse.json(), form = new FormData()
    form.set('jobId', job.id); form.set('cv', cvPdf())
    const submitted = await request('/api/applications', { session: candidate.session, form })
    assert.equal(submitted.status, 201)
    await run({ store, request, hr, hrAccount, otherHr, otherHrAccount, operator, candidate, other, job, application: await submitted.json() })
  } finally { store.close(); await rm(directory, { recursive: true, force: true }) }
}

test('in-app notification is atomic with ATS, replay-deduplicated, candidate-private, readable and controlled by CAS settings', async () => fixture(async ({ store, request, hr, operator, candidate, other, application }) => {
  const path = '/api/admin/applications/' + application.id
  const data = { status: 'Đang xem xét', requestId: randomUUID(), note: 'Private HR note; never send to candidate' }
  const [a, b] = await Promise.all([request(path, { session: hr, data, method: 'PATCH' }), request(path, { session: hr, data, method: 'PATCH' })])
  assert.equal(a.status, 200); assert.equal(b.status, 200)
  let response = await request('/api/notifications', { session: candidate.session })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const page = await response.json()
  assert.equal(page.items.length, 1); assert.equal(page.unreadCount, 1); assert.equal(page.items[0].status, data.status)
  assert.equal(JSON.stringify(page).includes('Private HR'), false)
  for (const field of ['note', 'assessment', 'evidence', 'fileKey', 'criteria', 'changedBy']) assert.equal(field in page.items[0], false)
  const mark = '/api/notifications/' + page.items[0].id + '/read'
  assert.equal((await request(mark, { session: other.session, data: {} })).status, 404)
  assert.equal((await request('/api/notifications', { session: operator })).status, 403)
  assert.equal((await request('/api/notifications')).status, 401)
  assert.equal((await request(mark, { session: candidate.session, data: {} })).status, 200)
  assert.equal((await (await request('/api/notifications', { session: candidate.session })).json()).unreadCount, 0)
  const settings = await (await request('/api/notification-settings', { session: candidate.session })).json()
  assert.equal(settings.statusNotifications, true)
  assert.equal((await request('/api/notification-settings', { session: candidate.session, method: 'PATCH', data: { ...settings, statusNotifications: false } })).status, 200)
  assert.equal((await request('/api/notification-settings', { session: candidate.session, method: 'PATCH', data: settings })).status, 409)
  assert.equal((await request(path, { session: hr, data: { status: 'Mời phỏng vấn', requestId: randomUUID() }, method: 'PATCH' })).status, 200)
  assert.equal((await (await request('/api/notifications', { session: candidate.session })).json()).items.length, 1)
  assert.equal((await store.get('application:' + application.id)).status, 'Mời phỏng vấn')
}))

test('notification failure/retry and opt-out race keep ATS/inbox consistent; bounded ring cursor is private and stable', async () => fixture(async ({ store, request, hr, candidate, other, application, job }) => {
  const transact = store.transact.bind(store), path = '/api/admin/applications/' + application.id
  const data = { status: 'Đang xem xét', requestId: randomUUID() }
  store.transact = async () => { throw new Error('Synthetic pre-commit outage') }
  assert.equal((await request(path, { session: hr, data, method: 'PATCH' })).status, 500)
  assert.equal((await store.get('application:' + application.id)).status, 'Đã nộp')
  assert.equal((await notificationsPage(store, candidate.account)).items.length, 0)
  let lostResponse = true
  store.transact = async (ops) => { const saved = await transact(ops); if (saved && lostResponse) { lostResponse = false; throw new Error('Synthetic lost response') }; return saved }
  assert.equal((await request(path, { session: hr, data, method: 'PATCH' })).status, 500)
  store.transact = transact
  assert.equal((await request(path, { session: hr, data, method: 'PATCH' })).status, 200)
  assert.equal((await notificationsPage(store, candidate.account)).items.length, 1)
  let changeSettings = true
  store.transact = async (ops) => {
    if (changeSettings) { changeSettings = false; const s = await notificationSettings(store, candidate.account); await saveNotificationSettings(store, candidate.account, { ...s, statusNotifications: false }) }
    return transact(ops)
  }
  assert.equal((await request(path, { session: hr, data: { status: 'Mời phỏng vấn', requestId: randomUUID() }, method: 'PATCH' })).status, 200)
  assert.equal((await notificationsPage(store, candidate.account)).items.length, 1, 'opt-out wins; failed transaction did not deliver')
  store.transact = transact
  const s = await notificationSettings(store, candidate.account); await saveNotificationSettings(store, candidate.account, { ...s, statusNotifications: true })
  for (let index = 0; index < 105; index++) {
    const source = await store.get('application:' + application.id)
    const next = { ...source, statusHistory: [...source.statusHistory.slice(-2), { requestId: randomUUID(), changedAt: new Date().toISOString() }] }
    assert.equal(await commitStatusNotification(store, source, next, job), true)
  }
  const first = await notificationsPage(store, candidate.account)
  assert.equal(first.retainedLimit, 100); assert.equal(first.items.length, 20)
  await assert.rejects(() => notificationsPage(store, other.account, first.nextCursor), { status: 400 })
  await assert.rejects(() => notificationsPage(store, candidate.account, 'null'), { status: 400 })
  const all = [...first.items]; let cursor = first.nextCursor
  while (cursor) { const page = await notificationsPage(store, candidate.account, cursor); all.push(...page.items); cursor = page.nextCursor }
  assert.equal(all.length, 100); assert.equal(new Set(all.map((item) => item.id)).size, 100)
  await assert.rejects(() => readNotification(store, other.account, first.items[0].id), { status: 404 })
}))

test('conversation API permits participants only, escapes as plain text, deduplicates and keeps individual monotonic read state', async () => fixture(async ({ store, request, candidate, other, hr, hrAccount, otherHr, otherHrAccount, operator, application, job }) => {
  const path = `/api/applications/${application.id}/messages`, body = '<script>synthetic text</script>\nChào bạn, hẹn trao đổi.'
  const data = { body, requestId: randomUUID() }
  for (const session of [other.session, otherHr]) {
    assert.equal((await request(path, { session })).status, 404)
    assert.equal((await request(path, { session, data })).status, 404)
  }
  assert.equal((await request(path, { session: operator })).status, 403)
  assert.equal((await request(path)).status, 401)
  assert.equal((await request(path, { session: candidate.session, data })).status, 201)
  assert.equal((await request(path, { session: candidate.session, data })).status, 200)
  assert.equal((await request(path, { session: candidate.session, data: { ...data, body: 'different' } })).status, 409)
  assert.equal((await request(path, { session: hr, data: { body: ' ', requestId: randomUUID() } })).status, 400)
  assert.equal((await request(path, { session: hr, data: { body: 'x'.repeat(2001), requestId: randomUUID() } })).status, 400)
  const reply = await request(path, { session: hr, data: { body: 'Xin chào ứng viên.', requestId: randomUUID() } })
  assert.equal(reply.status, 201)
  let page = await (await request(path, { session: candidate.session })).json()
  assert.equal(page.items[0].body, body); assert.equal(page.items.length, 2); assert.equal(page.lastReadSequence, 0)
  assert.equal(page.items[1].authorId, hrAccount.id)
  const readPath = `/api/applications/${application.id}/read`
  assert.equal((await request(readPath, { session: candidate.session, data: { throughSequence: 3 } })).status, 400)
  assert.equal((await request(readPath, { session: candidate.session, data: { throughSequence: 2 } })).status, 200)
  assert.equal((await (await request(readPath, { session: candidate.session, data: { throughSequence: 1 } })).json()).lastReadSequence, 2)
  assert.equal((await (await request(path, { session: hr })).json()).lastReadSequence, 0)
  page = await (await request(path, { session: candidate.session })).json(); assert.equal(page.lastReadSequence, 2)
  const companyKey = 'company:' + companyIdForName(job.company), company = await store.get(companyKey)
  await store.update(companyKey, { ...company, memberIds: [...(company.memberIds ?? []), otherHrAccount.id] }, company)
  assert.equal((await request(path, { session: otherHr })).status, 200)
  const updated = await store.get(companyKey); await store.update(companyKey, { ...updated, memberIds: [] }, updated)
  assert.equal((await request(path, { session: otherHr })).status, 404)
}))

test('conversation chunk pagination, concurrent sends, failure/retry, revocation race and bounded capacity use atomic records', async () => fixture(async ({ store, candidate, other, hrAccount, otherHrAccount, application, job }) => {
  const id = application.id, transact = store.transact.bind(store), data = { requestId: randomUUID(), body: 'Concurrent same request' }
  const both = await Promise.all([sendMessage(store, candidate.account, id, data), sendMessage(store, candidate.account, id, data)])
  assert.equal(both.filter((item) => item.created).length, 1)
  for (let i = 0; i < 44; i++) await sendMessage(store, i % 2 ? hrAccount : candidate.account, id, { requestId: randomUUID(), body: 'Synthetic message ' + i })
  let page = await messagesPage(store, candidate.account, id)
  assert.deepEqual(page.items.map((item) => item.sequence), [41, 42, 43, 44, 45])
  const sequences = page.items.map((item) => item.sequence)
  while (page.nextCursor) { page = await messagesPage(store, candidate.account, id, page.nextCursor); sequences.push(...page.items.map((item) => item.sequence)) }
  assert.equal(sequences.length, 45); assert.equal(new Set(sequences).size, 45)
  const foreignCursor = Buffer.from(JSON.stringify({ scope: 'different-app', before: 21 })).toString('base64url')
  await assert.rejects(() => messagesPage(store, candidate.account, id, foreignCursor), { status: 400 })
  await assert.rejects(() => messagesPage(store, other.account, id), { status: 404 })
  store.transact = async () => { throw new Error('Synthetic before commit') }
  const retry = { requestId: randomUUID(), body: 'Retry after outage' }
  await assert.rejects(() => sendMessage(store, candidate.account, id, retry))
  assert.equal((await messagesPage(store, candidate.account, id)).messageCount, 45)
  let lost = true
  store.transact = async (ops) => { const saved = await transact(ops); if (saved && lost) { lost = false; throw new Error('Synthetic lost response') }; return saved }
  await assert.rejects(() => sendMessage(store, candidate.account, id, retry))
  store.transact = transact
  assert.equal((await sendMessage(store, candidate.account, id, retry)).created, false)
  assert.equal((await messagesPage(store, candidate.account, id)).messageCount, 46)
  const companyKey = 'company:' + companyIdForName(job.company), company = await store.get(companyKey)
  await store.update(companyKey, { ...company, memberIds: [otherHrAccount.id] }, company)
  let revoke = true
  store.transact = async (ops) => {
    if (revoke) { revoke = false; const current = await store.get(companyKey); await store.update(companyKey, { ...current, memberIds: [] }, current) }
    return transact(ops)
  }
  await assert.rejects(() => sendMessage(store, otherHrAccount, id, { requestId: randomUUID(), body: 'Denied revocation race' }), { status: 404 })
  store.transact = transact
  assert.equal((await messagesPage(store, candidate.account, id)).messageCount, 46)
  const threadKey = 'conversation:' + id, thread = await store.get(threadKey)
  await store.update(threadKey, { ...thread, messageCount: 1000 }, thread)
  await assert.rejects(() => sendMessage(store, candidate.account, id, { requestId: randomUUID(), body: 'Over limit' }), { status: 409 })
  assert.equal((await markConversationRead(store, candidate.account, id, { throughSequence: 46 })).lastReadSequence, 46)
}))
