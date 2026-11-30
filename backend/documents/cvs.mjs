import { randomUUID } from 'node:crypto'
import { cvKey, cvScope, documentSchemaVersion, legacyCv, planLegacyProfile, profileKey, versionKey, versionScope } from './contracts.mjs'
import { ingestCv } from './ingestion.mjs'
import { digest, notifyTask, taskPlan } from '../processing/tasks.mjs'
import { versionWithProcessing } from '../processing/results.mjs'
import { cvParserVersion } from './structured.mjs'
import { taxonomy } from '../taxonomy/skills.mjs'
import { docxMime, privateDocumentResponse } from './formats.mjs'
import { validateDocx } from './docx.mjs'

export class DocumentError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
export const documentFail = (status, message) => { throw new DocumentError(status, message) }
export const maxDocumentBytes = 3 * 1024 * 1024
const conflict = () => documentFail(409, 'CV vừa thay đổi. Tải lại thư viện rồi thử lại.')
const candidateOnly = (account) => { if (account.role !== 'candidate') documentFail(403, 'Thư viện CV chỉ dành cho ứng viên.') }
const safeName = (name) => name.replace(/[\u0000-\u001f\u007f/\\]/g, '_').slice(-160) || 'cv.pdf'

export async function documentFile(file) {
  if (!(file instanceof File) || !file.size || !/\.(pdf|docx)$/i.test(file.name)) documentFail(400, 'Chọn tệp PDF hoặc DOCX có nội dung.')
  const sourceType = file.name.toLowerCase().endsWith('.docx') ? 'docx' : 'pdf'
  const contentType = sourceType === 'docx' ? docxMime : 'application/pdf'
  if (file.type && ![contentType, 'application/octet-stream'].includes(file.type)) documentFail(415, 'Loại tệp không khớp PDF hoặc DOCX.')
  if (file.size > maxDocumentBytes) documentFail(413, 'Tài liệu tối đa 3 MB.')
  const bytes = Buffer.from(await file.arrayBuffer())
  if (sourceType === 'pdf' && bytes.subarray(0, 5).toString('ascii') !== '%PDF-') documentFail(400, 'Nội dung tệp không đúng định dạng PDF.')
  if (sourceType === 'docx') {
    try { validateDocx(bytes) } catch { documentFail(400, 'DOCX không hợp lệ, chứa nội dung không hỗ trợ hoặc vượt giới hạn giải nén.') }
  }
  return { bytes, fileName: safeName(file.name), sourceType, contentType }
}

export async function documentUpload(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) documentFail(415, 'Tải lên bằng biểu mẫu PDF hoặc DOCX.')
  let form
  try { form = await request.formData() } catch { documentFail(400, 'Không đọc được biểu mẫu tài liệu.') }
  const file = form.get('cv') ?? form.get('jd')
  return { ...await documentFile(file), form }
}

function cvProjection(cv, version, defaultId) {
  return { id: cv.id, name: cv.name, revision: cv.revision, currentVersionId: cv.currentVersionId,
    createdAt: cv.createdAt ?? null, updatedAt: cv.updatedAt ?? null, isDefault: cv.id === defaultId,
    currentVersion: versionProjection(version) }
}
export function versionProjection(version) {
  return { id: version.id, cvId: version.cvId, number: version.number, fileName: version.fileName,
    uploadedAt: version.uploadedAt ?? null, processingState: version.processingState, parserVersion: version.parserVersion ?? null,
    processingError: version.processingError ?? null, processingTaskId: version.processingTaskId ?? null }
}

async function profileState(store, account, materialize = false) {
  let profile = await store.get(profileKey(account.id))
  if (materialize && legacyCv(account.id, profile)) {
    if (!await store.transact(planLegacyProfile(account.id, profile).operations)) conflict()
    profile = await store.get(profileKey(account.id))
  }
  return profile
}

export async function resolveCv(store, account, id, { materialize = false } = {}) {
  candidateOnly(account)
  const profile = await profileState(store, account, materialize)
  const legacy = legacyCv(account.id, profile)
  const cv = id === legacy?.cv.id ? legacy.cv : await store.get(cvKey(id))
  if (!cv || cv.candidateId !== account.id || cv.deletedAt) documentFail(404, 'Không tìm thấy CV trong thư viện của bạn.')
  return { cv, profile, legacy }
}

export async function resolveCvVersion(store, account, cvId, id) {
  const { cv, legacy } = await resolveCv(store, account, cvId)
  const version = id === legacy?.version.id ? legacy.version : await store.get(versionKey(id))
  if (!version || version.cvId !== cv.id || version.candidateId !== account.id) documentFail(404, 'Không tìm thấy phiên bản CV.')
  return { cv, version }
}

export async function listCvs(store, account) {
  candidateOnly(account)
  const profile = await profileState(store, account)
  const legacy = legacyCv(account.id, profile)
  const rows = (await store.list(cvScope(account.id))).filter((cv) => cv.candidateId === account.id && !cv.deletedAt)
  if (legacy && !rows.some((cv) => cv.id === legacy.cv.id)) rows.push(legacy.cv)
  const defaultId = profile?.defaultCvId ?? legacy?.cv.id
  const items = await Promise.all(rows.map(async (cv) => {
    const version = cv.currentVersionId === legacy?.version.id ? legacy.version : await store.get(versionKey(cv.currentVersionId))
    return version?.candidateId === account.id && version.cvId === cv.id ? cvProjection(cv, await versionWithProcessing(store, version), defaultId) : null
  }))
  return items.filter(Boolean).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id))
}

export async function listCvVersions(store, account, id) {
  const { cv, legacy } = await resolveCv(store, account, id)
  const rows = legacy ? [legacy.version] : await store.list(versionScope(cv.id))
  return Promise.all(rows.filter((v) => v.candidateId === account.id && v.cvId === id).sort((a, b) => b.number - a.number).map(async (v) => versionProjection(await versionWithProcessing(store, v))))
}

function resumeFor(version) { return { fileKey: version.fileKey, fileName: version.fileName, uploadedAt: version.uploadedAt } }
export async function uploadCv(store, request, account, id, processing = false) {
  candidateOnly(account)
  const upload = await documentUpload(request)
  const profile = await profileState(store, account, true)
  const current = id ? (await resolveCv(store, account, id)).cv : null
  if (current && Number(upload.form.get('revision')) !== current.revision) conflict()
  const cvId = current?.id ?? randomUUID()
  const number = current ? (await store.get(versionKey(current.currentVersionId)))?.number + 1 : 1
  if (!Number.isInteger(number) || number > 20) documentFail(409, 'Mỗi CV tối đa 20 phiên bản được lưu.')
  const count = profile?.cvCount ?? (profile?.defaultCvId ? 1 : 0)
  if (!current && count >= 20) documentFail(409, 'Thư viện tối đa 20 CV, bao gồm CV đã xóa khỏi danh sách.')
  const uploadedAt = new Date().toISOString()
  const version = { schemaVersion: documentSchemaVersion, id: randomUUID(), cvId, candidateId: account.id, number,
    fileKey: randomUUID() + '.' + upload.sourceType, fileName: upload.fileName, sourceType: upload.sourceType,
    uploadedAt, processingState: 'Unprocessed', parsedKey: null, parserVersion: null }
  const plan = processing ? taskPlan({ kind: 'cv-parse', ownerId: account.id, documentId: version.id,
    sourceKey: version.fileKey, sourceHash: digest(upload.bytes), sourceType: upload.sourceType, parserVersion: cvParserVersion, taxonomyVersion: taxonomy.version }) : null
  const ingestion = plan ? { processingState: 'Pending', processingError: null, parserVersion: cvParserVersion, parsed: null } : await ingestCv(upload.bytes, version.id, upload.sourceType)
  if (plan) version.processingTaskId = plan.task.id
  version.processingState = ingestion.processingState
  version.processingError = ingestion.processingError
  version.parserVersion = ingestion.parserVersion
  if (ingestion.parsed) version.parsedKey = randomUUID() + '.json'
  const cv = { ...(current ?? {}), schemaVersion: documentSchemaVersion, id: cvId, candidateId: account.id,
    name: current?.name ?? upload.fileName, currentVersionId: version.id, revision: (current?.revision ?? 0) + 1,
    createdAt: current?.createdAt ?? uploadedAt, updatedAt: uploadedAt, deletedAt: null }
  const isDefault = !profile?.defaultCvId || profile.defaultCvId === cvId
  const nextProfile = { ...(profile ?? {}), accountId: account.id, schemaVersion: documentSchemaVersion,
    cvCount: count + (current ? 0 : 1), ...(isDefault ? { defaultCvId: cvId, resume: resumeFor(version) } : {}), updatedAt: uploadedAt }
  const operations = [
    current ? { type: 'update', key: cvKey(cvId), value: cv, expected: current } : { type: 'create', key: cvKey(cvId), value: cv, indexes: { scope: cvScope(account.id) } },
    { type: 'create', key: versionKey(version.id), value: version, indexes: { scope: versionScope(cvId) } },
    profile ? { type: 'update', key: profileKey(account.id), value: nextProfile, expected: profile } :
      { type: 'create', key: profileKey(account.id), value: nextProfile, indexes: { scope: 'candidate-profiles' } },
  ]
  if (plan) operations.push(plan.operation)
  let transactionAttempted = false
  let rejected = false
  try {
    await store.putFile(version.fileKey, upload.bytes, { contentType: upload.contentType })
    if (ingestion.parsed) await store.putFile(version.parsedKey, Buffer.from(JSON.stringify(ingestion.parsed)), { contentType: 'application/json' })
    transactionAttempted = true
    if (!await store.transact(operations)) { rejected = true; conflict() }
  } catch (error) {
    // A transport timeout may follow a committed transaction. Never delete that committed file.
    const committed = await store.get(versionKey(version.id)).catch(() => undefined)
    if (committed?.fileKey === version.fileKey) { if (plan) await notifyTask(processing.notify, plan.task.id); return cvProjection(cv, await versionWithProcessing(store, committed), nextProfile.defaultCvId) }
    // Unknown transaction outcomes retain objects for reconciliation; a primary-key miss can
    // precede a late commit and is not proof that deletion is safe.
    if ((!transactionAttempted || rejected) && committed !== undefined) {
      await store.removeFile(version.fileKey).catch(() => {})
      if (version.parsedKey) await store.removeFile(version.parsedKey).catch(() => {})
    }
    throw error
  }
  if (plan) await notifyTask(processing.notify, plan.task.id)
  return cvProjection(cv, await versionWithProcessing(store, version), nextProfile.defaultCvId)
}

export async function changeCv(store, account, id, data, remove = false) {
  const { cv, profile } = await resolveCv(store, account, id, { materialize: true })
  if (data.revision !== cv.revision) conflict()
  if (data.isDefault !== undefined && data.isDefault !== true) documentFail(400, 'Chọn CV mặc định mới thay vì bỏ mặc định.')
  const name = data.name === undefined ? cv.name : typeof data.name === 'string' ? data.name.trim() : ''
  if (!name || name.length > 160) documentFail(400, 'Tên CV cần từ 1 đến 160 ký tự.')
  const updatedAt = new Date().toISOString()
  const next = { ...cv, name, revision: cv.revision + 1, updatedAt, ...(remove ? { deletedAt: updatedAt } : {}) }
  const version = await store.get(versionKey(cv.currentVersionId))
  const nextProfile = { ...profile, updatedAt }
  if (remove && profile.defaultCvId === cv.id) { nextProfile.defaultCvId = null; nextProfile.resume = null }
  else if (data.isDefault) { nextProfile.defaultCvId = cv.id; nextProfile.resume = resumeFor(version) }
  if (!await store.transact([
    { type: 'update', key: cvKey(cv.id), expected: cv, value: next },
    { type: 'update', key: profileKey(account.id), expected: profile, value: nextProfile },
  ])) conflict()
  return remove ? { removed: true } : cvProjection(next, await versionWithProcessing(store, version), nextProfile.defaultCvId)
}

export async function readCvFile(store, account, cvId, id, download) {
  const { version } = await resolveCvVersion(store, account, cvId, id)
  let file
  try { file = await store.getFile(version.fileKey) } catch { documentFail(404, 'Tệp CV chưa sẵn sàng hoặc không còn tồn tại.') }
  return privateDocumentResponse(file, version.fileName, download)
}

export async function readParsedCv(store, account, cvId, id) {
  const resolved = await resolveCvVersion(store, account, cvId, id)
  const version = await versionWithProcessing(store, resolved.version)
  if (!version.parsedKey) return { processingState: version.processingState, errorCode: version.processingError ?? null, document: null }
  try {
    const file = await store.getFile(version.parsedKey)
    return { processingState: version.processingState, errorCode: null, document: JSON.parse(Buffer.from(file.bytes).toString('utf8')) }
  } catch { documentFail(409, 'Dữ liệu phân tích chưa sẵn sàng. CV gốc vẫn được giữ nguyên.') }
}
