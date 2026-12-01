import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, MessageCircle, RefreshCw, Send } from 'lucide-react'
import { errorText } from '../../shared/model'
import { communicationApi, communicationTime } from './api'
import type { MessagePage } from './api'
import '../../styles/communication.css'

function ConversationBody({ applicationId, accountId }: { applicationId: string; accountId: string }) {
  const [page, setPage] = useState<MessagePage | null>(null), [body, setBody] = useState('')
  const [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false), [sending, setSending] = useState(false), [reload, setReload] = useState(0)
  const pending = useRef<{ body: string; requestId: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setError('')
    communicationApi.messages(applicationId, '', controller.signal).then((result) => {
      if (!controller.signal.aborted) setPage(result)
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [applicationId, reload])
  async function older() {
    if (!page?.nextCursor) return
    setBusy(true); setError('')
    try { const next = await communicationApi.messages(applicationId, page.nextCursor); setPage({ ...next, items: [...next.items, ...page.items] }) }
    catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  async function read() {
    const through = page?.items.at(-1)?.sequence
    if (!through) return
    setBusy(true); setError('')
    try {
      const result = await communicationApi.markRead(applicationId, through)
      setPage((current) => current ? { ...current, lastReadSequence: result.lastReadSequence } : current)
      setNotice('Đã đánh dấu các tin đang hiển thị là đã đọc.')
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = body.trim()
    if (!text || sending) return
    if (!pending.current || pending.current.body !== text) pending.current = { body: text, requestId: crypto.randomUUID() }
    setSending(true); setError(''); setNotice('')
    try {
      await communicationApi.sendMessage(applicationId, pending.current)
      pending.current = null; setBody(''); setNotice('Đã gửi tin nhắn.'); setReload((value) => value + 1)
    } catch (failure) { setError(errorText(failure)) }
    finally { setSending(false) }
  }
  return <div className="conversation-body">
    <div className="communication-heading"><p>Chỉ ứng viên và HR phụ trách đơn xem được nội dung.</p>
      <button className="text-button" disabled={busy || sending} type="button" onClick={() => setReload((value) => value + 1)}><RefreshCw size={14} aria-hidden="true" />Làm mới</button></div>
    {busy && !page && <p role="status">Đang tải trao đổi…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {page?.nextCursor && <button className="text-button" disabled={busy || sending} type="button" onClick={() => void older()}>Xem tin nhắn trước</button>}
    {page && (page.items.length ? <ol className="conversation-messages">{page.items.map((item) => <li key={item.sequence} className={item.authorId === accountId ? 'message-own' : ''}>
      <div className="message-heading"><strong>{item.authorId === accountId ? 'Bạn' : item.authorName}</strong><small>{item.authorRole === 'recruiter' ? 'Nhà tuyển dụng' : 'Ứng viên'}</small></div>
      <p>{item.body}</p><div className="message-footer"><time dateTime={item.createdAt}>{communicationTime(item.createdAt)}</time>
        {item.sequence <= page.lastReadSequence && <span><Check size={13} aria-hidden="true" />Bạn đã đọc</span>}</div>
    </li>)}</ol> : <p className="conversation-empty">Chưa có trao đổi cho đơn này. Gửi tin nhắn để bắt đầu.</p>)}
    {page && page.items.some((item) => item.sequence > page.lastReadSequence) && <button className="text-button" disabled={busy || sending} type="button" onClick={() => void read()}>Đánh dấu đã đọc</button>}
    <form className="conversation-form" onSubmit={(event) => void submit(event)}>
      <label className="form-field">Nội dung trao đổi<textarea value={body} maxLength={2000} rows={3} required disabled={sending || !page || page.messageCount >= 1000}
        onChange={(event) => setBody(event.target.value)} placeholder="Trao đổi về vị trí ứng tuyển hoặc lịch phỏng vấn…" /></label>
      <div className="conversation-form-footer"><small>{body.length}/2000 ký tự · {page?.messageCount ?? 0}/1000 tin</small>
        <button className="primary-button" disabled={sending || busy || !body.trim() || !page || page.messageCount >= 1000} type="submit"><Send size={15} aria-hidden="true" />{sending ? 'Đang gửi…' : 'Gửi tin nhắn'}</button></div>
    </form>
    {page && page.messageCount >= 1000 && <p>Cuộc trao đổi đã đạt giới hạn lưu 1000 tin.</p>}
    {notice && <p className="communication-read" role="status">{notice}</p>}
  </div>
}
export function ApplicationConversation(props: { applicationId: string; accountId: string }) {
  const [open, setOpen] = useState(false)
  return <details className="application-conversation" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary><MessageCircle size={17} aria-hidden="true" />Trao đổi về đơn ứng tuyển</summary>
    {open && <ConversationBody key={props.applicationId} {...props} />}
  </details>
}
