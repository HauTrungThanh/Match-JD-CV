import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { call } from '../../shared/api'
import type { Account } from '../../shared/model'
import { errorText } from '../../shared/model'
import { TopBar } from '../../shared/TopBar'
import '../../styles/administrator.css'

type ProcessingItem = { id: string; kind: string; documentId: string; state: string; attempts: number; maxAttempts: number;
  updatedAt: string; errorCode: string | null; deadLetter: boolean }
type AuditItem = { id: string; actorId: string; actorRole: string; action: string; resourceType: string; resourceId: string; reason: string | null; at: string }
type Page<T> = { items: T[]; cursor: string | null }
const formatTime = (value: string) => Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value)) : 'Chưa ghi nhận'
const stateNames: Record<string, string> = { Pending: 'Đang chờ', Processing: 'Đang xử lý', Completed: 'Hoàn tất', Failed: 'Thất bại' }

function OperationsPage({ tab }: { tab: 'processing' | 'audit' }) {
  const [items, setItems] = useState<(ProcessingItem | AuditItem)[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [requestCursor, setRequestCursor] = useState('')
  const [reload, setReload] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    call<Page<ProcessingItem | AuditItem>>(`/administrator/${tab}?limit=25&cursor=${encodeURIComponent(requestCursor)}`, { signal: controller.signal })
      .then((page) => { if (!controller.signal.aborted) { setItems(page.items); setCursor(page.cursor) } })
      .catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [tab, requestCursor, reload])
  return <section className="panel operator-panel" aria-busy={loading}>
    <header className="operator-section-heading"><div><h2>{tab === 'processing' ? 'Tác vụ xử lý tài liệu' : 'Nhật ký quản trị'}</h2>
      <p>{tab === 'processing' ? 'Trạng thái và mã lỗi an toàn. Nội dung CV, JD được giữ riêng tư.' : 'Nhật ký được giữ 90 ngày. Không hiển thị nội dung hồ sơ hoặc thông tin đăng nhập.'}</p></div>
      <button className="outline-button" type="button" disabled={loading} onClick={() => setReload((value) => value + 1)}><RefreshCw size={16} aria-hidden="true" />Tải lại</button></header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Đang tải dữ liệu…</p> : !error && <>
      <div className="operator-table-scroll" tabIndex={0} role="region" aria-label={tab === 'processing' ? 'Bảng tác vụ xử lý' : 'Bảng nhật ký quản trị'}>
        {tab === 'processing' ? <table className="operator-table"><thead><tr><th scope="col">Tài liệu</th><th scope="col">Trạng thái</th><th scope="col">Số lần chạy</th><th scope="col">Lỗi</th><th scope="col">Cập nhật</th></tr></thead>
          <tbody>{(items as ProcessingItem[]).map((item) => <tr key={item.id}><td><strong>{item.kind === 'cv-parse' ? 'CV' : 'JD'}</strong><code>{item.documentId}</code></td>
            <td>{stateNames[item.state] ?? 'Cần kiểm tra'}{item.deadLetter && <small>Đã dừng thử lại</small>}</td><td>{item.attempts}/{item.maxAttempts}</td>
            <td>{item.errorCode ?? 'Không có'}</td><td>{formatTime(item.updatedAt)}</td></tr>)}</tbody></table> :
          <table className="operator-table"><thead><tr><th scope="col">Thời gian</th><th scope="col">Người thực hiện</th><th scope="col">Thao tác</th><th scope="col">Tài nguyên</th><th scope="col">Lý do</th></tr></thead>
            <tbody>{(items as AuditItem[]).map((item) => <tr key={item.id}><td>{formatTime(item.at)}</td><td><code>{item.actorId}</code></td><td>{item.action}</td>
              <td>{item.resourceType}<code>{item.resourceId}</code></td><td>{item.reason === 'support-request' ? 'Hỗ trợ theo yêu cầu' : item.reason === 'security-investigation' ? 'Điều tra bảo mật' : '—'}</td></tr>)}</tbody></table>}
      </div>
      {!items.length && <p className="operator-empty">Trang này chưa có dữ liệu.</p>}
      <div className="operator-pagination"><small>Tối đa 25 mục mỗi trang. Thứ tự theo nguồn lưu trữ.</small>
        <button type="button" className="outline-button" disabled={!requestCursor} onClick={() => { setRequestCursor(''); setReload((value) => value + 1) }}>Về trang đầu</button>
        <button type="button" className="outline-button" disabled={!cursor} onClick={() => setRequestCursor(cursor ?? '')}>Trang tiếp</button></div>
    </>}
  </section>
}

function CvSupportAccess() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const id = String(form.get('versionId') ?? '').trim()
    setBusy(true); setError(''); setSuccess('')
    try {
      const response = await fetch(`/api/administrator/cv-versions/${encodeURIComponent(id)}/file`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: form.get('reason') }),
      })
      if (!response.ok) throw new Error((await response.json()).error ?? 'Không thể tải CV.')
      const blob = await response.blob(), url = URL.createObjectURL(blob)
      const link = document.createElement('a'); link.href = url; link.download = blob.type.includes('wordprocessingml') ? 'cv.docx' : 'cv.pdf'; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setSuccess('Đã tải CV. Yêu cầu truy cập đã được ghi nhật ký.')
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  return <form className="panel operator-panel operator-cv-form" onSubmit={(event) => void download(event)}>
    <h2>Hỗ trợ truy cập CV</h2><p>Chỉ dùng khi có yêu cầu hỗ trợ hoặc điều tra bảo mật. Mỗi lần truy cập phải có nhật ký trước khi tải.</p>
    <label className="form-field">ID phiên bản CV<input name="versionId" required pattern="[a-f0-9-]{32,64}" maxLength={64} disabled={busy} /></label>
    <label className="form-field">Lý do<select name="reason" required disabled={busy}><option value="support-request">Hỗ trợ theo yêu cầu</option><option value="security-investigation">Điều tra bảo mật</option></select></label>
    <button type="submit" className="outline-button" disabled={busy}>{busy ? 'Đang ghi nhật ký và tải…' : 'Ghi nhật ký và tải CV'}</button>
    {error && <p className="form-error" role="alert">{error}</p>}{success && <p role="status">{success}</p>}
  </form>
}

export default function AdministratorDashboard({ account, onSignOut }: { account: Account; onSignOut: () => void }) {
  const [tab, setTab] = useState<'processing' | 'audit'>('processing')
  const [access, setAccess] = useState<{ cvRead: boolean } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    call<{ cvRead: boolean }>('/administrator/access', { signal: controller.signal }).then((value) => { if (!controller.signal.aborted) setAccess(value) })
      .catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
    return () => controller.abort()
  }, [])
  return <div className="app public-site"><TopBar account={account} onSignOut={onSignOut} />
    <main className="public-content operator-content"><header className="operator-page-heading"><ShieldCheck size={28} aria-hidden="true" /><div><h1>Vận hành hệ thống</h1><p>Theo dõi xử lý tài liệu và truy vết thao tác quản trị.</p></div></header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {access && <><div className="operator-tabs" role="group" aria-label="Dữ liệu quản trị">
        <button type="button" className="outline-button" aria-pressed={tab === 'processing'} onClick={() => setTab('processing')}>Tác vụ và lỗi</button>
        <button type="button" className="outline-button" aria-pressed={tab === 'audit'} onClick={() => setTab('audit')}>Nhật ký</button></div>
        <OperationsPage key={tab} tab={tab} />{access.cvRead && <CvSupportAccess />}</>}
    </main></div>
}
