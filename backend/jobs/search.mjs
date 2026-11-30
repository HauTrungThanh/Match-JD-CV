import { createHash } from 'node:crypto'
import { toIsoDateTime } from '../../shared/job-dates.mjs'
import { publicJob } from '../public-job.mjs'

export class JobSearchError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const fail = (status, message) => { throw new JobSearchError(status, message) }
export const searchText = (value) => value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('đ', 'd')
export const jobSortTime = (value) => toIsoDateTime(value) ?? ''
export function jobMatches(job, filters) {
  return searchText([job.title, job.company, job.location, job.department, job.workMode, job.employmentType].filter(Boolean).join(' ')).includes(searchText(filters.q)) &&
    (!filters.position || job.title === filters.position) && (!filters.location || job.location === filters.location) &&
    (!filters.experience || (job.experience?.trim() || 'Chưa công bố') === filters.experience)
}
function queryText(params, key, max) {
  const text = params.get(key) ?? ''
  if (params.getAll(key).length > 1 || text.length > max || /[\u0000-\u001f]/.test(text)) fail(400, 'Bộ lọc việc làm không hợp lệ.')
  return text.trim()
}
export async function searchJobs(store, params) {
  if (!store.jobWindow) fail(503, 'Phân trang mới chưa được bật trên môi trường này.')
  const filters = { q: queryText(params, 'q', 160), position: queryText(params, 'position', 180),
    location: queryText(params, 'location', 180), experience: queryText(params, 'experience', 100) }
  const takeText = params.get('take') ?? '10', take = Number(takeText)
  if (!/^(?:[1-9]|10)$/.test(takeText) || params.getAll('take').length > 1) fail(400, 'Số việc làm mỗi trang cần từ 1 đến 10.')
  if (params.has('page')) {
    if (!/^[1-9]\d{0,5}$/.test(params.get('page')) || params.getAll('page').length !== 1 || params.has('cursor')) fail(400, 'Số trang việc làm không hợp lệ.')
    if (!store.jobPage) fail(503, 'Phân trang số chưa được bật trên môi trường này.')
    const result = await store.jobPage({ filters, page: Number(params.get('page')), take })
    return { ...result, items: result.items.map(publicJob), order: 'publishedAt-desc,id-desc', snapshot: false }
  }
  const fingerprint = createHash('sha256').update(JSON.stringify(filters)).digest('hex')
  const cursor = params.get('cursor') ?? ''
  let after = null
  if (cursor) {
    if (cursor.length > 1400 || !/^[A-Za-z0-9_-]+$/.test(cursor) || params.getAll('cursor').length > 1) fail(400, 'Con trỏ việc làm không hợp lệ.')
    let data
    try { data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) } catch { fail(400, 'Con trỏ việc làm không hợp lệ.') }
    if (!data || Object.keys(data).sort().join(',') !== 'after,fingerprint,v' || data.v !== 1 || data.fingerprint !== fingerprint ||
        !data.after || Object.keys(data.after).sort().join(',') !== 'key,time' || typeof data.after.key !== 'string' ||
        !/^job:[a-z0-9-]{1,150}$/.test(data.after.key) || typeof data.after.time !== 'string' ||
        data.after.time !== '' && toIsoDateTime(data.after.time) !== data.after.time) fail(400, 'Con trỏ không thuộc bộ lọc hiện tại.')
    after = data.after
  }
  const window = await store.jobWindow({ after, limit: 50 })
  const items = []; let evaluated = 0, last = null
  for (const row of window.rows) {
    evaluated++; last = { key: row.key, time: row.time }
    if (row.expires && row.expires <= Date.now() / 1000) continue
    if (jobMatches(row.job, filters)) items.push(publicJob(row.job))
    if (items.length === take) break
  }
  const hasMore = evaluated < window.rows.length || window.hasMore
  return { items, nextCursor: hasMore && last ? Buffer.from(JSON.stringify({ v: 1, fingerprint, after: last })).toString('base64url') : null,
    evaluated, evaluationLimit: 50, order: 'publishedAt-desc,id-desc', snapshot: false }
}
