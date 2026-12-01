import { applicationStatuses, isApplicationStatus } from '../../shared/application-workflow.mjs'

export const applicationHistoryVersion = 1
const validTime = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
const validIdempotencyKey = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

export function initialApplicationHistory(application, candidate) {
  const changedAt = validTime(application.submittedAt)
  return [{
    eventType: 'status-transition', previousStatus: null, newStatus: applicationStatuses[0],
    changedBy: candidate.id, changedByName: candidate.name, changedByRole: 'candidate',
    changedAt, note: null, requestId: null,
  }]
}

export function legacyApplicationHistory(application) {
  if (!isApplicationStatus(application?.status) || application.status === 'Đã kết thúc') return null
  if (application.status === applicationStatuses[0]) {
    return { complete: true, needsReview: false, events: [{
      eventType: 'status-transition', previousStatus: null, newStatus: application.status,
      changedBy: application.candidateId ?? null, changedByName: application.candidateName ?? null,
      changedByRole: 'candidate', changedAt: validTime(application.submittedAt), note: null, requestId: null,
    }] }
  }
  // Preserve the saved status without inventing intermediate steps, actors, notes, or timestamps.
  return { complete: false, needsReview: true, events: [{
    eventType: 'legacy-snapshot', previousStatus: null, newStatus: application.status,
    changedBy: null, changedByName: null, changedByRole: null, changedAt: null, note: null, requestId: null,
  }] }
}

export function planLegacyHistoryMigration(application) {
  if (!application?.id || !application?.jobId || !isApplicationStatus(application.status)) {
    return { migratable: false, needsReview: true, reason: 'unknown-status-or-identity', operations: [], rollback: [] }
  }
  if (Array.isArray(application.statusHistory) && application.statusHistory.length && application.statusHistoryVersion === applicationHistoryVersion) {
    return { migratable: true, needsReview: application.statusHistoryComplete === false, reason: 'already-migrated', operations: [], rollback: [] }
  }
  const projection = legacyApplicationHistory(application)
  if (!projection) return { migratable: false, needsReview: true, reason: 'ambiguous-terminal-status', operations: [], rollback: [] }
  const next = { ...application, statusHistoryVersion: applicationHistoryVersion,
    statusHistoryComplete: projection.complete, statusHistoryNeedsReview: projection.needsReview,
    statusHistory: projection.events }
  const key = 'application:' + application.id
  return { migratable: true, needsReview: projection.needsReview, reason: projection.needsReview ? 'legacy-snapshot' : 'initial-status',
    operations: [{ type: 'update', key, expected: application, value: next }],
    rollback: [{ type: 'update', key, expected: next, value: application }] }
}

export function historyForTransition(application) {
  if (application.statusHistoryVersion === applicationHistoryVersion && Array.isArray(application.statusHistory)) {
    const last = application.statusHistory.at(-1)
    if (last?.newStatus !== application.status) throw new TypeError('Application history does not match current status')
    return { events: application.statusHistory, complete: application.statusHistoryComplete !== false,
      needsReview: application.statusHistoryNeedsReview === true }
  }
  const legacy = legacyApplicationHistory(application)
  if (!legacy) throw new TypeError('Ambiguous application status needs review')
  return legacy
}

export function appendStatusTransition(application, actor, newStatus, note, requestId, changedAt = new Date().toISOString()) {
  if (!isApplicationStatus(application.status) || !isApplicationStatus(newStatus) || !actor?.id || !actor?.name || !['candidate', 'recruiter'].includes(actor.role)) {
    throw new TypeError('Invalid application transition')
  }
  if (!validIdempotencyKey(requestId) || !Number.isFinite(Date.parse(changedAt))) throw new TypeError('Invalid application event metadata')
  if (note !== null && (typeof note !== 'string' || note.length > 500)) throw new TypeError('Invalid application note')
  const current = historyForTransition(application)
  if (current.events.length >= 8) throw new TypeError('Application history limit exceeded')
  const duplicate = current.events.find((event) => event.requestId === requestId)
  if (duplicate) {
    if (duplicate.newStatus !== newStatus || duplicate.changedBy !== actor.id || duplicate.note !== note) throw new TypeError('Application request ID reused')
    return { duplicate: true, history: current.events, complete: current.complete, needsReview: current.needsReview }
  }
  const event = { eventType: 'status-transition', previousStatus: application.status, newStatus,
    changedBy: actor.id, changedByName: actor.name, changedByRole: actor.role,
    changedAt: new Date(changedAt).toISOString(), note, requestId }
  return { duplicate: false, history: [...current.events, event], complete: current.complete, needsReview: current.needsReview }
}

export function publicStatusHistory(application) {
  let history
  try { history = historyForTransition(application) }
  catch { history = { events: [], complete: false, needsReview: true } }
  return { statusHistoryVersion: applicationHistoryVersion, statusHistoryComplete: history.complete,
    statusHistoryNeedsReview: history.needsReview, statusHistory: history.events.map((event) => ({ ...event })) }
}

export function validStatusRequestId(value) { return validIdempotencyKey(value) }
