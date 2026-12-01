import { createHash, randomBytes } from 'node:crypto'
import { inflateSync } from 'node:zlib'
import { starterJobs } from './fixtures.mjs'

const maxLogoBytes = 1024 * 1024
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')
const normalize = (name) => name.trim().toLocaleLowerCase('vi')
const idFor = (name) => createHash('sha256').update(normalize(name)).digest('hex')
const nameFor = (job) => (job.company ?? starterJobs.find((sample) => sample.id === job.id)?.company ?? '').trim()

export class CompanyError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const fail = (status, message) => { throw new CompanyError(status, message) }

export const companyIdForName = (name) => idFor(name)
export function hasCompanyAccess(company, account) {
  return Boolean(account && (company?.ownerId === account.id || company?.memberIds?.includes(account.id)))
}

function publicCompany(company) {
  return {
    id: company.id, name: company.name,
    logoUrl: company.logo ? `/api/company-logos/${company.id}/${company.logo.version}` : null,
    industry: company.industry ?? '', description: company.description ?? '',
    size: company.size ?? '', address: company.address ?? '', website: company.website ?? '',
    profileVersion: company.profileVersion ?? 0,
  }
}

async function companyGroups(store, includeInactive = false) {
  const grouped = new Map()
  for (const job of await store.list('jobs')) {
    if (!includeInactive && job.state !== undefined && job.state !== 'Published') continue
    const name = nameFor(job)
    if (!name) continue
    const id = idFor(name)
    const group = grouped.get(id) ?? { id, name, owners: new Set(), jobCount: 0 }
    group.owners.add(job.ownerId)
    group.jobCount++
    grouped.set(id, group)
  }
  return [...grouped.values()]
}

export async function listCompanies(store, account) {
  const companies = await Promise.all((await companyGroups(store, Boolean(account))).map(async (group) => {
    // Read profile metadata by primary key so a newly saved logo is immediately visible.
    const profile = await store.get('company:' + group.id)
    const managed = profile ? hasCompanyAccess(profile, account) : group.owners.size === 1 && group.owners.has(account?.id)
    if (account && !managed) return null
    return { ...publicCompany(profile ?? group), jobCount: group.jobCount }
  }))
  return companies.filter(Boolean).sort((first, second) => first.name.localeCompare(second.name, 'vi'))
}

export async function claimCompany(store, name, account) {
  const id = idFor(name)
  const key = 'company:' + id
  const current = await store.get(key)
  if (current) {
    if (!hasCompanyAccess(current, account)) fail(403, 'Bạn không có quyền quản lý công ty này.')
    return current
  }
  const legacy = (await companyGroups(store, true)).find((company) => company.id === id)
  if (legacy && (legacy.owners.size !== 1 || !legacy.owners.has(account.id))) {
    fail(403, 'Công ty này đang được quản lý bởi một tài khoản khác.')
  }
  const company = {
    id, name: name.trim(), ownerId: account.id, memberIds: [account.id],
    memberEmails: { [account.id]: account.email }, updatedAt: new Date().toISOString(),
  }
  if (await store.create(key, company, { scope: 'companies' })) return company
  const winner = await store.get(key)
  if (!winner || winner.ownerId !== account.id) fail(409, 'Công ty vừa được cập nhật. Vui lòng tải lại trang.')
  return winner
}

export async function seedCompanyProfiles(store, account, jobs, examples = []) {
  const names = new Map(jobs.map((job) => [idFor(nameFor(job)), nameFor(job)]).filter(([, name]) => name))
  await Promise.all([...names].map(async ([id, name]) => {
    const sample = examples.find((entry) => normalize(entry.name) === normalize(name))
    const fields = sample ? { ...readProfile(sample), demoProfileSeeded: true } : {}
    const key = 'company:' + id
    const created = await store.create(key, {
      id, name, ownerId: account.id, memberIds: [account.id], memberEmails: { [account.id]: account.email },
      ...fields, updatedAt: new Date().toISOString(),
    }, { scope: 'companies' })
    if (created || !sample) return
    const current = await store.get(key)
    // Fill legacy demo profiles once; preserve later HR edits, including intentionally empty fields.
    if (hasCompanyAccess(current, account) && !current.demoProfileSeeded && !current.profileUpdatedAt) {
      await store.update(key, { ...current, ...fields }, current)
    }
  }))
}

async function addCompanyMember(store, companyId, member, inviter) {
  const key = 'company:' + companyId
  for (let attempt = 0; attempt < 4; attempt++) {
    const current = await store.get(key)
    if (!current || !hasCompanyAccess(current, inviter)) fail(404, 'Không tìm thấy công ty bạn quản lý.')
    const memberIds = [...new Set([current.ownerId, ...(current.memberIds ?? [])])]
    if (memberIds.includes(member.id)) return current
    const memberEmails = { ...(current.memberEmails ?? {}), [current.ownerId]: current.memberEmails?.[current.ownerId] ?? (current.ownerId === inviter.id ? inviter.email : ''), [member.id]: member.email }
    const next = { ...current, memberIds: [...memberIds, member.id], memberEmails, updatedAt: new Date().toISOString() }
    if (await store.update(key, next, current)) return next
  }
  fail(409, 'Thành viên công ty vừa thay đổi. Tải lại trang rồi thử lại.')
}

export async function inviteCompanyHr(store, companyId, rawEmail, inviter) {
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Email HR không hợp lệ.')
  const company = await store.get('company:' + companyId)
  if (!company || !hasCompanyAccess(company, inviter)) fail(404, 'Không tìm thấy công ty bạn quản lý.')
  if (email === inviter.email) fail(400, 'Đây là email của tài khoản đang đăng nhập.')
  const existing = await store.get('user:' + email)
  if (existing) {
    if (existing.role !== 'recruiter') fail(409, 'Email này thuộc tài khoản ứng viên. Dùng email HR khác.')
    if (hasCompanyAccess(company, existing)) {
      return { joined: true, name: existing.name, memberCount: company.memberIds?.length ?? 1 }
    }
  }

  const token = randomBytes(32).toString('hex')
  const expiresAt = Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60
  const inviteKey = 'company-invite:' + createHash('sha256').update(token).digest('hex')
  const created = await store.create(inviteKey, {
    companyId, email, inviterId: inviter.id, expiresAt,
  }, { scope: 'company-invites:' + companyId, expires: expiresAt })
  if (!created) fail(409, 'Không thể tạo lời mời. Thử lại.')
  return { joined: false, token, email, companyName: company.name, expiresAt }
}

export async function getCompanyInvite(store, token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) fail(400, 'Lời mời HR không hợp lệ hoặc đã hết hạn.')
  const invite = await store.get('company-invite:' + createHash('sha256').update(token).digest('hex'))
  if (!invite || invite.expiresAt <= Math.floor(Date.now() / 1000)) fail(404, 'Lời mời HR không hợp lệ hoặc đã hết hạn.')
  const company = await store.get('company:' + invite.companyId)
  if (!company) fail(404, 'Lời mời HR không hợp lệ hoặc đã hết hạn.')
  return { email: invite.email, companyName: company.name }
}

export async function acceptCompanyInvite(store, token, account) {
  const invalid = 'Lời mời HR không hợp lệ hoặc đã hết hạn.'
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || account.role !== 'recruiter') fail(400, invalid)
  const inviteKey = 'company-invite:' + createHash('sha256').update(token).digest('hex')
  const invite = await store.get(inviteKey)
  if (!invite || invite.expiresAt <= Math.floor(Date.now() / 1000) || invite.email !== account.email) fail(400, invalid)
  const company = await store.get('company:' + invite.companyId)
  if (!company) fail(400, invalid)
  await addCompanyMember(store, invite.companyId, account, { id: invite.inviterId })
  await store.remove(inviteKey)
  return company
}

export async function listCompanyMembers(store, companyId, account) {
  const company = await store.get('company:' + companyId)
  if (!company || !hasCompanyAccess(company, account)) fail(404, 'Không tìm thấy công ty bạn quản lý.')
  const ids = [...new Set([company.ownerId, ...(company.memberIds ?? [])])]
  const members = await Promise.all(ids.map(async (id) => {
    const email = company.memberEmails?.[id] ?? (id === account.id ? account.email : '')
    const member = email ? await store.get('user:' + email) : id === account.id ? account : null
    return member?.id === id && member.role === 'recruiter' ? {
      id, name: member.name, email: member.email, isOwner: id === company.ownerId,
    } : null
  }))
  return members.filter(Boolean)
}

function readProfile(data) {
  const limits = { industry: 120, description: 5000, size: 80, address: 260, website: 2048 }
  const profile = {}
  for (const [field, limit] of Object.entries(limits)) {
    const value = data[field] ?? ''
    if (typeof value !== 'string' || value.trim().length > limit) fail(400, 'Thông tin công ty không hợp lệ hoặc vượt quá giới hạn ký tự.')
    profile[field] = value.trim()
  }
  if (profile.website) {
    let website
    try { website = new URL(profile.website) } catch { fail(400, 'Website cần là một địa chỉ HTTPS đầy đủ.') }
    if (website.protocol !== 'https:' || website.username || website.password) fail(400, 'Website cần là một địa chỉ HTTPS không chứa thông tin đăng nhập.')
    profile.website = website.href
  }
  return profile
}

export async function saveCompanyProfile(store, data, account, id) {
  const fields = readProfile(data)
  const managed = (await listCompanies(store, account)).find((company) => company.id === id)
  if (!managed) fail(404, 'Không tìm thấy công ty bạn quản lý.')
  const current = await claimCompany(store, managed.name, account)
  if (data.profileVersion !== (current.profileVersion ?? 0)) fail(409, 'Thông tin công ty đã thay đổi. Hãy mở lại biểu mẫu để xem bản mới nhất.')
  const updatedAt = new Date().toISOString()
  const next = { ...current, ...fields, profileVersion: (current.profileVersion ?? 0) + 1, profileUpdatedAt: updatedAt, updatedAt }
  if (!await store.update('company:' + id, next, current)) fail(409, 'Thông tin công ty vừa thay đổi. Hãy mở lại biểu mẫu trước khi lưu.')
  return publicCompany(next)
}

function crc32(bytes) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function validatePng(bytes) {
  const invalid = () => fail(400, 'Logo phải là ảnh PNG vuông hợp lệ, từ 128 đến 1024 px và tối đa 1 MB.')
  if (bytes.length < 67 || bytes.length > maxLogoBytes || !bytes.subarray(0, 8).equals(pngSignature)) invalid()
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') invalid()
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  const color = bytes[25]
  if (width !== height || width < 128 || width > 1024 || bytes[24] !== 8 || ![2, 6].includes(color) ||
      bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] !== 0) invalid()
  let offset = 8, finished = false
  const compressed = []
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset)
    const end = offset + 12 + length
    if (end > bytes.length) invalid()
    const type = bytes.toString('ascii', offset + 4, offset + 8)
    if (!/^[A-Za-z]{4}$/.test(type) || crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) invalid()
    if (type === 'IHDR' && offset !== 8) invalid()
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') invalid()
    if (type === 'IDAT') compressed.push(bytes.subarray(offset + 8, end - 4))
    if (type === 'IEND') {
      if (length !== 0 || end !== bytes.length) invalid()
      finished = true
      break
    }
    if (type[0] === type[0].toUpperCase() && !['IHDR', 'IDAT', 'PLTE'].includes(type)) invalid()
    offset = end
  }
  if (!finished || !compressed.length) invalid()
  const stride = width * (color === 6 ? 4 : 3) + 1
  let pixels
  try { pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: stride * height }) } catch { invalid() }
  if (pixels.length !== stride * height) invalid()
  for (let row = 0; row < height; row++) if (pixels[row * stride] > 4) invalid()
  return { width, height }
}

export async function saveCompanyLogo(store, request, account, id) {
  const managed = (await listCompanies(store, account)).find((company) => company.id === id)
  if (!managed) fail(404, 'Không tìm thấy công ty bạn quản lý.')
  const current = await claimCompany(store, managed.name, account)
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) fail(415, 'Gửi logo bằng biểu mẫu tải ảnh.')
  let form
  try { form = await request.formData() } catch { fail(400, 'Biểu mẫu tải ảnh không hợp lệ.') }
  const file = form.get('logo')
  if (!(file instanceof File) || file.size > maxLogoBytes || file.size === 0) fail(400, 'Chọn một logo PNG tối đa 1 MB.')
  const bytes = Buffer.from(await file.arrayBuffer())
  const dimensions = validatePng(bytes)
  const version = randomBytes(16).toString('hex')
  const fileKey = `${id}-${version}.png`
  const next = { ...current, logo: { version, fileKey, ...dimensions }, updatedAt: new Date().toISOString() }
  await store.putFile(fileKey, bytes, { namespace: 'logos', contentType: 'image/png' })
  try {
    if (!await store.update('company:' + id, next, current)) fail(409, 'Logo vừa được thay đổi ở nơi khác. Vui lòng tải lại và thử lại.')
  } catch (error) {
    const saved = await store.get('company:' + id).catch(() => undefined)
    if (saved?.logo?.version === version) return publicCompany(saved)
    if (saved !== undefined) await store.removeFile(fileKey, { namespace: 'logos' }).catch(() => {})
    throw error
  }
  if (current.logo) await store.removeFile(current.logo.fileKey, { namespace: 'logos' }).catch(() => {})
  return publicCompany(next)
}

export async function readCompanyLogo(store, id, version) {
  const company = await store.get('company:' + id)
  if (!company?.logo || company.logo.version !== version) fail(404, 'Không tìm thấy logo công ty.')
  let file
  try { file = await store.getFile(company.logo.fileKey, { namespace: 'logos' }) } catch (error) {
    if (['ENOENT', 'NoSuchKey', 'NotFound'].includes(error.code ?? error.name)) fail(404, 'Không tìm thấy logo công ty.')
    throw error
  }
  return new Response(file.bytes, { headers: {
    'Content-Type': 'image/png', 'Content-Length': String(file.size),
    'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Disposition': 'inline',
  } })
}
