import { pdfPages } from './documents/pdf.mjs'
import { publicJob } from './public-job.mjs'
import { jobApplicationAvailability } from '../shared/job-eligibility.mjs'
import { uploadCv } from './documents/cvs.mjs'
import { privateDocumentResponse } from './documents/formats.mjs'

export const maxProfileCvBytes = 3 * 1024 * 1024

export class ProfileError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const fail = (status, message) => { throw new ProfileError(status, message) }
const profileKey = (accountId) => 'candidate-profile:' + accountId

function cleanText(value, field, max, required = false) {
  if (typeof value !== 'string') fail(400, `${field} không hợp lệ.`)
  const text = value.trim()
  if ((required && !text) || text.length > max) fail(400, `${field} cần từ ${required ? '1' : '0'} đến ${max} ký tự.`)
  return text
}

function cleanPhone(value) {
  const phone = cleanText(value ?? '', 'Số điện thoại', 30)
  if (phone && !/^[+()\d.\s-]{6,30}$/.test(phone)) fail(400, 'Số điện thoại chỉ được chứa số và ký tự + ( ) . -')
  return phone
}

export async function getPersonalProfile(store, account) {
  const candidate = account.role === 'candidate' ? await store.get(profileKey(account.id)) : null
  return {
    id: account.id, name: account.name, email: account.email, role: account.role,
    phone: account.phone ?? '',
    positionTitle: account.role === 'recruiter' ? account.positionTitle ?? '' : '',
    location: account.role === 'candidate' ? account.location ?? '' : '',
    desiredTitle: account.role === 'candidate' ? account.desiredTitle ?? '' : '',
    recommendationsEnabled: account.role === 'candidate' && account.recommendationsEnabled === true,
    cv: candidate?.resume ? { fileName: candidate.resume.fileName, uploadedAt: candidate.resume.uploadedAt } : null,
  }
}

export async function updatePersonalProfile(store, data, account) {
  const name = cleanText(data.name, 'Họ và tên', 90, true)
  const phone = cleanPhone(data.phone)
  let next = { ...account, name, phone }
  if (account.role === 'recruiter') {
    next.positionTitle = cleanText(data.positionTitle ?? '', 'Chức danh HR', 100)
  } else if (account.role === 'candidate') {
    next.location = cleanText(data.location ?? '', 'Địa điểm mong muốn', 120)
    next.desiredTitle = cleanText(data.desiredTitle ?? '', 'Vị trí mong muốn', 100)
    if (typeof data.recommendationsEnabled !== 'boolean') fail(400, 'Thiết lập gợi ý việc làm không hợp lệ.')
    const candidate = await store.get(profileKey(account.id))
    if (data.recommendationsEnabled && !candidate?.resume) fail(409, 'Tải CV lên trước khi bật gợi ý việc làm.')
    next.recommendationsEnabled = data.recommendationsEnabled
  } else if (account.role !== 'administrator') {
    fail(403, 'Loại tài khoản không được hỗ trợ.')
  }
  if (!await store.update('user:' + account.email, next, account)) {
    fail(409, 'Hồ sơ vừa được cập nhật ở nơi khác. Tải lại trang rồi thử lại.')
  }
  return getPersonalProfile(store, next)
}

const emptyProfessionalProfile = Object.freeze({ skills: [], experience: [], education: [], certifications: [], projects: [], languages: [], preferences: {
  titles: [], locations: [], workModes: [],
} })

function profileText(value, field, limit, required = false) {
  if (typeof value !== 'string') fail(400, `${field} không hợp lệ.`)
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim()
  if ((required && !text) || text.length > limit) fail(400, `${field} cần từ ${required ? 1 : 0} đến ${limit} ký tự.`)
  return text
}

function profileStringList(value, field, maxItems, maxLength) {
  value ??= []
  if (!Array.isArray(value) || value.length > maxItems) fail(400, `${field} vượt quá số mục cho phép.`)
  return value.map((item) => profileText(item, field, maxLength, true))
    .filter(Boolean).filter((item, index, items) => items.indexOf(item) === index)
}

function profileRecords(value, field, maxItems, fields) {
  value ??= []
  if (!Array.isArray(value) || value.length > maxItems) fail(400, `${field} vượt quá số mục cho phép.`)
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) fail(400, `${field} không hợp lệ.`)
    if (fields.some(([key]) => item[key] !== undefined && typeof item[key] !== 'string')) fail(400, `${field} không hợp lệ.`)
    if (!Object.values(item).some((entry) => typeof entry === 'string' && entry.trim())) return null
    return Object.fromEntries(fields.map(([key, label, limit, required]) => [key, profileText(item[key] ?? '', label, limit, required)]))
  }).filter(Boolean)
}

function professionalProfileValue(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Hồ sơ nghề nghiệp không hợp lệ.')
  const experience = profileRecords(value.experience, 'Kinh nghiệm', 20, [
    ['title', 'Chức danh', 120, true], ['company', 'Công ty', 160, false],
    ['startDate', 'Tháng bắt đầu', 7, false], ['endDate', 'Tháng kết thúc', 7, false], ['description', 'Mô tả kinh nghiệm', 1500, false],
  ])
  for (const row of experience) {
    for (const date of [row.startDate, row.endDate]) if (date && !/^\d{4}-(0[1-9]|1[0-2])$/.test(date)) fail(400, 'Thời gian kinh nghiệm cần theo định dạng YYYY-MM.')
    if (row.startDate && row.endDate && row.endDate < row.startDate) fail(400, 'Thời gian kết thúc cần sau thời gian bắt đầu.')
  }
  const education = profileRecords(value.education, 'Học vấn', 20, [
    ['institution', 'Trường học', 160, true], ['degree', 'Bằng cấp', 120, false],
    ['field', 'Chuyên ngành', 120, false], ['graduationYear', 'Năm tốt nghiệp', 4, false],
  ])
  for (const row of education) if (row.graduationYear && !/^(?:19|20)\d{2}$/.test(row.graduationYear)) fail(400, 'Năm tốt nghiệp không hợp lệ.')
  const projects = profileRecords(value.projects, 'Dự án', 20, [
    ['name', 'Tên dự án', 140, true], ['description', 'Mô tả dự án', 1500, false],
  ])
  const languages = profileRecords(value.languages, 'Ngoại ngữ', 15, [
    ['name', 'Ngôn ngữ', 80, true], ['proficiency', 'Trình độ', 80, false],
  ])
  const preferences = value.preferences ?? {}
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) fail(400, 'Tùy chọn nghề nghiệp không hợp lệ.')
  return {
    skills: profileStringList(value.skills, 'Kỹ năng', 40, 80), experience, education,
    certifications: profileStringList(value.certifications, 'Chứng chỉ', 30, 160), projects, languages,
    preferences: { titles: profileStringList(preferences.titles, 'Vị trí mong muốn', 15, 120),
      locations: profileStringList(preferences.locations, 'Địa điểm mong muốn', 15, 120),
      workModes: profileStringList(preferences.workModes, 'Hình thức mong muốn', 8, 60) },
  }
}

export async function getProfessionalProfile(store, account) {
  if (account.role !== 'candidate') fail(403, 'Hồ sơ nghề nghiệp chỉ dành cho ứng viên.')
  const current = await store.get(profileKey(account.id))
  return { revision: current?.professionalProfileRevision ?? 0,
    profile: current?.professionalProfile ?? emptyProfessionalProfile }
}

// Caller must authorize the application with ownedApplication before reading this projection.
export async function getApplicantProfile(store, application) {
  const current = await store.get(profileKey(application.candidateId))
  return {
    candidateName: application.candidateName,
    profile: professionalProfileValue(current?.professionalProfile ?? emptyProfessionalProfile),
    application: { id: application.id, jobId: application.jobId, fileName: application.fileName,
      submittedAt: application.submittedAt },
  }
}

export async function saveProfessionalProfile(store, data, account) {
  if (account.role !== 'candidate') fail(403, 'Hồ sơ nghề nghiệp chỉ dành cho ứng viên.')
  if (!Number.isInteger(data.revision) || data.revision < 0) fail(400, 'Phiên bản hồ sơ không hợp lệ.')
  const profile = professionalProfileValue(data.profile)
  const key = profileKey(account.id)
  const current = await store.get(key)
  const revision = current?.professionalProfileRevision ?? 0
  if (data.revision !== revision) fail(409, 'Hồ sơ nghề nghiệp vừa được cập nhật. Tải lại trước khi lưu.')
  const updated = { ...(current ?? {}), accountId: account.id, professionalProfile: profile,
    professionalProfileRevision: revision + 1, updatedAt: new Date().toISOString() }
  const saved = current ? await store.update(key, updated, current) : await store.create(key, updated, { scope: 'candidate-profiles' })
  if (!saved) fail(409, 'Hồ sơ nghề nghiệp vừa được cập nhật. Tải lại trước khi lưu.')
  return { revision: revision + 1, profile }
}

export async function saveCandidateCv(store, request, account, processing = false) {
  const cv = await uploadCv(store, request, account, undefined, processing)
  return { fileName: cv.currentVersion.fileName, uploadedAt: cv.currentVersion.uploadedAt }
}

export async function readCandidateCv(store, account) {
  const profile = await store.get(profileKey(account.id))
  if (!profile?.resume?.fileKey) fail(404, 'Chưa có CV trong hồ sơ cá nhân.')
  const file = await store.getFile(profile.resume.fileKey)
  return privateDocumentResponse(file, profile.resume.fileName, true)
}

function normalize(text) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replaceAll('đ', 'd')
}

const stopWords = new Set(('and the for with from into that this have will your our their you are was has but not use using ' +
  'cua va cho voi trong tren duoi mot cac nhung cac la co duoc theo tai ve den can uu tien yeu cau cong ty vi tri cong viec').split(' '))

function tokens(text) {
  return new Set((normalize(text).match(/[\p{L}\p{N}+#.]+/gu) ?? [])
    .filter((token) => token.length > 1 && !stopWords.has(token)))
}

function recommendationFor(job, resumeTerms, desiredTerms) {
  const titleTerms = tokens(`${job.title} ${job.department}`)
  const publicTerms = tokens([
    job.title, job.department, job.location, job.summary, ...(job.responsibilities ?? []),
    ...(job.requirements ?? []), ...(job.benefits ?? []), job.workMode, job.employmentType,
  ].filter(Boolean).join(' '))
  const titleHits = [...titleTerms].filter((term) => resumeTerms.has(term))
  const publicHits = [...publicTerms].filter((term) => resumeTerms.has(term))
  const desiredHits = [...desiredTerms].filter((term) => titleTerms.has(term))
  const titleCoverage = titleTerms.size ? titleHits.length / titleTerms.size : 0
  const publicCoverage = publicTerms.size ? publicHits.length / publicTerms.size : 0
  const desiredCoverage = desiredTerms.size ? desiredHits.length / desiredTerms.size : 0
  const score = Math.round(100 * (desiredTerms.size ? titleCoverage * 0.55 + publicCoverage * 0.3 + desiredCoverage * 0.15 : titleCoverage * 0.65 + publicCoverage * 0.35))
  return { job, score, matchedTerms: publicHits.slice(0, 5) }
}

export async function recommendJobs(store, account) {
  if (account.role !== 'candidate' || account.recommendationsEnabled !== true) fail(403, 'Gợi ý việc làm đang tắt trong hồ sơ cá nhân.')
  const profile = await store.get(profileKey(account.id))
  if (!profile?.resume?.fileKey) fail(409, 'Tải CV lên trước khi bật gợi ý việc làm.')
  let resumeText
  try {
    const file = await store.getFile(profile.resume.fileKey)
    resumeText = (await pdfPages(file.bytes)).join(' ')
  } catch {
    fail(422, 'Không đọc được nội dung CV. Hãy tải bản PDF có thể chọn và sao chép văn bản.')
  }
  const resumeTerms = tokens(resumeText)
  if (resumeTerms.size < 3) fail(422, 'CV chưa có đủ văn bản để gợi ý việc làm.')
  const desiredTerms = tokens(account.desiredTitle ?? '')
  const jobs = await store.list('jobs')
  return jobs.filter((job) => (job.state === undefined || job.state === 'Published') && jobApplicationAvailability(job).accepting).map((job) => {
    return recommendationFor(publicJob(job), resumeTerms, desiredTerms)
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 8)
}
