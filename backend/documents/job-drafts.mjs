import { randomUUID } from 'node:crypto'
import { claimCompany, hasCompanyAccess } from '../companies.mjs'
import { documentFail, documentUpload } from './cvs.mjs'
import { documentPages, sourceMetadata } from './formats.mjs'
import { jdParserVersion, parseJdPages } from './structured.mjs'
import { endOfVietnamDay } from '../../shared/job-dates.mjs'
import { digest, notifyTask, taskKey, taskPlan } from '../processing/tasks.mjs'
import { taxonomy } from '../taxonomy/skills.mjs'

const draftKey = (id) => 'job-draft:' + id
const conflict = () => documentFail(409, 'Bản nháp đã thay đổi. Tải lại rồi xác nhận đúng phiên bản.')
const textFields = { title: 100, company: 120, department: 100, location: 120, summary: 2500, workMode: 60,
  employmentType: 60, overtime: 100, salary: 80, address: 260, experience: 100, applicationDeadline: 60 }
const fieldsList = ['responsibilities', 'requirements', 'benefits']

function draftFields(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) documentFail(400, 'Nội dung nháp không hợp lệ.')
  const result = {}
  for (const [key, max] of Object.entries(textFields)) {
    if (input[key] === undefined) continue
    if (typeof input[key] !== 'string' || input[key].length > max) documentFail(400, `Trường ${key} vượt giới hạn hoặc không hợp lệ.`)
    result[key] = input[key].trim()
  }
  for (const key of fieldsList) {
    if (input[key] === undefined) continue
    if (!Array.isArray(input[key]) || input[key].length > 12 || input[key].some((v) => typeof v !== 'string' || v.length > 350)) documentFail(400, `${key} tối đa 12 dòng, mỗi dòng 350 ký tự.`)
    result[key] = input[key].map((v) => v.trim()).filter(Boolean)
  }
  if (input.schedule !== undefined) {
    const schedule = input.schedule
    if (!schedule || ['days', 'start', 'end'].some((k) => typeof schedule[k] !== 'string' || schedule[k].length > 120)) documentFail(400, 'Lịch làm việc nháp không hợp lệ.')
    result.schedule = { days: schedule.days.trim(), start: schedule.start.trim(), end: schedule.end.trim() }
  }
  if (input.criteria !== undefined) {
    if (!Array.isArray(input.criteria) || input.criteria.length > 15 || input.criteria.some((c) => !c || typeof c.label !== 'string' || c.label.length > 80 || !Number.isInteger(c.weight) || c.weight < 0 || c.weight > 100 || typeof c.required !== 'boolean')) documentFail(400, 'Tiêu chí nháp không hợp lệ.')
    result.criteria = input.criteria.map(({ label, weight, required }) => ({ label: label.trim(), weight, required }))
  }
  return result
}

export function suggestions(parsed, company) {
  const result = { company }
  for (const key of Object.keys(textFields)) if (key !== 'company' && parsed.fields[key]?.value) result[key] = parsed.fields[key].value.slice(0, textFields[key])
  for (const key of fieldsList) result[key] = parsed[key].slice(0, 12).map((r) => r.text.slice(0, 350))
  result.summary = parsed.responsibilities.map((r) => r.text).join(' ').slice(0, 2500)
  const deadline = result.applicationDeadline
  if (deadline) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(deadline)
    const iso = match ? `${match[3]}-${match[2]}-${match[1]}` : deadline
    const valid = endOfVietnamDay(iso)
    if (valid) result.applicationDeadline = valid
    else { delete result.applicationDeadline; parsed.warnings.push('deadline-needs-review') }
  }
  if (parsed.responsibilities.length > 12 || parsed.requirements.length > 12 || parsed.benefits.length > 12 || parsed.normalizedText.length > 2500) parsed.warnings.push('source-may-exceed-form-limits')
  return result
}

async function projection(store, draft) {
  const task = draft.processingTaskId ? await store.get(taskKey(draft.processingTaskId)) : null
  return { id: draft.id, company: draft.company, companyId: draft.companyId, revision: draft.revision, state: draft.state,
    fields: draft.fields, parserVersion: draft.parserVersion, warnings: draft.warnings,
    processingState: draft.processingTaskId ? task?.state ?? 'Failed' : 'Completed', processingTaskId: draft.processingTaskId ?? null,
    processingError: task?.errorCode ?? null, createdAt: draft.createdAt, updatedAt: draft.updatedAt, jobId: draft.jobId ?? null }
}

export async function ownedDraft(store, account, id) {
  const draft = await store.get(draftKey(id))
  const company = draft ? await store.get('company:' + draft.companyId) : null
  if (!draft || !hasCompanyAccess(company, account)) documentFail(404, 'Không tìm thấy bản nháp bạn quản lý.')
  return draft
}

export async function listJobDrafts(store, account) {
  const companies = (await store.list('companies')).filter((c) => hasCompanyAccess(c, account))
  const lists = await Promise.all(companies.map((c) => store.list('company-drafts:' + c.id, 'secondary')))
  const rows = await Promise.all(lists.flat().filter((d) => d.state === 'Draft').map((d) => projection(store, d)))
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function createJobDraft(store, account, request, readJson, processing = false) {
  let companyName, pages, pdf, manualFields
  if (request.headers.get('content-type')?.startsWith('multipart/form-data;')) {
    const upload = await documentUpload(request)
    companyName = upload.form.get('company')
    pdf = upload
    if (!processing) {
      try { pages = await documentPages(upload.bytes, upload.sourceType) } catch { documentFail(422, 'Chưa đọc được JD. Dùng PDF hoặc DOCX có văn bản, hoặc nhập nội dung trực tiếp.') }
    }
  } else {
    const data = await readJson(request)
    companyName = data.company
    if (data.manualFields !== undefined) { manualFields = draftFields(data.manualFields); processing = false }
    if (typeof data.text !== 'string' || data.text.trim().length < 30 || data.text.length > 20_000) documentFail(400, 'Nội dung JD cần từ 30 đến 20.000 ký tự.')
    pages = [data.text]
  }
  if (typeof companyName !== 'string' || !companyName.trim() || companyName.trim().length > 120) documentFail(400, 'Nhập tên công ty để xác định phạm vi quản lý JD.')
  const company = await claimCompany(store, companyName.trim(), account)
  if (manualFields?.company && manualFields.company !== company.name) documentFail(400, 'Bản nháp không thể đổi sang công ty khác.')
  const id = randomUUID()
  const sourceType = pdf?.sourceType ?? 'text'
  const parsed = processing ? null : sourceMetadata(parseJdPages(pages, { documentId: id }), sourceType)
  const fields = manualFields ? { ...manualFields, company: company.name } : parsed ? suggestions(parsed, company.name) : { company: company.name }
  const at = new Date().toISOString()
  const sourceKey = processing ? randomUUID() + (pdf ? '.' + sourceType : '.txt') : null
  const sourceBytes = processing ? pdf?.bytes ?? Buffer.from(pages.join('\n')) : null
  const plan = processing ? taskPlan({ kind: 'jd-parse', ownerId: account.id, companyId: company.id, documentId: id,
    sourceKey, sourceHash: digest(sourceBytes), sourceType, parserVersion: jdParserVersion, taxonomyVersion: taxonomy.version }) : null
  const draft = { schemaVersion: 2, id, ownerId: account.id, companyId: company.id, company: company.name,
    revision: 1, state: 'Draft', fields, parserVersion: parsed?.parserVersion ?? jdParserVersion, warnings: parsed?.warnings ?? [],
    parsedKey: parsed ? randomUUID() + '.json' : null, sourceType,
    sourceFileKey: pdf ? sourceKey ?? randomUUID() + '.' + sourceType : null,
    ...(plan ? { sourceKey, processingTaskId: plan.task.id } : {}),
    createdAt: at, updatedAt: at }
  const quotaKey = 'draft-quota:' + company.id
  const quota = await store.get(quotaKey)
  if ((quota?.count ?? 0) >= 100) documentFail(409, 'Công ty đã lưu 100 tài liệu JD. Cần rà soát chính sách lưu trữ trước khi thêm.')
  let transactionAttempted = false
  let rejected = false
  try {
    if (parsed) await store.putFile(draft.parsedKey, Buffer.from(JSON.stringify(parsed)), { contentType: 'application/json' })
    if (processing) await store.putFile(sourceKey, sourceBytes, { contentType: pdf?.contentType ?? 'text/plain' })
    else if (pdf) await store.putFile(draft.sourceFileKey, pdf.bytes, { contentType: pdf.contentType })
    transactionAttempted = true
    if (!await store.transact([
      { type: 'create', key: draftKey(id), value: draft, indexes: { scope: 'job-drafts', secondary: 'company-drafts:' + company.id } },
      quota ? { type: 'update', key: quotaKey, expected: quota, value: { count: quota.count + 1 } } : { type: 'create', key: quotaKey, value: { count: 1 } },
      ...(plan ? [plan.operation] : []),
    ])) { rejected = true; conflict() }
  } catch (error) {
    const saved = await store.get(draftKey(id)).catch(() => undefined)
    if (saved?.id === draft.id) { if (plan) await notifyTask(processing.notify, plan.task.id); return projection(store, saved) }
    if ((!transactionAttempted || rejected) && saved !== undefined) {
      if (draft.parsedKey) await store.removeFile(draft.parsedKey).catch(() => {})
      if (draft.sourceFileKey) await store.removeFile(draft.sourceFileKey).catch(() => {})
      if (sourceKey && sourceKey !== draft.sourceFileKey) await store.removeFile(sourceKey).catch(() => {})
    }
    throw error
  }
  if (plan) await notifyTask(processing.notify, plan.task.id)
  return projection(store, draft)
}

export async function getJobDraft(store, account, id) {
  const draft = await ownedDraft(store, account, id)
  const result = await projection(store, draft)
  if (!draft.parsedKey || result.processingState !== 'Completed') return { ...result, parsed: null }
  const file = await store.getFile(draft.parsedKey)
  return { ...result, parsed: JSON.parse(Buffer.from(file.bytes).toString('utf8')) }
}

export async function saveJobDraft(store, account, id, data) {
  const draft = await ownedDraft(store, account, id)
  if ((await projection(store, draft)).processingState !== 'Completed') documentFail(409, 'JD chưa phân tích xong. Đợi hoàn thành hoặc tạo bản nháp mới từ nội dung có thể đọc.')
  if (draft.state !== 'Draft' || data.revision !== draft.revision) conflict()
  const fields = draftFields(data.fields)
  if (fields.company && fields.company !== draft.company) documentFail(400, 'Bản nháp không thể đổi sang công ty khác.')
  fields.company = draft.company
  const next = { ...draft, fields, revision: draft.revision + 1, updatedAt: new Date().toISOString() }
  if (!await store.update(draftKey(id), next, draft)) conflict()
  return projection(store, next)
}

export async function publishJobDraft(store, account, id, data, readJob) {
  const draft = await ownedDraft(store, account, id)
  if ((await projection(store, draft)).processingState !== 'Completed') documentFail(409, 'JD chưa phân tích xong; chưa thể xác nhận đăng.')
  if (data.confirmed !== true) documentFail(400, 'Xác nhận đã kiểm tra nội dung JD trước khi đăng.')
  if (draft.state === 'Published' && data.revision === draft.publishedFromRevision) return { job: await store.get('job:' + draft.jobId), created: false }
  if (draft.state !== 'Draft' || data.revision !== draft.revision) conflict()
  const job = { ...readJob(draft.fields, account), schemaVersion: 2, state: 'Published', jdDraftId: id, jdVersion: draft.revision,
    confirmedBy: account.id, confirmedAt: new Date().toISOString(), jdParsedKey: draft.parsedKey }
  const next = { ...draft, revision: draft.revision + 1, state: 'Published', jobId: job.id,
    publishedFromRevision: draft.revision, confirmedBy: account.id, confirmedAt: job.confirmedAt, updatedAt: job.confirmedAt }
  try {
    if (!await store.transact([
      { type: 'create', key: 'job:' + job.id, value: job, indexes: { scope: 'jobs' } },
      { type: 'update', key: draftKey(id), expected: draft, value: next },
    ])) {
      const winner = await store.get(draftKey(id))
      if (winner?.state === 'Published' && winner.publishedFromRevision === data.revision) return { job: await store.get('job:' + winner.jobId), created: false }
      conflict()
    }
  } catch (error) {
    const saved = await store.get(draftKey(id)).catch(() => undefined)
    if (saved?.jobId === job.id) return { job, created: true }
    throw error
  }
  return { job, created: true }
}
