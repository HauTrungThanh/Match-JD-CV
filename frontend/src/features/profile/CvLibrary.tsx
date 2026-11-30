import { useEffect, useState } from 'react'
import { Download, Eye, FileText, Upload } from 'lucide-react'
import { api } from '../../shared/api'
import { errorText } from '../../shared/model'
import type { CvVersion, SavedCv } from '../../shared/model'
import { formatVietnamDate } from '../../../../shared/job-dates.mjs'
import { ParsedCvDetails } from './ParsedCvDetails'
import { documentAccept, documentAction } from '../../shared/document-files'

export const cvFileUrl = (cvId: string, versionId: string) => `/api/cvs/${cvId}/versions/${versionId}/file`
const processingLabel: Record<CvVersion['processingState'], string> = {
  Unprocessed: 'Chưa phân tích', Completed: 'Đã phân tích', Failed: 'Cần kiểm tra thủ công',
  Pending: 'Đang chờ phân tích', Processing: 'Đang phân tích',
}

function Versions({ cv }: { cv: SavedCv }) {
  const [versions, setVersions] = useState<CvVersion[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    api.cvVersions(cv.id, controller.signal).then((items) => { if (!controller.signal.aborted) setVersions(items) }).catch((failure) => {
      if (!controller.signal.aborted) setError(errorText(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [cv.id, cv.revision])
  return <div className="cv-versions">
    {loading && <p role="status">Đang tải phiên bản…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <ul>{versions.map((v) => <li key={v.id}>
      <span>Bản {v.number} · {formatVietnamDate(v.uploadedAt)}<small>{v.fileName}</small></span>
      <a className="text-button" href={cvFileUrl(cv.id, v.id)} target="_blank" rel="noreferrer">{documentAction(v.fileName)}</a>
    </li>)}</ul>
  </div>
}

export function CvLibrary({ onChanged }: { onChanged: () => Promise<void> }) {
  const [items, setItems] = useState<SavedCv[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [analysis, setAnalysis] = useState<string | null>(null)
  const pending = items.some((cv) => ['Pending', 'Processing'].includes(cv.currentVersion.processingState))
  useEffect(() => {
    if (!pending || busy) return
    const controller = new AbortController()
    const timer = window.setInterval(() => {
      if (document.hidden) return
      api.cvs(controller.signal).then((rows) => { if (!controller.signal.aborted) setItems(rows) })
        .catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
    }, 4000)
    const stop = window.setTimeout(() => { window.clearInterval(timer) }, 300_000)
    return () => { controller.abort(); window.clearInterval(timer); window.clearTimeout(stop) }
  }, [pending, busy])
  useEffect(() => {
    const controller = new AbortController()
    api.cvs(controller.signal).then((rows) => { if (!controller.signal.aborted) setItems(rows) }).catch((failure) => {
      if (!controller.signal.aborted) setError(errorText(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  async function action(work: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setNotice('')
    try {
      await work()
      setItems(await api.cvs())
      await onChanged()
      setNotice(message)
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  function upload(file?: File, cv?: SavedCv) {
    if (file) void action(() => api.uploadCv(file, cv), cv ? 'Đã lưu phiên bản mới. Đơn đã nộp giữ nguyên CV cũ.' : 'Đã thêm CV vào thư viện.')
  }
  return <section className="panel profile-card cv-library" aria-labelledby="cv-library-title" aria-busy={busy}>
    <div className="profile-card-heading"><span className="profile-section-icon"><FileText size={19} aria-hidden="true" /></span>
      <div><h2 id="cv-library-title">Thư viện CV</h2><p>Chọn đúng CV cho từng cơ hội.</p></div></div>
    <p className="profile-file-help">CV mặc định dùng cho gợi ý việc làm khi bạn bật tính năng này. Đơn đã nộp luôn giữ đúng phiên bản lúc ứng tuyển.</p>
    {loading && <p role="status">Đang tải thư viện…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="profile-success" role="status">{notice}</p>}
    {pending && <p role="status">CV đang được phân tích. Bạn vẫn có thể tải tệp gốc và ứng tuyển. <button className="text-button" type="button" disabled={busy} onClick={() => void action(async () => {}, 'Đã cập nhật trạng thái CV.')}>Cập nhật trạng thái</button></p>}
    {!loading && !items.length && <p className="cv-empty">Thêm CV PDF hoặc DOCX đầu tiên để dùng lại khi ứng tuyển.</p>}
    <ul className="cv-library-list">{items.map((cv) => <li key={cv.id} aria-labelledby={`cv-name-${cv.id}`}>
      <div className="cv-entry-heading"><FileText size={20} aria-hidden="true" /><h3 id={`cv-name-${cv.id}`}>{cv.name}</h3>
        {cv.isDefault && <strong className="cv-default-badge">Mặc định</strong>}</div>
      <div className="cv-library-meta"><span>{cv.currentVersion.fileName.toLowerCase().endsWith('.docx') ? 'DOCX' : 'PDF'} · Bản {cv.currentVersion.number}</span>
        <time dateTime={cv.currentVersion.uploadedAt ?? undefined}>{formatVietnamDate(cv.currentVersion.uploadedAt)}</time></div>
      {cv.name !== cv.currentVersion.fileName && <p className="cv-source-file">Tệp: {cv.currentVersion.fileName}</p>}
      <p className="cv-processing">{processingLabel[cv.currentVersion.processingState]}</p>
      <div className="cv-library-actions">
        <a className="outline-button" href={cvFileUrl(cv.id, cv.currentVersionId)} target="_blank" rel="noreferrer"><Eye size={15} aria-hidden="true" />{documentAction(cv.currentVersion.fileName)}</a>
        <a className="outline-button" href={cvFileUrl(cv.id, cv.currentVersionId) + '?download=1'}><Download size={15} aria-hidden="true" />Tải xuống</a>
        <label className="profile-upload-picker"><Upload size={15} aria-hidden="true" />Thêm phiên bản
          <input className="visually-hidden" type="file" accept={documentAccept} disabled={busy} aria-label={`Thêm phiên bản cho ${cv.name}`}
            onChange={(event) => { upload(event.target.files?.[0], cv); event.currentTarget.value = '' }} /></label>
      </div>
      <div className="cv-library-tools">
        {!cv.isDefault && <button className="text-button" type="button" disabled={busy} onClick={() => void action(() => api.changeCv(cv, { isDefault: true }), 'Đã đặt CV mặc định.')}>Đặt mặc định</button>}
        <button className="text-button" type="button" disabled={busy} aria-expanded={expanded === cv.id} onClick={() => setExpanded(expanded === cv.id ? null : cv.id)}>Lịch sử phiên bản</button>
        <button className="text-button" type="button" disabled={busy} aria-expanded={analysis === cv.id} onClick={() => setAnalysis(analysis === cv.id ? null : cv.id)}>Dữ liệu phân tích</button>
      </div>
      {expanded === cv.id && <Versions cv={cv} />}
      {analysis === cv.id && <ParsedCvDetails key={cv.currentVersionId + cv.currentVersion.processingState} cvId={cv.id} versionId={cv.currentVersionId} />}
      <details className="cv-name-editor"><summary>Đổi tên CV</summary>
        <form onSubmit={(event) => {
          event.preventDefault()
          const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
          void action(() => api.changeCv(cv, { name }), 'Đã đổi tên CV.')
        }} className="cv-name-form">
          <label className="form-field">Tên CV<input key={cv.name} name="name" defaultValue={cv.name} required maxLength={160} disabled={busy} /></label>
          <button className="outline-button" type="submit" disabled={busy}>Lưu tên</button>
        </form>
      </details>
      <details className="cv-remove"><summary>Xóa khỏi thư viện</summary><p>CV sẽ ẩn khỏi thư viện. Các phiên bản và CV trong đơn đã nộp vẫn được giữ riêng tư.</p>
        <button className="outline-button" type="button" disabled={busy} onClick={() => void action(() => api.removeCv(cv), 'Đã xóa CV khỏi thư viện.')}>Xác nhận xóa khỏi thư viện</button></details>
    </li>)}</ul>
    <label className="profile-upload-picker"><Upload size={18} aria-hidden="true" />{busy ? 'Đang lưu…' : 'Thêm CV PDF hoặc DOCX'}
      <input className="visually-hidden" type="file" accept={documentAccept} disabled={busy} aria-label="Thêm CV PDF hoặc DOCX vào thư viện"
        onChange={(event) => { upload(event.target.files?.[0]); event.currentTarget.value = '' }} /></label>
    <small className="profile-file-help">PDF hoặc DOCX tối đa 3 MB. Tối đa 20 CV, 20 phiên bản mỗi CV; CV đã ẩn vẫn được tính vào giới hạn lưu trữ. DOCX chỉ đọc phần văn bản, không đọc ảnh hoặc nội dung nhúng.</small>
  </section>
}
