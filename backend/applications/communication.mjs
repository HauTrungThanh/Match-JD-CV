import { createHash } from 'node:crypto'
import { companyIdForName, hasCompanyAccess } from '../companies.mjs'
import { validStatusRequestId } from './history.mjs'

export class CommunicationError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const fail = (status, message) => { throw new CommunicationError(status, message) }
const settingsKey = (id) => 'notification-settings:' + id
const inboxKey = (id) => 'notification-inbox:' + id
const threadKey = (id) => 'conversation:' + id
const chunkKey = (id, page) => `conversation-chunk:${id}:${page}`
const receiptKey = (id, actor) => `conversation-read:${id}:${actor}`
const operation = (key, current, value) => current
  ? { type: 'update', key, expected: current, value } : { type: 'create', key, value }
const encodeCursor = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
function decodeCursor(value) {
  if (typeof value !== 'string' || value.length > 600 || !/^[A-Za-z0-9_-]+$/.test(value)) fail(400, 'Con trỏ trang không hợp lệ.')
  try { return JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) } catch { fail(400, 'Con trỏ trang không hợp lệ.') }
}
function cursorBefore(cursor, scope, maximum = Number.MAX_SAFE_INTEGER) {
  const data = decodeCursor(cursor)
  if (!data || Object.keys(data).sort().join(',') !== 'before,scope' || data.scope !== scope ||
      !Number.isSafeInteger(data.before) || data.before < 1 || data.before > maximum) fail(400, 'Con trỏ không thuộc trang này.')
  return data.before
}
const candidateOnly = (account) => { if (account?.role !== 'candidate') fail(403, 'Thông báo này dành cho ứng viên.') }
async function settingsRecord(store, accountId) {
  const key = settingsKey(accountId)
  let current = await store.get(key)
  if (!current) {
    await store.create(key, { schemaVersion: 2, accountId, revision: 0, statusNotifications: true })
    current = await store.get(key)
  }
  if (!current) throw new Error('Notification settings unavailable')
  return current
}
export async function notificationSettings(store, account) {
  candidateOnly(account)
  const { revision, statusNotifications } = await settingsRecord(store, account.id)
  return { revision, statusNotifications }
}
export async function saveNotificationSettings(store, account, data) {
  candidateOnly(account)
  if (!Number.isInteger(data.revision) || typeof data.statusNotifications !== 'boolean') fail(400, 'Cài đặt thông báo không hợp lệ.')
  const current = await settingsRecord(store, account.id)
  if (data.revision !== current.revision) fail(409, 'Cài đặt vừa thay đổi. Tải lại rồi thử lại.')
  const next = { ...current, revision: current.revision + 1, statusNotifications: data.statusNotifications }
  if (!await store.update(settingsKey(account.id), next, current)) fail(409, 'Cài đặt vừa thay đổi. Tải lại rồi thử lại.')
  return { revision: next.revision, statusNotifications: next.statusNotifications }
}

// In-app delivery is the atomic write itself; request replay uses the existing ATS history ID.
export async function commitStatusNotification(store, application, next, job) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const settings = await settingsRecord(store, application.candidateId)
    const ops = [{ type: 'update', key: 'application:' + application.id, expected: application, value: next },
      { type: 'check', key: settingsKey(application.candidateId), expected: settings }]
    if (settings.statusNotifications) {
      const current = await store.get(inboxKey(application.candidateId))
      const event = next.statusHistory.at(-1)
      const sequence = (current?.sequence ?? 0) + 1
      const item = { id: `${application.id}.${event.requestId}`, sequence, applicationId: application.id,
        jobId: application.jobId, title: (application.jobSnapshot?.title ?? job.title ?? 'Tin tuyển dụng').slice(0, 160),
        status: next.status, createdAt: event.changedAt, readAt: null }
      const value = { schemaVersion: 2, accountId: application.candidateId, sequence,
        items: [...(current?.items ?? []), item].slice(-100) }
      ops.push(operation(inboxKey(application.candidateId), current, value))
    }
    if (await store.transact(ops)) return true
    const latest = await store.get('application:' + application.id)
    if (JSON.stringify(latest) !== JSON.stringify(application)) return false
  }
  return false
}
export async function notificationsPage(store, account, cursor = '') {
  candidateOnly(account)
  const before = cursor ? cursorBefore(cursor, account.id) : Number.MAX_SAFE_INTEGER
  const inbox = await store.get(inboxKey(account.id))
  const available = (inbox?.items ?? []).filter((item) => item.sequence < before).reverse()
  const items = available.slice(0, 20)
  return { items, nextCursor: available.length > 20 ? encodeCursor({ scope: account.id, before: items.at(-1).sequence }) : null,
    unreadCount: (inbox?.items ?? []).filter((item) => !item.readAt).length, retainedLimit: 100 }
}
export async function readNotification(store, account, id) {
  candidateOnly(account)
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await store.get(inboxKey(account.id))
    const found = current?.items.find((item) => item.id === id)
    if (!found) fail(404, 'Không tìm thấy thông báo.')
    if (found.readAt) return { readAt: found.readAt }
    const readAt = new Date().toISOString()
    const next = { ...current, items: current.items.map((item) => item.id === id ? { ...item, readAt } : item) }
    if (await store.update(inboxKey(account.id), next, current)) return { readAt }
  }
  fail(409, 'Thông báo vừa thay đổi. Thử lại sau.')
}

export async function conversationAccess(store, account, id) {
  if (!['candidate', 'recruiter'].includes(account?.role)) fail(403, 'Tài khoản không tham gia cuộc trao đổi này.')
  const application = await store.get('application:' + id)
  if (!application) fail(404, 'Không tìm thấy cuộc trao đổi.')
  if (account.role === 'candidate') {
    if (application.candidateId !== account.id) fail(404, 'Không tìm thấy cuộc trao đổi.')
    return { application, guard: null }
  }
  const job = await store.get('job:' + application.jobId)
  const company = job?.company ? await store.get('company:' + companyIdForName(job.company)) : null
  if (!job || job.ownerId !== account.id && !hasCompanyAccess(company, account)) fail(404, 'Không tìm thấy cuộc trao đổi.')
  return { application, guard: company ? { type: 'check', key: 'company:' + company.id, expected: company }
    : { type: 'check', key: 'job:' + job.id, expected: job } }
}
export async function messagesPage(store, account, id, cursor = '') {
  await conversationAccess(store, account, id)
  const thread = await store.get(threadKey(id))
  const count = thread?.messageCount ?? 0
  const before = cursor ? cursorBefore(cursor, id, count + 1) : count + 1
  if (cursor && (before - 1) % 20 !== 0) fail(400, 'Con trỏ không thuộc ranh giới trang.')
  const end = before - 1
  const page = end ? Math.floor((end - 1) / 20) : 0
  const chunk = end ? await store.get(chunkKey(id, page)) : null
  const receipt = await store.get(receiptKey(id, account.id))
  return { items: (chunk?.items ?? []).filter((item) => item.sequence < before), messageCount: count,
    lastReadSequence: receipt?.lastReadSequence ?? 0,
    nextCursor: page > 0 ? encodeCursor({ scope: id, before: page * 20 + 1 }) : null }
}
function messageText(value) {
  if (typeof value !== 'string') fail(400, 'Nội dung trao đổi không hợp lệ.')
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
  if (!text || text.length > 2000 || Buffer.byteLength(text) > 8000) fail(400, 'Tin nhắn cần từ 1 đến 2000 ký tự, tối đa 8000 bytes.')
  return text
}
export async function sendMessage(store, account, id, data) {
  if (!validStatusRequestId(data.requestId)) fail(400, 'Mã yêu cầu tin nhắn không hợp lệ.')
  const body = messageText(data.body)
  const requestKey = 'message-request:' + createHash('sha256').update(`${id}:${account.id}:${data.requestId}`).digest('hex')
  for (let attempt = 0; attempt < 3; attempt++) {
    const access = await conversationAccess(store, account, id)
    const existing = await store.get(requestKey)
    if (existing) {
      if (existing.body !== body) fail(409, 'Mã yêu cầu này đã dùng cho nội dung khác.')
      return { item: existing, created: false }
    }
    const thread = await store.get(threadKey(id))
    const sequence = (thread?.messageCount ?? 0) + 1
    if (sequence > 1000) fail(409, 'Cuộc trao đổi đã đạt giới hạn 1000 tin nhắn.')
    const page = Math.floor((sequence - 1) / 20)
    const chunk = await store.get(chunkKey(id, page))
    const item = { id: data.requestId, sequence, authorId: account.id, authorName: account.name,
      authorRole: account.role, body, createdAt: new Date().toISOString() }
    const ops = [operation(threadKey(id), thread, { schemaVersion: 2, applicationId: id, messageCount: sequence }),
      operation(chunkKey(id, page), chunk, { schemaVersion: 2, applicationId: id, page, items: [...(chunk?.items ?? []), item] }),
      { type: 'create', key: requestKey, value: item }]
    if (access.guard) ops.push(access.guard)
    if (await store.transact(ops)) return { item, created: true }
  }
  fail(409, 'Cuộc trao đổi vừa thay đổi. Gửi lại để thử lại.')
}
export async function markConversationRead(store, account, id, data) {
  const access = await conversationAccess(store, account, id)
  const thread = await store.get(threadKey(id))
  if (!Number.isInteger(data.throughSequence) || data.throughSequence < 0 || data.throughSequence > (thread?.messageCount ?? 0)) fail(400, 'Mốc đã đọc không hợp lệ.')
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await store.get(receiptKey(id, account.id))
    if ((current?.lastReadSequence ?? 0) >= data.throughSequence) return { lastReadSequence: current?.lastReadSequence ?? 0 }
    const next = { schemaVersion: 2, applicationId: id, accountId: account.id, lastReadSequence: data.throughSequence }
    const ops = [operation(receiptKey(id, account.id), current, next)]
    if (access.guard) ops.push(access.guard)
    if (await store.transact(ops)) return { lastReadSequence: next.lastReadSequence }
  }
  fail(409, 'Mốc đã đọc vừa thay đổi. Thử lại sau.')
}
