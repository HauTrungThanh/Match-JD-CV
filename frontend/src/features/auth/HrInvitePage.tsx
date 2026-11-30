import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { BriefcaseBusiness, CheckCircle2, ShieldCheck } from 'lucide-react'
import { api } from '../../shared/api'
import { errorText } from '../../shared/model'
import type { Account } from '../../shared/model'
import { AuthLayout } from './AuthLayout'

export function HrInvitePage({ token, account, onAuthenticated, onDone, onSignOut }: {
  token: string
  account: Account | null
  onAuthenticated: (account: Account) => void
  onDone: () => void
  onSignOut: () => void
}) {
  const [invitation, setInvitation] = useState<{ email: string; companyName: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    api.companyInvite(token, controller.signal).then((data) => {
      if (!controller.signal.aborted) setInvitation(data)
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(errorText(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [token])

  useEffect(() => {
    if (!account || !invitation || account.role !== 'recruiter' || account.email !== invitation.email || accepted) return
    let cancelled = false
    setBusy(true)
    api.acceptCompanyInvite(token).then(() => {
      if (!cancelled) setAccepted(true)
    }).catch((failure) => {
      if (!cancelled) setError(errorText(failure))
    }).finally(() => { if (!cancelled) setBusy(false) })
    return () => { cancelled = true }
  }, [account, accepted, invitation, token])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      onAuthenticated(await api.registerCompanyInvite(token, String(form.get('name') ?? '').trim(), String(form.get('password') ?? '')))
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  async function signInExisting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!invitation) return
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try {
      const session = await api.loginCompanyInvite(token, String(form.get('existingPassword') ?? ''))
      onAuthenticated(session)
    } catch (failure) { setError(errorText(failure)) }
    finally { setBusy(false) }
  }

  return <AuthLayout>
    <h1 id="auth-heading">Tham gia đội ngũ HR</h1>
    {loading ? <p role="status">Đang kiểm tra lời mời…</p> : invitation ? <>
      <p className="auth-purpose"><strong>{invitation.companyName}</strong> mời HR quản lý tin tuyển dụng cùng công ty.</p>
      <div className="invite-email"><BriefcaseBusiness size={18} aria-hidden="true" /><span>Email được mời</span><strong>{invitation.email}</strong></div>
      {accepted ? <div className="invite-success" role="status"><CheckCircle2 size={20} aria-hidden="true" />
        <p>Đã tham gia quản lý {invitation.companyName}.</p><button className="primary-button" type="button" onClick={onDone}>Mở quản lý tuyển dụng</button></div> :
        account ? account.role === 'recruiter' && account.email === invitation.email ?
          <p role="status">{busy ? 'Đang thêm bạn vào công ty…' : 'Đang xử lý lời mời…'}</p> : <>
            <p className="form-error" role="alert">Đăng nhập bằng tài khoản HR có email khớp lời mời.</p>
            <button className="outline-button" type="button" onClick={onSignOut}>Đăng xuất để tiếp tục</button>
          </> : <>
          <form className="auth-form" onSubmit={(event) => void submit(event)}>
            <label className="form-field">Họ và tên<input name="name" autoComplete="name" maxLength={90} required /></label>
            <label className="form-field">Mật khẩu<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
              <small>Tối thiểu 12 ký tự cho tài khoản HR.</small></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Đang tạo tài khoản…' : 'Tạo tài khoản HR và tham gia'}</button>
          </form>
          <div className="invite-existing-account"><h2>Đã có tài khoản HR?</h2>
            <form className="auth-form" onSubmit={(event) => void signInExisting(event)}>
              <label className="form-field">Mật khẩu<input name="existingPassword" type="password" autoComplete="current-password" maxLength={128} required /></label>
              <button className="outline-button" type="submit" disabled={busy}>{busy ? 'Đang xác minh…' : 'Đăng nhập và nhận lời mời'}</button>
            </form>
          </div>
          <p className="invite-privacy"><ShieldCheck size={16} aria-hidden="true" />Lời mời chỉ dùng được với email được chỉ định và hết hạn sau 7 ngày.</p>
        </>}
    </> : <p className="form-error" role="alert">{error || 'Không tìm thấy lời mời HR.'}</p>}
  </AuthLayout>
}
