import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { FileText, Upload } from 'lucide-react'
import { adminApi } from './adminApi'
import { errorText } from '../../shared/model'
import type { JobDraft } from '../../shared/model'
import { formatVietnamDate } from '../../../../shared/job-dates.mjs'
import { documentAccept } from '../../shared/document-files'

export function JobDraftIntake({ onLoaded, refresh }: { onLoaded: (draft: JobDraft) => void; refresh: number }) {
  const [drafts, setDrafts] = useState<JobDraft[]>([])
  const [source, setSource] = useState<'text' | 'pdf'>('text')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const pending = drafts.some((draft) => ['Pending', 'Processing'].includes(draft.processingState ?? ''))
  useEffect(() => {
    if (!pending) return
    let stopped = false
    const timer = window.setInterval(() => {
      if (document.hidden) return
      adminApi.drafts().then((items) => {
        if (stopped) return
        setDrafts(items)
        if (items.some((item) => item.processingState === 'Completed')) setNotice('Đã phân tích JD. Mở bản nháp để kiểm tra và chỉnh sửa.')
        if (items.some((item) => item.processingState === 'Failed')) setError('Chưa đọc được một JD. Kiểm tra PDF hoặc tạo bản nháp mới bằng nội dung văn bản.')
      }).catch((failure) => { if (!stopped) setError(errorText(failure)) })
    }, 4000)
    const timeout = window.setTimeout(() => { window.clearInterval(timer); if (!stopped) setNotice('JD vẫn được lưu. Mở lại danh sách để cập nhật trạng thái.') }, 300_000)
    return () => { stopped = true; window.clearInterval(timer); window.clearTimeout(timeout) }
  }, [pending])
  useEffect(() => {
    const controller = new AbortController()
    adminApi.drafts(controller.signal).then((items) => { if (!controller.signal.aborted) setDrafts(items) })
      .catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [refresh])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const company = String(form.get('company') ?? '').trim()
    const input = source === 'pdf' ? form.get('jd') : String(form.get('text') ?? '').trim()
    if (!(input instanceof File) && typeof input !== 'string') return
    setBusy(true); setError('')
    try {
      const draft = await adminApi.createDraft(company, input)
      setDrafts((items) => [draft, ...items.filter((item) => item.id !== draft.id)])
      if (['Pending', 'Processing'].includes(draft.processingState ?? '')) setNotice('Đã lưu JD, đang chờ phân tích. Bạn có thể tiếp tục nhập tin khác.')
      else onLoaded(await adminApi.draft(draft.id))
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  async function open(id: string) {
    setBusy(true); setError('')
    try {
      const entry = await adminApi.draft(id)
      setDrafts((items) => [entry, ...items.filter((item) => item.id !== id)])
      if (['Pending', 'Processing'].includes(entry.processingState ?? '')) setNotice('JD đang chờ phân tích. Chưa thể chỉnh sửa hoặc đăng.')
      else if (entry.processingState === 'Failed') setError('JD chưa phân tích thành công. Tạo bản nháp mới từ văn bản hoặc PDF có thể đọc.')
      else onLoaded(entry)
    }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  return <section className="panel post-section jd-intake" aria-labelledby="jd-intake-title">
    <div className="catalogue-heading"><div><h2 id="jd-intake-title">Bắt đầu từ tài liệu JD</h2>
      <p>Trích xuất thành bản nháp riêng tư, kiểm tra rồi xác nhận đăng.</p></div><FileText size={22} aria-hidden="true" /></div>
    <details><summary>Nhập nội dung hoặc tải PDF, DOCX</summary>
      <form onSubmit={(event) => void create(event)} className="jd-intake-form">
        <label className="form-field">Tên công ty<input name="company" maxLength={120} required disabled={busy} /></label>
        <label className="form-field">Nguồn JD<select value={source} disabled={busy} onChange={(event) => setSource(event.target.value as 'text' | 'pdf')}>
          <option value="text">Nhập nội dung</option><option value="pdf">Tải PDF hoặc DOCX</option></select></label>
        {source === 'text' ? <label className="form-field">Nội dung JD<textarea name="text" rows={7} minLength={30} maxLength={20000} required disabled={busy}
          placeholder={'Vị trí: Backend Developer\nĐịa điểm: TP. Hồ Chí Minh\nNhiệm vụ:\n...\nYêu cầu:\n...\nQuyền lợi:\n...'} /></label> :
          <label className="form-field">Tệp JD PDF hoặc DOCX<input name="jd" type="file" accept={documentAccept} required disabled={busy} /></label>}
        <small>PDF hoặc DOCX tối đa 3 MB; PDF tối đa 40 trang. DOCX chỉ đọc văn bản; bản scan chưa có OCR. Tiêu chí nội bộ do HR nhập và kiểm tra riêng.</small>
        <button className="outline-button" type="submit" disabled={busy}><Upload size={16} aria-hidden="true" />{busy ? 'Đang phân tích…' : 'Tạo bản nháp từ JD'}</button>
      </form>
    </details>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {loading ? <p role="status">Đang tải bản nháp…</p> : <details><summary>Bản nháp đã lưu ({drafts.length})</summary>
      {drafts.length ? <ul className="jd-draft-list">{drafts.map((draft) => <li key={draft.id}>
        <span><strong>{draft.fields.title || 'JD chưa có tên vị trí'}</strong><small>{draft.company} · {formatVietnamDate(draft.updatedAt)} · {({ Pending: 'Đang chờ phân tích', Processing: 'Đang phân tích', Failed: 'Cần kiểm tra nguồn', Completed: 'Sẵn sàng chỉnh sửa' })[draft.processingState ?? 'Completed']}</small></span>
        <button className="text-button" type="button" disabled={busy} onClick={() => void open(draft.id)}>{['Pending', 'Processing', 'Failed'].includes(draft.processingState ?? '') ? 'Cập nhật trạng thái' : 'Tiếp tục chỉnh sửa'}</button>
      </li>)}</ul> : <p>Chưa có bản nháp. Có thể nhập tay ở biểu mẫu bên dưới.</p>}
    </details>}
  </section>
}
