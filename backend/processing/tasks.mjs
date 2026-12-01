import { createHash, randomUUID } from 'node:crypto'

export const taskKey = (id) => 'processing-task:' + id
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export const taskPolicy = Object.freeze({ version: 'processing-v1', maxAttempts: 3, leaseMs: 45_000, timeoutMs: 15_000, retryBaseMs: 1000 })
const iso = (at) => new Date(at).toISOString()
const timestamp = (at) => { const value = Number(at); if (!Number.isFinite(value) || value < 0) throw new TypeError('Invalid task clock'); return value }
const safeErrors = new Set(['page-limit', 'text-limit', 'no-readable-text', 'unreadable-pdf', 'unreadable-docx', 'unsafe-docx', 'docx-expansion-limit', 'parse-failed', 'source-missing', 'source-changed', 'worker-timeout', 'worker-failed', 'storage-unavailable', 'lease-expired', 'version-unavailable'])
export const safeTaskError = (code) => safeErrors.has(code) ? code : 'worker-failed'
const permanentErrors = new Set(['page-limit', 'text-limit', 'no-readable-text', 'unreadable-pdf', 'unreadable-docx', 'unsafe-docx', 'docx-expansion-limit', 'source-missing', 'source-changed', 'version-unavailable'])

export function taskPlan({ kind, ownerId, companyId = null, documentId, sourceKey, sourceHash, sourceType, parserVersion, taxonomyVersion }, at = Date.now()) {
  if (!['cv-parse', 'jd-parse'].includes(kind) || !ownerId || !documentId || !sourceKey || !/^[a-f0-9]{64}$/.test(sourceHash) || !['pdf', 'docx', 'text'].includes(sourceType) || !parserVersion || !taxonomyVersion) throw new TypeError('Invalid task input')
  const identity = { kind, ownerId, companyId, documentId, sourceHash, sourceType, parserVersion, taxonomyVersion, policyVersion: taskPolicy.version }
  const id = digest(JSON.stringify(identity))
  const task = { schemaVersion: 1, id, ...identity, sourceKey, state: 'Pending', attempts: 0, maxAttempts: taskPolicy.maxAttempts,
    createdAt: iso(timestamp(at)), updatedAt: iso(at), nextAttemptAt: iso(at), leaseUntil: null, token: null,
    result: null, errorCode: null, deadLetter: false, history: [] }
  return { task, operation: { type: 'create', key: taskKey(id), value: task, indexes: { scope: 'processing-tasks', secondary: 'processing-owner:' + ownerId } } }
}

export function taskProjection(task) {
  return { id: task.id, kind: task.kind, documentId: task.documentId, state: task.state, attempts: task.attempts,
    maxAttempts: task.maxAttempts, createdAt: task.createdAt, updatedAt: task.updatedAt, nextAttemptAt: task.nextAttemptAt,
    errorCode: task.errorCode, deadLetter: task.deadLetter, parserVersion: task.parserVersion, taxonomyVersion: task.taxonomyVersion }
}

export async function notifyTask(notify, id) {
  // Durable row is the queue/outbox. Lost hints never lose work or fail a committed upload.
  if (notify) { try { await notify(id) } catch { /* reconciler polls the committed task */ } }
}

export async function claimTask(store, id, at = Date.now()) {
  timestamp(at)
  const task = await store.get(taskKey(id))
  if (!task || ['Completed', 'Failed'].includes(task.state)) return null
  if (task.state === 'Processing' && Date.parse(task.leaseUntil) > at) return null
  if (task.state === 'Pending' && Date.parse(task.nextAttemptAt) > at) return null
  if (task.attempts >= task.maxAttempts) {
    await store.update(taskKey(id), { ...task, state: 'Failed', errorCode: 'lease-expired', deadLetter: true,
      token: null, leaseUntil: null, nextAttemptAt: null, updatedAt: iso(at) }, task)
    return null
  }
  const token = randomUUID()
  const next = { ...task, state: 'Processing', attempts: task.attempts + 1, token,
    leaseUntil: iso(at + taskPolicy.leaseMs), nextAttemptAt: null, updatedAt: iso(at), errorCode: null,
    history: [...task.history, { attempt: task.attempts + 1, token, outputKey: `${task.id}-${token}.json`, startedAt: iso(at) }] }
  return await store.update(taskKey(id), next, task) ? next : null
}

export async function finishTask(store, claimed, result, changes = [], at = Date.now()) {
  timestamp(at)
  const current = await store.get(taskKey(claimed.id))
  if (!current || current.state !== 'Processing' || current.token !== claimed.token || Date.parse(current.leaseUntil) <= at) return false
  const completed = { ...current, state: 'Completed', result, errorCode: null, token: null, leaseUntil: null,
    nextAttemptAt: null, updatedAt: iso(at), completedAt: iso(at) }
  return store.transact([{ type: 'update', key: taskKey(current.id), expected: current, value: completed }, ...changes])
}

export async function failTask(store, claimed, code, at = Date.now()) {
  timestamp(at)
  const current = await store.get(taskKey(claimed.id))
  if (!current || current.state !== 'Processing' || current.token !== claimed.token || Date.parse(current.leaseUntil) <= at) return false
  const errorCode = safeTaskError(code)
  const terminal = permanentErrors.has(errorCode) || current.attempts >= current.maxAttempts
  const next = { ...current, state: terminal ? 'Failed' : 'Pending', token: null, leaseUntil: null, updatedAt: iso(at), errorCode,
    nextAttemptAt: terminal ? null : iso(at + taskPolicy.retryBaseMs * 2 ** (current.attempts - 1)), deadLetter: terminal }
  return store.update(taskKey(current.id), next, current)
}
