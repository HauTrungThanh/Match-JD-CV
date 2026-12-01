import { jobApplicationAvailability } from '../../shared/job-eligibility.mjs'
import { DocumentError } from '../documents/cvs.mjs'

export function jobLifecycle(job, at) {
  const state = job.state ?? 'Published'
  if (!['Published', 'Closed', 'Archived'].includes(state)) return 'Unknown'
  return state === 'Published' && jobApplicationAvailability(job, at).reason === 'expired' ? 'Expired' : state
}

export async function transitionJob(store, job, data, account) {
  if (!['Closed', 'Archived'].includes(data.state) || !Number.isInteger(data.lifecycleVersion) || data.lifecycleVersion < 1) {
    throw new DocumentError(400, 'Trạng thái hoặc phiên bản tin tuyển dụng không hợp lệ.')
  }
  const version = job.lifecycleVersion ?? 1
  if (data.lifecycleVersion !== version) throw new DocumentError(409, 'Tin vừa được cập nhật. Tải lại trước khi đổi trạng thái.')
  const state = jobLifecycle(job)
  if (state === data.state) return job
  if (!(data.state === 'Closed' && ['Published', 'Expired'].includes(state) || data.state === 'Archived' && ['Closed', 'Expired'].includes(state))) {
    throw new DocumentError(409, 'Cần đóng tin hoặc chờ hết hạn trước khi lưu trữ. Không thể mở lại tin đã đóng.')
  }
  const next = { ...job, state: data.state, lifecycleVersion: version + 1,
    lifecycleChangedAt: new Date().toISOString(), lifecycleChangedBy: account.id }
  if (!await store.update('job:' + job.id, next, job)) throw new DocumentError(409, 'Tin vừa được cập nhật. Tải lại trước khi đổi trạng thái.')
  return next
}
