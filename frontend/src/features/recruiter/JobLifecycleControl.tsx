import { useState } from 'react'
import type { Job } from '../../shared/model'
import { errorText } from '../../shared/model'
import { adminApi } from './adminApi'
import { jobApplicationAvailability } from '../../../../shared/job-eligibility.mjs'
import { useCurrentDate } from '../../shared/useCurrentDate'

const labels = { Published: 'Đang nhận hồ sơ', Expired: 'Đã hết hạn', Closed: 'Đã đóng', Archived: 'Đã lưu trữ', Unknown: 'Cần kiểm tra trạng thái' }

export function JobLifecycleControl({ job, onUpdated }: { job: Job; onUpdated: (job: Job) => void }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const now = useCurrentDate()
  const state = (job.state ?? 'Published') === 'Published' && jobApplicationAvailability(job, now).reason === 'expired'
    ? 'Expired' : job.effectiveState ?? 'Published'
  async function change(next: 'Closed' | 'Archived') {
    setSaving(true); setError('')
    try { onUpdated(await adminApi.transitionJob(job, next)) }
    catch (failure) { setError(errorText(failure)) }
    finally { setSaving(false) }
  }
  return <section className="job-lifecycle-control" aria-label="Vòng đời tin tuyển dụng">
    <strong>{labels[state]}</strong>
    {['Published', 'Expired'].includes(state) && <button type="button" className="outline-button" disabled={saving} onClick={() => void change('Closed')}>Đóng nhận hồ sơ</button>}
    {['Closed', 'Expired'].includes(state) && <button type="button" className="outline-button" disabled={saving} onClick={() => void change('Archived')}>Lưu trữ tin</button>}
    {['Published', 'Expired'].includes(state) && <small>Tin đã đóng không mở lại. Đơn đã nộp vẫn được giữ.</small>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>
}
