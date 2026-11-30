import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../shared/api'
import { errorText } from '../../shared/model'
import { AuthLayout } from './AuthLayout'

export function PasswordRecovery({ token, onBack, onReset }: {
  token: string | null
  onBack: () => void
  onReset: () => void
}) {
  const resetting = token !== null
  const valid = !resetting || /^[a-f0-9]{64}$/.test(token)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [demo, setDemo] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (resetting) {
        const password = String(form.get('password'))
        if (password !== form.get('confirmation')) throw new Error('Hai mật khẩu chưa khớp.')
        await api.resetPassword(token, password)
        onReset()
      } else {
        await api.forgotPassword(String(form.get('email')))
        setDemo((await api.authOptions().catch(() => ({ demo: false }))).demo)
      }
      setDone(true)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return <AuthLayout>
    <h1 id="auth-heading">{resetting ? 'Đặt lại mật khẩu' : 'Quên mật khẩu'}</h1>
    {done ? <div className="recovery-feedback" role="status">
      {resetting ? 'Mật khẩu đã được cập nhật. Hãy đăng nhập bằng mật khẩu mới.' :
        demo ? 'Bản demo lưu liên kết đặt lại mật khẩu trong thư mục .local/demo-ui/reset-outbox nếu email thuộc một tài khoản.' :
          'Nếu email này thuộc một tài khoản, hãy kiểm tra hộp thư để lấy liên kết đặt lại mật khẩu.'}
    </div> : valid ? <>
      <p className="auth-purpose">{resetting ? 'Chọn mật khẩu mới cho tài khoản của bạn.' : 'Nhập email đã dùng để đăng ký tài khoản.'}</p>
      <form className="auth-form" onSubmit={submit}>
        {resetting ? <>
          <label className="form-field">Mật khẩu mới
            <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128}
              aria-describedby="recovery-password-help" required />
          </label>
          <small id="recovery-password-help">Ít nhất 8 ký tự. Tài khoản nhà tuyển dụng cần ít nhất 12 ký tự.</small>
          <label className="form-field">Nhập lại mật khẩu mới
            <input name="confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
          </label>
        </> : <div className="floating-field">
          <input id="recovery-email" name="email" type="email" autoComplete="email" placeholder=" " maxLength={254} required />
          <label htmlFor="recovery-email">Email</label>
        </div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" type="submit" disabled={busy}>
          {busy ? 'Đang xử lý…' : resetting ? 'Lưu mật khẩu mới' : 'Gửi liên kết đặt lại'}
        </button>
      </form>
    </> : <p className="form-error" role="alert">Liên kết đặt lại mật khẩu không hợp lệ.</p>}
    <p className="auth-switch"><button type="button" onClick={onBack} disabled={busy}>Quay lại đăng nhập</button></p>
  </AuthLayout>
}
