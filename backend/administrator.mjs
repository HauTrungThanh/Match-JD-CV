import { randomUUID } from 'node:crypto'
import { privateDocumentResponse } from './documents/formats.mjs'
import { DocumentError } from './documents/cvs.mjs'
import { safeTaskError, taskProjection } from './processing/tasks.mjs'

const denied = () => { throw new DocumentError(403, 'Chức năng này chỉ dành cho quản trị hệ thống có quyền tương ứng.') }
export function administratorAccess(account) {
  if (account?.role !== 'administrator') denied()
  return { operationsRead: true, auditRead: true, cvRead: Array.isArray(account.permissions) && account.permissions.includes('cv:read') }
}

export async function writeAdministratorAudit(store, account, action, resourceType, resourceId, reason = null) {
  administratorAccess(account)
  const at = new Date().toISOString()
  const event = { id: randomUUID(), actorId: account.id, actorRole: 'administrator', action,
    resourceType, resourceId, reason, at, expiresAt: Math.floor(Date.now() / 1000) + 90 * 24 * 60 * 60 }
  if (!await store.create(`audit:${at}:${event.id}`, event, { scope: 'audit-events', expires: event.expiresAt })) {
    throw new DocumentError(503, 'Chưa ghi được nhật ký truy cập. Thử lại sau.')
  }
  return event
}

export async function administratorPage(store, account, url, type) {
  administratorAccess(account)
  const cursor = url.searchParams.get('cursor') ?? ''
  const rawLimit = url.searchParams.get('limit') ?? '25'
  if (cursor.length > 1500 || !/^\d{1,3}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) {
    throw new DocumentError(400, 'Phân trang không hợp lệ. Giới hạn từ 1 đến 100 mục.')
  }
  const scope = type === 'processing' ? 'processing-tasks' : 'audit-events'
  let page
  try { page = await store.page(scope, { cursor, limit: Number(rawLimit) }) }
  catch (error) { if (error instanceof TypeError) throw new DocumentError(400, 'Con trỏ phân trang không hợp lệ.'); throw error }
  const items = type === 'processing' ? page.items.map((task) => ({ ...taskProjection(task), errorCode: task.errorCode ? safeTaskError(task.errorCode) : null })) : page.items.filter((event) => event.expiresAt > Date.now() / 1000).map((event) => ({
    id: event.id, actorId: event.actorId, actorRole: event.actorRole, action: event.action,
    resourceType: event.resourceType, resourceId: event.resourceId, reason: event.reason, at: event.at,
  }))
  if (type === 'processing') await writeAdministratorAudit(store, account, 'processing.list', 'processing-tasks', 'page')
  return { items, cursor: page.cursor }
}

export async function administratorCv(store, account, id, data) {
  if (!administratorAccess(account).cvRead) denied()
  if (!['support-request', 'security-investigation'].includes(data.reason)) throw new DocumentError(400, 'Chọn lý do truy cập CV hợp lệ.')
  const version = await store.get('cv-version:' + id)
  if (!version?.fileKey) throw new DocumentError(404, 'Không tìm thấy phiên bản CV.')
  await writeAdministratorAudit(store, account, 'cv.access-requested', 'cv-version', id, data.reason)
  const file = await store.getFile(version.fileKey)
  return privateDocumentResponse(file, version.fileName, true)
}
