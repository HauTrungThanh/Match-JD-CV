import { useEffect, useState } from 'react'
import { Bell, Check, RefreshCw } from 'lucide-react'
import { errorText, jobHref } from '../../shared/model'
import { communicationApi, communicationTime } from './api'
import type { NotificationPage, NotificationSettings } from './api'
import '../../styles/communication.css'

export function NotificationPreferences() {
  const [settings, setSettings] = useState<NotificationSettings | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [success, setSuccess] = useState('')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    communicationApi.settings(controller.signal).then((result) => { if (!controller.signal.aborted) setSettings(result) }).catch((failure) => {
      if (!controller.signal.aborted) setError(errorText(failure))
    })
    return () => controller.abort()
  }, [reload])
  async function save() {
    if (!settings) return
    setBusy(true); setError(''); setSuccess('')
    try { setSettings(await communicationApi.saveSettings(settings)); setSuccess('Đã lưu cài đặt thông báo.') }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  return <section className="panel communication-panel" aria-labelledby="notification-settings-heading">
    <div className="communication-heading"><h2 id="notification-settings-heading"><Bell size={19} aria-hidden="true" />Thông báo tuyển dụng</h2>
      <button className="text-button" type="button" disabled={busy} onClick={() => { setError(''); setReload((value) => value + 1) }}>Tải lại</button></div>
    <p>Nhận thông báo trong ứng dụng khi nhà tuyển dụng chuyển trạng thái đơn. Bạn vẫn xem được trạng thái khi tắt thông báo.</p>
    {settings && <><label className="communication-toggle"><input type="checkbox" checked={settings.statusNotifications} disabled={busy}
      onChange={(event) => setSettings({ ...settings, statusNotifications: event.target.checked })} />Thông báo đổi trạng thái</label>
      <button className="outline-button" type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu cài đặt thông báo'}</button></>}
    {error && <p className="form-error" role="alert">{error}</p>}{success && <p role="status">{success}</p>}
  </section>
}

export function NotificationInbox() {
  const [page, setPage] = useState<NotificationPage | null>(null), [error, setError] = useState('')
  const [busy, setBusy] = useState(false), [reload, setReload] = useState(0)
  const [reading, setReading] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setError('')
    communicationApi.notifications('', controller.signal).then((result) => {
      if (!controller.signal.aborted) setPage(result)
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [reload])
  async function older() {
    if (!page?.nextCursor) return
    setBusy(true); setError('')
    try { const next = await communicationApi.notifications(page.nextCursor); setPage({ ...next, items: [...page.items, ...next.items] }) }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  async function read(id: string) {
    setReading(id); setError('')
    try {
      const result = await communicationApi.readNotification(id)
      setPage((current) => current ? { ...current, unreadCount: Math.max(0, current.unreadCount - (current.items.find((item) => item.id === id)?.readAt ? 0 : 1)),
        items: current.items.map((item) => item.id === id ? { ...item, readAt: result.readAt } : item) } : current)
    } catch (failure) { setError(errorText(failure)) }
    finally { setReading('') }
  }
  return <section className="panel communication-panel notification-inbox" aria-labelledby="notification-inbox-heading">
    <div className="communication-heading"><h2 id="notification-inbox-heading"><Bell size={19} aria-hidden="true" />Thông báo trạng thái
      {page && page.unreadCount > 0 && <span className="communication-count">{page.unreadCount} chưa đọc</span>}</h2>
      <button className="text-button" disabled={busy || Boolean(reading)} type="button" onClick={() => setReload((value) => value + 1)}><RefreshCw size={15} aria-hidden="true" />Làm mới</button></div>
    <p>Giữ tối đa 100 thông báo gần nhất. <a href="#ho-so-ca-nhan">Điều chỉnh trong hồ sơ cá nhân</a>.</p>
    {busy && !page && <p role="status">Đang tải thông báo…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {page && (page.items.length ? <ul className="notification-items">{page.items.map((item) => <li key={item.id} className={item.readAt ? '' : 'notification-unread'}>
      <div><a href={jobHref(item.jobId)}>{item.title}</a><p>{item.status}</p><time dateTime={item.createdAt}>{communicationTime(item.createdAt)}</time></div>
      {item.readAt ? <span className="communication-read"><Check size={15} aria-hidden="true" />Đã đọc</span> :
        <button className="text-button" type="button" disabled={Boolean(reading)} onClick={() => void read(item.id)}>{reading === item.id ? 'Đang lưu…' : 'Đánh dấu đã đọc'}</button>}
    </li>)}</ul> : <p>Chưa có thông báo đổi trạng thái.</p>)}
    {page?.nextCursor && <button className="text-button" disabled={busy} type="button" onClick={() => void older()}>{busy ? 'Đang tải…' : 'Xem thông báo trước'}</button>}
  </section>
}
