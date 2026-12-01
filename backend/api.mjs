import { createHash, randomBytes, randomUUID, scrypt as deriveKey, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { starterJobs } from './fixtures.mjs'
import { publicJob } from './public-job.mjs'
import { sampleDeadlineAfter } from './sample-job-dates.mjs'
import { endOfVietnamDay, toIsoDateTime, vietnamDayNumber } from '../shared/job-dates.mjs'
import { applicationStatuses, applicationTransition } from '../shared/application-workflow.mjs'
import { applicationAvailabilityMessage, jobApplicationAvailability } from '../shared/job-eligibility.mjs'
import { reviewPdf } from './matching/score.mjs'
import { evaluateApplication } from './matching/rubric.mjs'
import { appendStatusTransition, applicationHistoryVersion, initialApplicationHistory, publicStatusHistory, validStatusRequestId } from './applications/history.mjs'
import { acceptCompanyInvite, claimCompany, CompanyError, companyIdForName, getCompanyInvite, hasCompanyAccess, inviteCompanyHr, listCompanyMembers, listCompanies, readCompanyLogo, saveCompanyLogo, saveCompanyProfile, seedCompanyProfiles } from './companies.mjs'
import { getApplicantProfile, getPersonalProfile, getProfessionalProfile, ProfileError, readCandidateCv, recommendJobs, saveCandidateCv, saveProfessionalProfile, updatePersonalProfile } from './profile.mjs'
import { changeCv, documentFile, DocumentError, listCvs, listCvVersions, readCvFile, readParsedCv, resolveCvVersion, uploadCv } from './documents/cvs.mjs'
import { mimeForName, privateDocumentResponse } from './documents/formats.mjs'
import { createJobDraft, getJobDraft, listJobDrafts, publishJobDraft, saveJobDraft } from './documents/job-drafts.mjs'
import { taskKey, taskProjection } from './processing/tasks.mjs'
import { jobLifecycle, transitionJob } from './jobs/lifecycle.mjs'
import { JobSearchError, searchJobs } from './jobs/search.mjs'
import { administratorAccess, administratorCv, administratorPage } from './administrator.mjs'
import { CommunicationError, commitStatusNotification, markConversationRead, messagesPage, notificationSettings, notificationsPage, readNotification, saveNotificationSettings, sendMessage } from './applications/communication.mjs'

export const maxPdfBytes = 3 * 1024 * 1024
export const maxBodyBytes = maxPdfBytes + 32 * 1024
const sessionAge = 24 * 60 * 60
const rememberedSessionAge = 30 * sessionAge
const resetAge = 30 * 60
const scrypt = promisify(deriveKey)
const now = () => Math.floor(Date.now() / 1000)
const hash = (value) => createHash('sha256').update(value).digest('hex')

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const fail = (status, text) => { throw new ApiError(status, text) }

function requiredText(value, field, max) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length > max) fail(400, `${field} phải có từ 1 đến ${max} ký tự.`)
  return text
}

function emailAddress(value) {
  const email = requiredText(value, 'Email', 254).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Email không hợp lệ.')
  return email
}

function passwordText(value, min) {
  if (typeof value !== 'string' || value.length < min || value.length > 128) {
    fail(400, `Mật khẩu phải có từ ${min} đến 128 ký tự.`)
  }
  return value
}

async function passwordHash(password, salt) {
  return Buffer.from(await scrypt(password, salt, 64)).toString('hex')
}

function publicAccount({ id, name, email, role }) {
  return { id, name, email, role }
}

function privateJob(job, locked = job.criteriaLocked ?? false) {
  return { ...publicJob(job), criteria: job.criteria, criteriaLocked: locked, criteriaVersion: job.criteriaVersion ?? 1,
    state: job.state ?? 'Published', effectiveState: jobLifecycle(job), lifecycleVersion: job.lifecycleVersion ?? 1, jdVersion: job.jdVersion ?? 1 }
}

async function hasLockedCriteria(store, job) {
  return job.criteriaLocked === true || (await store.list('job:' + job.id)).length > 0
}

function publicApplication({ id, jobId, candidateId, candidateName, fileName, submittedAt, status, cvId, cvVersionId, jobSnapshot }) {
  return { id, jobId, candidateId, candidateName, fileName, submittedAt, status, ...(cvId ? { cvId, cvVersionId } : {}),
    ...(jobSnapshot ? { jobSnapshot: publicJob(jobSnapshot) } : {}) }
}

function privateApplication(application, job) {
  return { ...publicApplication(application), hasCv: true, criteriaVersion: application.criteriaVersion ?? 1,
    reviewState: application.reviewState ?? (application.review?.manualReview ? 'manual' : 'completed'),
    manualReview: application.review?.manualReview === true, evidence: application.review?.evidence ?? {},
    assessment: evaluateApplication(job, application), ...publicStatusHistory(application) }
}

function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
}

async function jsonBody(request) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    fail(415, 'Yêu cầu này cần dữ liệu JSON.')
  }
  const text = await request.text()
  if (text.length > 24_000) fail(413, 'Dữ liệu biểu mẫu quá lớn.')
  let data
  try { data = JSON.parse(text) } catch { fail(400, 'Dữ liệu JSON không hợp lệ.') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(400, 'Dữ liệu biểu mẫu không hợp lệ.')
  return data
}

function cookieKey(url) {
  return url.protocol === 'https:' ? '__Host-jdm_session' : 'jdm_session'
}

function sessionToken(request, url) {
  const key = cookieKey(url) + '='
  const cookie = (request.headers.get('cookie') ?? '').split(';').map((part) => part.trim())
  const value = cookie.find((part) => part.startsWith(key))?.slice(key.length)
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null
}

function cookie(url, token, maxAge) {
  const secure = url.protocol === 'https:' ? '; Secure' : ''
  const persistence = maxAge === undefined ? '' : `; Max-Age=${maxAge}`
  return `${cookieKey(url)}=${token}; Path=/; HttpOnly; SameSite=Lax${persistence}${secure}`
}

async function sessionAccount(store, request, url) {
  const token = sessionToken(request, url)
  if (!token) return null
  const session = await store.get('session:' + hash(token))
  if (!session || session.expiresAt <= now()) return null
  const account = await store.get('user:' + session.email)
  return account?.id === session.accountId && account.credentialVersion === session.credentialVersion ? account : null
}

async function openSession(store, account, request, url, { status = 200, remember = false } = {}) {
  const prior = sessionToken(request, url)
  if (prior) await store.remove('session:' + hash(prior))
  const token = randomBytes(32).toString('hex')
  const expiresAt = now() + (remember ? rememberedSessionAge : sessionAge)
  await store.create('session:' + hash(token), {
    email: account.email, accountId: account.id, credentialVersion: account.credentialVersion, expiresAt,
  }, { expires: expiresAt })
  return json(publicAccount(account), status, { 'Set-Cookie': cookie(url, token, remember ? rememberedSessionAge : undefined) })
}

async function throttle(store, type, identifier, max) {
  const windowSeconds = 15 * 60
  const expiresAt = (Math.floor(now() / windowSeconds) + 1) * windowSeconds
  const key = 'rate:' + hash(`${type}:${expiresAt}:${identifier}`)
  if (await store.bump(key, expiresAt) > max) fail(429, 'Bạn đã gửi quá nhiều yêu cầu. Vui lòng thử lại sau.')
}

async function addAccount(store, { email, name, password, role }) {
  const salt = randomBytes(16).toString('hex')
  const account = { id: randomUUID(), name, email, role, salt, verifier: await passwordHash(password, salt) }
  return await store.create('user:' + email, account) ? account : null
}

export async function bootstrapAdmin(store, { email, password, seedJobs = [], seedCompanies = [] }) {
  const address = emailAddress(email)
  let account = await store.get('user:' + address)
  if (!account) {
    account = await addAccount(store, {
      email: address, name: 'Quản trị tuyển dụng', password: passwordText(password, 12), role: 'recruiter',
    }) ?? await store.get('user:' + address)
  }
  if (account?.role !== 'recruiter') throw new Error('Địa chỉ quản trị trùng với tài khoản ứng viên.')
  const publishedAt = Date.now()
  await Promise.all(seedJobs.map(async (job, index) => {
    const key = 'job:' + job.id
    const seedPublishedAt = toIsoDateTime(job.publishedAt) ?? new Date(publishedAt - index * 60_000).toISOString()
    if (await store.create(key, {
      ...job, ownerId: account.id,
      ...(job.company && !job.companyId ? { companyId: companyIdForName(job.company) } : {}),
      criteriaLocked: false, criteriaVersion: 1, publishedAt: seedPublishedAt,
    }, { scope: 'jobs' })) return

    // These IDs come from the synthetic sample catalog. Backfill only absent/invalid dates,
    // retaining all existing job content and any publication timestamp that parses correctly.
    const existing = await store.get(key)
    if (!existing) return
    const existingPublishedAt = toIsoDateTime(existing.publishedAt)
    const next = {
      ...existing,
      publishedAt: existingPublishedAt ?? seedPublishedAt,
      applicationDeadline: toIsoDateTime(existing.applicationDeadline) ?? sampleDeadlineAfter(existingPublishedAt ?? seedPublishedAt),
    }
    if (next.publishedAt !== existing.publishedAt || next.applicationDeadline !== existing.applicationDeadline) {
      await store.update(key, next, existing)
    }
  }))
  await seedCompanyProfiles(store, account, seedJobs, seedCompanies)
  return account
}

export async function bootstrapDemoCandidate(store, { email, password }) {
  const address = emailAddress(email)
  const key = 'user:' + address
  const account = await store.get(key) ?? await addAccount(store, {
    email: address, name: 'Ứng viên Demo', password: passwordText(password, 8), role: 'candidate',
  }) ?? await store.get(key)
  if (account?.role !== 'candidate') throw new Error('Email demo phải thuộc tài khoản ứng viên.')
  return account
}

export async function bootstrapAdministrator(store, { email, password, allowCvRead = false }) {
  const address = emailAddress(email)
  const existing = await store.get('user:' + address)
  if (existing) {
    if (existing.role !== 'administrator') throw new Error('Operator email already belongs to another role')
    return existing
  }
  const account = { id: randomUUID(), email: address, name: 'Quản trị hệ thống', role: 'administrator',
    permissions: allowCvRead === true ? ['cv:read'] : [], salt: randomBytes(16).toString('hex') }
  account.verifier = await passwordHash(passwordText(password, 12), account.salt)
  if (!await store.create('user:' + address, account)) throw new Error('Operator account was created concurrently; retry without changing permissions')
  return account
}

async function requestReset(store, email, url, sendPasswordReset) {
  const account = await store.get('user:' + email)
  if (!account) return
  const token = randomBytes(32).toString('hex')
  const key = 'reset:' + hash(token)
  const expires = now() + resetAge
  if (!await store.create(key, {
    email, accountId: account.id, credentialVersion: account.credentialVersion, expires,
  }, { expires })) throw new Error('Could not create password reset token')
  const link = new URL('/#dat-lai-mat-khau?token=' + token, url.origin)
  try {
    await sendPasswordReset({ email, link: link.href })
  } catch {
    await store.remove(key).catch(() => {})
    console.error('JD Match API: password reset delivery failed')
  }
}

async function resetPassword(store, token, password) {
  const invalid = 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.'
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) fail(400, invalid)
  const key = 'reset:' + hash(token)
  const reset = await store.get(key)
  if (!reset) fail(400, invalid)
  const accountKey = 'user:' + reset.email
  const account = await store.get(accountKey)
  if (account?.id !== reset.accountId || account.credentialVersion !== reset.credentialVersion) fail(400, invalid)
  const nextPassword = passwordText(password, account.role === 'candidate' ? 8 : 12)
  const salt = randomBytes(16).toString('hex')
  const verifier = await passwordHash(nextPassword, salt)
  if (reset.expires <= now()) fail(400, invalid)
  const updated = await store.update(accountKey, {
    ...account, salt, verifier, credentialVersion: randomUUID(),
  }, account)
  if (!updated) fail(400, invalid)
  await store.remove(key).catch(() => {})
}

function readCriteria(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 15) {
    fail(400, 'Thêm từ 1 đến 15 tiêu chí nội bộ.')
  }
  const criteria = items.map((criterion) => {
    if (!criterion || !Number.isInteger(criterion.weight) || criterion.weight < 1 || criterion.weight > 100 ||
        typeof criterion.required !== 'boolean') fail(400, 'Mỗi tiêu chí cần một trọng số nguyên từ 1 đến 100.')
    return {
      id: randomUUID(), label: requiredText(criterion.label, 'Tên tiêu chí', 80),
      weight: criterion.weight, required: criterion.required,
    }
  })
  if (new Set(criteria.map((item) => item.label.toLowerCase())).size !== criteria.length) fail(400, 'Tên tiêu chí bị trùng.')
  if (criteria.reduce((sum, item) => sum + item.weight, 0) !== 100) fail(400, 'Tổng trọng số phải bằng 100.')
  return criteria
}

function readJobLines(items, field) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 12) {
    fail(400, `${field} phải có từ 1 đến 12 dòng.`)
  }
  return items.map((line) => requiredText(line, field, 350))
}

function readSchedule(schedule) {
  if (schedule === undefined) return undefined
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  if (typeof schedule?.start !== 'string' || typeof schedule?.end !== 'string' ||
      !time.test(schedule.start) || !time.test(schedule.end) || schedule.start === schedule.end) {
    fail(400, 'Giờ bắt đầu và giờ kết thúc phải khác nhau và có định dạng HH:MM.')
  }
  return { days: requiredText(schedule.days, 'Ngày làm việc', 120), start: schedule.start, end: schedule.end }
}

function readJob(data, account) {
  function optionalField(name, label, max) {
    return data[name] === undefined ? undefined : requiredText(data[name], label, max)
  }
  const publishedAt = new Date().toISOString()
  const applicationDeadline = readApplicationDeadline(data.applicationDeadline, publishedAt)
  return {
    id: randomUUID(), ownerId: account.id,
    title: requiredText(data.title, 'Vị trí', 100),
    company: optionalField('company', 'Tên công ty', 120),
    department: requiredText(data.department, 'Bộ phận', 100),
    location: requiredText(data.location, 'Thành phố hoặc địa điểm', 120),
    workMode: optionalField('workMode', 'Hình thức làm việc', 60),
    employmentType: optionalField('employmentType', 'Loại việc làm', 60),
    overtime: optionalField('overtime', 'Thông tin làm thêm giờ', 100),
    salary: optionalField('salary', 'Mức lương', 80),
    schedule: readSchedule(data.schedule),
    address: optionalField('address', 'Địa chỉ làm việc', 260),
    experience: optionalField('experience', 'Kinh nghiệm', 100),
    summary: requiredText(data.summary, 'Mô tả công việc', 2500),
    responsibilities: readJobLines(data.responsibilities, 'Nhiệm vụ'),
    requirements: data.requirements === undefined ? undefined : readJobLines(data.requirements, 'Yêu cầu ứng viên'),
    benefits: data.benefits === undefined ? undefined : readJobLines(data.benefits, 'Quyền lợi'),
    criteria: readCriteria(data.criteria), criteriaLocked: false, criteriaVersion: 1, publishedAt, applicationDeadline,
  }
}

function readApplicationDeadline(value, publishedAt) {
  if (value === undefined || value === null || value === '') return undefined
  const deadline = endOfVietnamDay(value)
  if (!deadline) fail(400, 'Hạn nộp hồ sơ phải là ngày ISO 8601 hợp lệ.')
  if (vietnamDayNumber(deadline) < vietnamDayNumber(publishedAt)) {
    fail(400, 'Hạn nộp hồ sơ không được trước ngày đăng tin theo giờ Việt Nam.')
  }
  return deadline
}

async function ownedJob(store, id, owner) {
  const job = await store.get('job:' + id)
  if (!job) fail(404, 'Không tìm thấy tin tuyển dụng.')
  const companyName = job.company ?? starterJobs.find((sample) => sample.id === job.id)?.company
  const companyId = job.companyId ?? (companyName ? companyIdForName(companyName) : null)
  const company = companyId ? await store.get('company:' + companyId) : null
  // Tenant membership is the authority for current jobs. ownerId remains a legacy fallback only.
  if (company ? !hasCompanyAccess(company, owner) : job.ownerId !== owner.id) fail(404, 'Không tìm thấy tin tuyển dụng.')
  return job
}

async function editCriteria(store, job, data) {
  if (await hasLockedCriteria(store, job)) fail(409, 'Tin đã có hồ sơ. Tiêu chí được khóa để mọi ứng viên được chấm cùng một bộ.')
  const version = job.criteriaVersion ?? 1
  if (data.criteriaVersion !== version) fail(409, 'Tiêu chí đã thay đổi. Hãy tải lại để xem bản mới nhất.')
  const updated = { ...job, criteria: readCriteria(data.criteria), criteriaVersion: version + 1, criteriaLocked: false }
  if (!await store.update('job:' + job.id, updated, job)) {
    fail(409, 'Tin vừa nhận hồ sơ hoặc tiêu chí đã thay đổi. Hãy tải lại để kiểm tra.')
  }
  return privateJob(updated)
}

async function ownedApplication(store, id, owner) {
  const application = await store.get('application:' + id)
  if (!application) fail(404, 'Không tìm thấy hồ sơ.')
  const job = await ownedJob(store, application.jobId, owner)
  return { application, job }
}

function newest(items, field) {
  const timestamp = (item) => {
    const value = toIsoDateTime(item[field])
    return value ? Date.parse(value) : -Infinity
  }
  return items.sort((first, second) => timestamp(second) - timestamp(first) || 0)
}

async function createApplication(store, request, account, deferReview = false) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
    fail(415, 'Nộp hồ sơ bằng tệp PDF hoặc DOCX.')
  }
  let form
  try { form = await request.formData() } catch { fail(400, 'Không thể đọc biểu mẫu nộp hồ sơ.') }
  const jobId = requiredText(form.get('jobId'), 'Mã tin tuyển dụng', 80)
  const jobKey = 'job:' + jobId
  let job = await store.get(jobKey)
  if (!job || (job.state !== undefined && job.state !== 'Published')) fail(404, 'Không tìm thấy tin tuyển dụng.')
  const id = hash(account.id + '/' + jobId)
  const recordKey = 'application:' + id
  if (await store.get(recordKey)) fail(409, 'Bạn đã nộp hồ sơ cho vị trí này.')
  const assertAccepting = () => {
    const availability = jobApplicationAvailability(job)
    if (!availability.accepting) fail(409, applicationAvailabilityMessage(availability))
  }
  assertAccepting()

  let pdf = form.get('cv')
  let pinned
  if (form.has('cvVersionId') || form.has('cvId')) {
    if (pdf instanceof File && pdf.size) fail(400, 'Chọn CV đã lưu hoặc tải tệp mới, không chọn cả hai.')
    const cvId = requiredText(form.get('cvId'), 'Mã CV', 80)
    const cvVersionId = requiredText(form.get('cvVersionId'), 'Phiên bản CV', 80)
    pinned = await resolveCvVersion(store, account, cvId, cvVersionId)
    const source = await store.getFile(pinned.version.fileKey)
    pdf = new File([source.bytes], pinned.version.fileName, { type: mimeForName(pinned.version.fileName) })
  }
  const upload = await documentFile(pdf)
  const { bytes, sourceType, contentType } = upload
  // DOCX is a human-reviewed attachment. Do not extend the legacy PDF scoring path.
  const deferredPdf = deferReview && sourceType === 'pdf'
  const fileKey = randomUUID() + '.' + sourceType
  const submittedAt = new Date().toISOString()
  const application = {
    id, jobId, ...(job.companyId ? { companyId: job.companyId } : {}), candidateId: account.id, candidateName: account.name,
    ...(pinned ? { schemaVersion: 2, cvId: pinned.cv.id, cvVersionId: pinned.version.id } : {}),
    fileName: upload.fileName, ...(sourceType === 'docx' ? { sourceType } : {}),
    fileKey, submittedAt, status: applicationStatuses[0],
    statusHistoryVersion: applicationHistoryVersion, statusHistoryComplete: true, statusHistoryNeedsReview: false,
    statusHistory: [],
  }
  application.statusHistory = initialApplicationHistory(application, account)
  const indexes = { scope: jobKey, secondary: 'candidate:' + account.id }
  try {
    await store.putFile(fileKey, bytes, { contentType })
    let reviewedVersion = 0
    let review
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!job || (job.state !== undefined && job.state !== 'Published')) fail(404, 'Không tìm thấy tin tuyển dụng.')
      assertAccepting()
      const version = job.criteriaVersion ?? 1
      if (reviewedVersion !== version) {
        review = deferredPdf || sourceType === 'docx' ? { manualReview: true, evidence: {} } : await reviewPdf(bytes, job.criteria)
        reviewedVersion = version
      }
      const scored = { ...application, review, criteriaVersion: version, jobSnapshot: publicJob(job),
        ...(deferredPdf ? { reviewState: 'pending', criteriaSnapshot: job.criteria } : sourceType === 'docx' ? { reviewState: 'manual' } : {}) }
      // Extraction may finish after midnight; decide eligibility again immediately before saving.
      assertAccepting()
      // The first successful submission seals the exact rubric used to review its CV.
      const saved = job.criteriaLocked ? await store.transact([
        { type: 'create', key: recordKey, value: scored, indexes },
        { type: 'check', key: jobKey, expected: job },
      ]) :
        await store.createAndUpdate(recordKey, scored, indexes, {
          key: jobKey, expected: job, value: { ...job, criteriaLocked: true },
        })
      if (saved) return json(publicApplication(scored), 201)
      if (await store.get(recordKey)) fail(409, 'Bạn đã nộp hồ sơ cho vị trí này.')
      job = await store.get(jobKey)
    }
    fail(409, 'Tin đang được cập nhật. Vui lòng thử nộp lại CV.')
  } catch (error) {
    const saved = await store.get(recordKey).catch(() => undefined)
    if (saved?.fileKey === fileKey) return json(publicApplication(saved), 201)
    if (saved !== undefined) await store.removeFile(fileKey).catch(() => {})
    throw error
  }
}

export function createApi(store, { demoAccounts, sendPasswordReset, deferReview = false, documentProcessing = false } = {}) {
  return async function handle(request, requester = 'local') {
    try {
      const url = new URL(request.url)
      const path = url.pathname
      const method = request.method
      if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) fail(405, 'Phương thức không được hỗ trợ.')
      if (method !== 'GET' && request.headers.get('origin') !== url.origin) fail(403, 'Yêu cầu phải đến từ trang JD Match CV.')

      if (method === 'GET' && path === '/api/jobs') return json(newest((await store.list('jobs')).filter((job) => job.state === undefined || job.state === 'Published'), 'publishedAt').map(publicJob))
      if (method === 'GET' && path === '/api/jobs/mode') return json({ mode: store.jobWindow && store.jobFacets ? 'cursor' : 'legacy', numberedPages: Boolean(store.jobPage) })
      if (method === 'GET' && path === '/api/jobs/search') return json(await searchJobs(store, url.searchParams))
      if (method === 'GET' && path === '/api/jobs/facets') {
        if (!store.jobFacets) fail(503, 'Bộ lọc mới chưa được bật trên môi trường này.')
        return json(await store.jobFacets())
      }
      const publicJobDetail = /^\/api\/jobs\/([a-z0-9-]+)$/.exec(path)
      if (method === 'GET' && publicJobDetail) {
        const job = await store.get('job:' + publicJobDetail[1])
        if (!job || job.state !== undefined && job.state !== 'Published') fail(404, 'Không tìm thấy tin tuyển dụng.')
        return json(publicJob(job))
      }
      if (method === 'GET' && path === '/api/companies') return json(await listCompanies(store))
      const companyLogo = /^\/api\/company-logos\/([a-f0-9]{64})\/([a-f0-9]{32})$/.exec(path)
      if (method === 'GET' && companyLogo) return await readCompanyLogo(store, companyLogo[1], companyLogo[2])
      const companyInvite = /^\/api\/company-invites\/([a-f0-9]{64})$/.exec(path)
      if (method === 'GET' && companyInvite) {
        await throttle(store, 'hr-invite-view', requester, 60)
        return json(await getCompanyInvite(store, companyInvite[1]))
      }
      if (method === 'POST' && path === '/api/company-invites/register') {
        await throttle(store, 'hr-invite-register', requester, 8)
        const { token, name, password } = await jsonBody(request)
        const invitation = await getCompanyInvite(store, token)
        const email = invitation.email
        if (await store.get('user:' + email)) fail(409, 'Tài khoản HR đã tồn tại. Hãy đăng nhập bằng email được mời.')
        const account = await addAccount(store, {
          email, name: requiredText(name, 'Họ và tên', 90), password: passwordText(password, 12), role: 'recruiter',
        })
        if (!account) fail(409, 'Tài khoản HR vừa được tạo. Hãy đăng nhập bằng email được mời.')
        try {
          await acceptCompanyInvite(store, token, account)
          return await openSession(store, account, request, url, { status: 201 })
        } catch (error) {
          await store.remove('user:' + email).catch(() => {})
          throw error
        }
      }
      if (method === 'POST' && path === '/api/company-invites/login') {
        await throttle(store, 'hr-invite-login', requester, 10)
        const { token, password } = await jsonBody(request)
        const invitation = await getCompanyInvite(store, token)
        const account = await store.get('user:' + invitation.email)
        const candidateHash = await passwordHash(passwordText(password, 1), account?.salt ?? '00000000000000000000000000000000')
        if (!account || account.role !== 'recruiter' || !timingSafeEqual(
          Buffer.from(candidateHash, 'hex'), Buffer.from(account.verifier ?? '0'.repeat(128), 'hex'),
        )) fail(401, 'Email hoặc mật khẩu chưa đúng, hoặc tài khoản không phải HR.')
        await acceptCompanyInvite(store, token, account)
        return await openSession(store, account, request, url)
      }
      if (method === 'GET' && path === '/api/session') {
        const account = await sessionAccount(store, request, url)
        return json(account ? publicAccount(account) : null)
      }
      if (path === '/api/notifications' || path === '/api/notification-settings' || path.startsWith('/api/notifications/') ||
          /^\/api\/applications\/[a-f0-9]{64}\/(messages|read)$/.test(path)) {
        const account = await sessionAccount(store, request, url)
        if (!account) fail(401, 'Vui lòng đăng nhập để tiếp tục.')
        if (path === '/api/notifications' && method === 'GET') return json(await notificationsPage(store, account, url.searchParams.get('cursor') ?? ''))
        if (path === '/api/notification-settings') {
          if (method === 'GET') return json(await notificationSettings(store, account))
          if (method === 'PATCH') {
            await throttle(store, 'notification-settings', account.id, 30)
            return json(await saveNotificationSettings(store, account, await jsonBody(request)))
          }
        }
        const notification = /^\/api\/notifications\/([a-f0-9]{64}\.[a-fA-F0-9-]{36})\/read$/.exec(path)
        if (notification && method === 'POST') {
          await throttle(store, 'notification-read', account.id, 120)
          return json(await readNotification(store, account, notification[1]))
        }
        const conversation = /^\/api\/applications\/([a-f0-9]{64})\/(messages|read)$/.exec(path)
        if (conversation?.[2] === 'messages') {
          if (method === 'GET') return json(await messagesPage(store, account, conversation[1], url.searchParams.get('cursor') ?? ''))
          if (method === 'POST') {
            await throttle(store, 'conversation-send', account.id, 30)
            const result = await sendMessage(store, account, conversation[1], await jsonBody(request))
            return json(result.item, result.created ? 201 : 200)
          }
        }
        if (conversation?.[2] === 'read' && method === 'POST') {
          await throttle(store, 'conversation-read', account.id, 120)
          return json(await markConversationRead(store, account, conversation[1], await jsonBody(request)))
        }
        fail(405, 'Phương thức không được hỗ trợ.')
      }
      if (method === 'GET' && path === '/api/auth/options') {
        return json({ demo: Boolean(demoAccounts) })
      }
      if (method === 'POST' && path === '/api/auth/demo' && demoAccounts) {
        await throttle(store, 'demo-login', requester, 60)
        const { role } = await jsonBody(request)
        if (role !== 'candidate' && role !== 'recruiter') fail(400, 'Chọn một tài khoản demo.')
        const demo = demoAccounts[role]
        const account = await store.get('user:' + demo.email)
        if (account?.id !== demo.id || account.role !== role) fail(503, 'Tài khoản demo chưa sẵn sàng.')
        return await openSession(store, account, request, url)
      }
      if (method === 'POST' && path === '/api/auth/forgot-password') {
        if (!sendPasswordReset) fail(503, 'Gửi email đặt lại mật khẩu chưa được cấu hình.')
        await throttle(store, 'forgot-ip', requester, 20)
        const { email: rawEmail } = await jsonBody(request)
        const email = emailAddress(rawEmail)
        await throttle(store, 'forgot-email', email, 5)
        await requestReset(store, email, url, sendPasswordReset)
        return json({ sent: true }, 202)
      }
      if (method === 'POST' && path === '/api/auth/reset-password') {
        await throttle(store, 'reset-ip', requester, 30)
        const { token, password } = await jsonBody(request)
        await resetPassword(store, token, password)
        return json({ reset: true }, 200, { 'Set-Cookie': cookie(url, '', 0) })
      }
      if (method === 'POST' && path === '/api/auth/register') {
        await throttle(store, 'register', requester, 12)
        const data = await jsonBody(request)
        if (data.role && data.role !== 'candidate') fail(403, 'Đăng ký công khai chỉ dành cho ứng viên.')
        const email = emailAddress(data.email)
        const name = requiredText(data.name, 'Họ và tên', 90)
        const password = passwordText(data.password, 8)
        const account = await addAccount(store, { email, name, password, role: 'candidate' })
        if (!account) fail(409, 'Không thể tạo tài khoản với email này.')
        return await openSession(store, account, request, url, { status: 201 })
      }
      if (path.startsWith('/api/administrator/')) {
        const account = await sessionAccount(store, request, url)
        if (!account) fail(401, 'Vui lòng đăng nhập để tiếp tục.')
        administratorAccess(account)
        await throttle(store, 'administrator', account.id, 60)
        if (path === '/api/administrator/access' && method === 'GET') return json(administratorAccess(account))
        if (path === '/api/administrator/processing' && method === 'GET') return json(await administratorPage(store, account, url, 'processing'))
        if (path === '/api/administrator/audit' && method === 'GET') return json(await administratorPage(store, account, url, 'audit'))
        const cv = /^\/api\/administrator\/cv-versions\/([a-f0-9-]{32,64})\/file$/.exec(path)
        if (cv && method === 'POST') return await administratorCv(store, account, cv[1], await jsonBody(request))
        fail(404, 'Không tìm thấy chức năng quản trị này.')
      }
      if (path.startsWith('/api/processing-tasks/')) {
        const account = await sessionAccount(store, request, url)
        if (!account) fail(401, 'Vui lòng đăng nhập để tiếp tục.')
        if (method !== 'GET') fail(405, 'Chỉ cho phép xem trạng thái xử lý.')
        const id = path.slice('/api/processing-tasks/'.length)
        const task = /^[a-f0-9]{64}$/.test(id) ? await store.get(taskKey(id)) : null
        const company = task?.companyId ? await store.get('company:' + task.companyId) : null
        if (!task || !(account.role === 'candidate' && task.kind === 'cv-parse' && task.ownerId === account.id || account.role === 'recruiter' && task.kind === 'jd-parse' && hasCompanyAccess(company, account))) fail(404, 'Không tìm thấy tác vụ bạn được phép xem.')
        return json(taskProjection(task))
      }
      if (path === '/api/cvs' || path.startsWith('/api/cvs/')) {
        const account = await sessionAccount(store, request, url)
        if (!account) fail(401, 'Vui lòng đăng nhập để tiếp tục.')
        if (account.role !== 'candidate') fail(403, 'Thư viện CV chỉ dành cho ứng viên.')
        if (method !== 'GET') await throttle(store, 'cv-library', account.id, 30)
        if (path === '/api/cvs' && method === 'GET') return json(await listCvs(store, account))
        if (path === '/api/cvs' && method === 'POST') return json(await uploadCv(store, request, account, undefined, documentProcessing), 201)
        const cv = /^\/api\/cvs\/([a-f0-9-]+)(\/versions)?$/.exec(path)
        if (cv) {
          if (cv[2] && method === 'GET') return json(await listCvVersions(store, account, cv[1]))
          if (cv[2] && method === 'POST') return json(await uploadCv(store, request, account, cv[1], documentProcessing), 201)
          if (!cv[2] && (method === 'PATCH' || method === 'DELETE')) return json(await changeCv(store, account, cv[1], await jsonBody(request), method === 'DELETE'))
        }
        const file = /^\/api\/cvs\/([a-f0-9-]+)\/versions\/([a-f0-9-]+)\/file$/.exec(path)
        if (file && method === 'GET') return await readCvFile(store, account, file[1], file[2], url.searchParams.get('download') === '1')
        const parsed = /^\/api\/cvs\/([a-f0-9-]+)\/versions\/([a-f0-9-]+)\/parsed$/.exec(path)
        if (parsed && method === 'GET') return json(await readParsedCv(store, account, parsed[1], parsed[2]))
        fail(404, 'Không tìm thấy chức năng CV này.')
      }
      if (path === '/api/profile' || path === '/api/profile/cv' || path === '/api/profile/recommendations' || path === '/api/profile/professional' || path === '/api/company-invites/accept') {
        const account = await sessionAccount(store, request, url)
        if (!account) fail(401, 'Vui lòng đăng nhập để tiếp tục.')
        if (path === '/api/profile/professional' && method === 'GET') return json(await getProfessionalProfile(store, account))
        if (path === '/api/profile/professional' && method === 'PATCH') {
          await throttle(store, 'professional-profile', account.id, 30)
          return json(await saveProfessionalProfile(store, await jsonBody(request), account))
        }
        if (path === '/api/profile' && method === 'GET') return json(await getPersonalProfile(store, account))
        if (path === '/api/profile' && method === 'PATCH') {
          await throttle(store, 'profile-update', account.id, 30)
          return json(await updatePersonalProfile(store, await jsonBody(request), account))
        }
        if (path === '/api/profile/cv' && account.role === 'candidate') {
          if (method === 'GET') return await readCandidateCv(store, account)
          if (method === 'POST') {
            await throttle(store, 'profile-cv', account.id, 10)
            return json(await saveCandidateCv(store, request, account, documentProcessing), 201)
          }
        }
        if (path === '/api/profile/recommendations' && method === 'GET') {
          await throttle(store, 'profile-recommendations', account.id, 24)
          return json(await recommendJobs(store, account))
        }
        if (path === '/api/company-invites/accept' && method === 'POST' && account.role === 'recruiter') {
          const { token } = await jsonBody(request)
          await acceptCompanyInvite(store, token, account)
          return json({ accepted: true })
        }
        fail(403, 'Chức năng này không dành cho loại tài khoản hiện tại.')
      }
      if (method === 'POST' && path === '/api/auth/login') {
        await throttle(store, 'login-ip', requester, 30)
        const data = await jsonBody(request)
        const email = emailAddress(data.email)
        const password = passwordText(data.password, 1)
        await throttle(store, 'login-email', email, 10)
        const account = await store.get('user:' + email)
        const candidateHash = await passwordHash(password, account?.salt ?? '00000000000000000000000000000000')
        if (!timingSafeEqual(Buffer.from(candidateHash, 'hex'), Buffer.from(account?.verifier ?? '0'.repeat(128), 'hex')) || !account) {
          fail(401, 'Email hoặc mật khẩu chưa đúng.')
        }
        return await openSession(store, account, request, url, { remember: data.remember === true })
      }
      if (method === 'POST' && path === '/api/auth/logout') {
        const token = sessionToken(request, url)
        if (token) await store.remove('session:' + hash(token))
        return json(null, 200, { 'Set-Cookie': cookie(url, '', 0) })
      }
      if (path === '/api/applications' || path.startsWith('/api/admin/')) {
        const account = await sessionAccount(store, request, url)
        if (!account) fail(401, 'Vui lòng đăng nhập để tiếp tục.')
        if (path === '/api/applications') {
          if (account.role !== 'candidate') fail(403, 'Trang này dành cho ứng viên.')
          if (method === 'GET') return json(newest(await store.list('candidate:' + account.id, 'secondary'), 'submittedAt').map(publicApplication))
          if (method === 'POST') {
            await throttle(store, 'apply', account.id, 12)
            return await createApplication(store, request, account, deferReview)
          }
        } else {
          if (account.role !== 'recruiter') fail(403, 'Bạn không có quyền quản lý tuyển dụng.')
          if (path === '/api/admin/job-drafts' && method === 'GET') return json(await listJobDrafts(store, account))
          if (path === '/api/admin/job-drafts' && method === 'POST') {
            await throttle(store, 'jd-create', account.id, 15)
            return json(await createJobDraft(store, account, request, jsonBody, documentProcessing), 201)
          }
          const draft = /^\/api\/admin\/job-drafts\/([a-f0-9-]+)(\/publish)?$/.exec(path)
          if (draft) {
            if (!draft[2] && method === 'GET') return json(await getJobDraft(store, account, draft[1]))
            if (!draft[2] && method === 'PATCH') return json(await saveJobDraft(store, account, draft[1], await jsonBody(request)))
            if (draft[2] && method === 'POST') {
              const result = await publishJobDraft(store, account, draft[1], await jsonBody(request), readJob)
              return json(privateJob(result.job), result.created ? 201 : 200)
            }
          }
          if (path === '/api/admin/companies' && method === 'GET') return json(await listCompanies(store, account))
          const companyProfile = /^\/api\/admin\/companies\/([a-f0-9]{64})$/.exec(path)
          if (companyProfile && method === 'PATCH') {
            await throttle(store, 'company-profile', account.id, 30)
            return json(await saveCompanyProfile(store, await jsonBody(request), account, companyProfile[1]))
          }
          const companyLogoUpload = /^\/api\/admin\/companies\/([a-f0-9]{64})\/logo$/.exec(path)
          if (companyLogoUpload && method === 'POST') {
            await throttle(store, 'company-logo', account.id, 20)
            return json(await saveCompanyLogo(store, request, account, companyLogoUpload[1]))
          }
          const companyMembers = /^\/api\/admin\/companies\/([a-f0-9]{64})\/members$/.exec(path)
          if (companyMembers && method === 'GET') return json(await listCompanyMembers(store, companyMembers[1], account))
          if (companyMembers && method === 'POST') {
            await throttle(store, 'company-invite', account.id, 20)
            const { email } = await jsonBody(request)
            return json(await inviteCompanyHr(store, companyMembers[1], email, account), 201)
          }
          if (path === '/api/admin/jobs' && method === 'GET') {
            const visibleJobs = []
            for (const job of newest(await store.list('jobs'), 'publishedAt')) {
              const companyName = job.company ?? starterJobs.find((sample) => sample.id === job.id)?.company
              const companyId = job.companyId ?? (companyName ? companyIdForName(companyName) : null)
              const company = companyId ? await store.get('company:' + companyId) : null
              if (company ? hasCompanyAccess(company, account) : job.ownerId === account.id) visibleJobs.push(job)
            }
            return json(await Promise.all(visibleJobs.map(async (job) => privateJob(job, await hasLockedCriteria(store, job)))))
          }
          if (path === '/api/admin/jobs' && method === 'POST') {
            const data = await jsonBody(request)
            if (data.confirmed !== true) fail(400, 'Xác nhận đã kiểm tra nội dung JD trước khi đăng.')
            if (data.jdDraftId || data.draftId) fail(400, 'Đăng bản nháp bằng thao tác xác nhận bản nháp.')
            const draftJob = readJob(data, account)
            const company = draftJob.company ? await claimCompany(store, draftJob.company, account) : null
            const job = { ...draftJob, ...(company ? { companyId: company.id } : {}), schemaVersion: 2, state: 'Published', jdVersion: 1,
              confirmedBy: account.id, confirmedAt: new Date().toISOString() }
            await store.create('job:' + job.id, job, { scope: 'jobs' })
            return json(privateJob(job), 201)
          }
          const criteria = /^\/api\/admin\/jobs\/([a-z0-9-]+)\/criteria$/.exec(path)
          if (criteria && method === 'PATCH') {
            const job = await ownedJob(store, criteria[1], account)
            return json(await editCriteria(store, job, await jsonBody(request)))
          }
          const lifecycle = /^\/api\/admin\/jobs\/([a-z0-9-]+)\/lifecycle$/.exec(path)
          if (lifecycle && method === 'PATCH') {
            await throttle(store, 'job-lifecycle', account.id, 30)
            const job = await ownedJob(store, lifecycle[1], account)
            return json(privateJob(await transitionJob(store, job, await jsonBody(request), account)))
          }
          const applications = /^\/api\/admin\/jobs\/([a-z0-9-]+)\/applications$/.exec(path)
          if (applications && method === 'GET') {
            const job = await ownedJob(store, applications[1], account)
            const storedItems = newest(await store.list('job:' + job.id), 'submittedAt')
            const latest = await ownedJob(store, job.id, account)
            const items = storedItems.map((application) => privateApplication(application, latest))
            if (url.searchParams.get('withJob') === '1') {
              // Read the rubric after the applications so the first submission's lock is reflected in the ranking.
              return json({ job: privateJob(latest, Boolean(latest.criteriaLocked || items.length)), items })
            }
            return json(items)
          }
          const applicantProfile = /^\/api\/admin\/applications\/([a-f0-9]{64})\/profile$/.exec(path)
          if (applicantProfile && method === 'GET') {
            const { application } = await ownedApplication(store, applicantProfile[1], account)
            return json(await getApplicantProfile(store, application))
          }
          const detail = /^\/api\/admin\/applications\/([a-f0-9]{64})(\/cv)?$/.exec(path)
          if (detail && method === 'PATCH' && !detail[2]) {
            const { application, job } = await ownedApplication(store, detail[1], account)
            const data = await jsonBody(request)
            const { status } = data
            if (data.note !== undefined && typeof data.note !== 'string') fail(400, 'Ghi chú trạng thái không hợp lệ.')
            const noteText = typeof data.note === 'string' ? data.note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim() : ''
            if (noteText.length > 500) fail(400, 'Ghi chú trạng thái tối đa 500 ký tự.')
            const note = noteText || null
            if (data.requestId !== undefined && !validStatusRequestId(data.requestId)) fail(400, 'Mã yêu cầu chuyển trạng thái không hợp lệ.')
            const replay = data.requestId && application.statusHistory?.find((event) => event.requestId === data.requestId)
            if (replay) {
              if (replay.newStatus !== status || replay.changedBy !== account.id || replay.note !== note) fail(409, 'Mã yêu cầu này đã dùng cho một nội dung khác.')
              return json(privateApplication(application, job))
            }
            const transition = applicationTransition(application.status, status)
            if (transition === 'invalid-target') fail(400, 'Trạng thái không hợp lệ.')
            if (transition === 'invalid-current') fail(409, 'Trạng thái hồ sơ chưa được hỗ trợ. Tải lại hoặc liên hệ người quản trị.')
            if (transition === 'backward') fail(409, 'Không thể lùi trạng thái tuyển dụng về bước trước.')
            if (transition === 'unchanged') {
              const sameRequest = data.requestId && application.statusHistory?.some((event) => event.requestId === data.requestId)
              const sameLastEvent = application.statusHistory?.at(-1)?.newStatus === status &&
                application.statusHistory.at(-1)?.changedBy === account.id && application.statusHistory.at(-1)?.note === note
              if (note && !sameRequest && !sameLastEvent) fail(409, 'Ghi chú chỉ được lưu khi chuyển trạng thái.')
              return json(privateApplication(application, job))
            }
            const requestId = data.requestId ?? randomUUID()
            let history
            try { history = appendStatusTransition(application, account, status, note, requestId) }
            catch { fail(409, 'Lịch sử trạng thái cần được kiểm tra trước khi tiếp tục.') }
            const next = { ...application, status, statusHistoryVersion: applicationHistoryVersion,
              statusHistoryComplete: history.complete, statusHistoryNeedsReview: history.needsReview,
              statusHistory: history.history }
            if (!await commitStatusNotification(store, application, next, job)) {
              const latest = await store.get('application:' + application.id)
              const last = latest?.statusHistory?.at(-1)
              if (latest?.status === status && (last?.requestId === requestId ||
                  last?.changedBy === account.id && last?.newStatus === status && last?.note === note)) {
                return json(privateApplication(latest, job))
              }
              fail(409, 'Trạng thái hồ sơ vừa được cập nhật. Tải lại rồi thử lại.')
            }
            return json(privateApplication(next, job))
          }
          if (detail && method === 'GET' && detail[2]) {
            const { application } = await ownedApplication(store, detail[1], account)
            const file = await store.getFile(application.fileKey)
            return privateDocumentResponse(file, application.fileName, true)
          }
        }
      }
      return json({ error: 'Không tìm thấy chức năng này.' }, 404)
    } catch (error) {
      if (error instanceof ApiError || error instanceof CompanyError || error instanceof ProfileError || error instanceof DocumentError || error instanceof CommunicationError || error instanceof JobSearchError) return json({ error: error.message }, error.status)
      console.error('JD Match API:', error?.name ?? 'InternalError')
      return json({ error: 'Có lỗi xảy ra. Vui lòng thử lại.' }, 500)
    }
  }
}
