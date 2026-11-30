import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { BriefcaseBusiness, Eye, EyeOff, UserRound } from 'lucide-react'
import { api } from '../../shared/api'
import { errorText } from '../../shared/model'
import type { Account } from '../../shared/model'
import { AuthLayout } from './AuthLayout'

export type AuthMode = 'sign-in' | 'register'
type Action = 'form' | Account['role']

export function AuthPage({ mode, onModeChange, onAuthenticated, onForgotPassword, applying }: {
  mode: AuthMode
  onModeChange: (mode: AuthMode) => void
  onAuthenticated: (account: Account) => void
  onForgotPassword: () => void
  applying: boolean
}) {
  const registering = mode === 'register'
  const [error, setError] = useState<{ action: Action; message: string } | null>(null)
  const [pending, setPending] = useState<Action | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [demo, setDemo] = useState(false)
  const busy = pending !== null

  useEffect(() => {
    if (registering) return
    const controller = new AbortController()
    api.authOptions(controller.signal).then((options) => setDemo(options.demo)).catch(() => {})
    return () => controller.abort()
  }, [registering])

  async function authenticate(action: Action, signIn: () => Promise<Account>) {
    setPending(action)
    setError(null)
    try {
      onAuthenticated(await signIn())
    } catch (failure) {
      setError({ action, message: errorText(failure) })
    } finally {
      setPending(null)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email'))
    const password = String(form.get('password'))
    await authenticate('form', () => registering ? api.register(String(form.get('name')), email, password) :
      api.login(email, password, form.has('remember')))
  }

  const form = (
    <form className="auth-form" onSubmit={submit}>
      {registering && (
        <div className="floating-field">
          <input id="auth-name" name="name" autoComplete="name" maxLength={90} placeholder=" " required />
          <label htmlFor="auth-name">Họ và tên</label>
        </div>
      )}
      <div className="floating-field">
        <input id="auth-email" name="email" type="email" autoComplete="email" placeholder=" " maxLength={254} required />
        <label htmlFor="auth-email">Email</label>
      </div>
      <div className="floating-field floating-password">
        <input id="auth-password" name="password" type={showPassword ? 'text' : 'password'}
          autoComplete={registering ? 'new-password' : 'current-password'} maxLength={128}
          placeholder=" " minLength={registering ? 8 : undefined} aria-describedby={registering ? 'password-help' : undefined} required />
        <label htmlFor="auth-password">Mật khẩu</label>
        <button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)}
          aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}>
          {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {registering && <small id="password-help">Ít nhất 8 ký tự.</small>}
      {!registering && <div className="auth-options">
        <label><input type="checkbox" name="remember" /> Ghi nhớ đăng nhập</label>
        <button type="button" className="text-button" disabled={busy} onClick={onForgotPassword}>Quên mật khẩu?</button>
      </div>}
      {error?.action === 'form' && <p className="form-error" role="alert">{error.message}</p>}
      <button className="primary-button" type="submit" disabled={busy}>
        {pending === 'form' ? 'Đang xử lý…' : registering ? 'Tạo tài khoản' : 'Đăng nhập'}
      </button>
    </form>
  )

  return (
    <AuthLayout>
      <h1 id="auth-heading">{registering ? 'Tạo tài khoản ứng viên' : 'Đăng nhập'}</h1>
      {applying && <p className="auth-purpose">Đăng nhập để tiếp tục nộp CV cho vị trí đã chọn.</p>}
      {form}
      <p className="auth-switch">
        {registering ? 'Đã có tài khoản?' : 'Chưa có tài khoản ứng viên?'}{' '}
        <button type="button" disabled={busy} onClick={() => onModeChange(registering ? 'sign-in' : 'register')}>
          {registering ? 'Đăng nhập' : 'Đăng ký'}
        </button>
      </p>
      {!registering && demo && <section className="demo-entry" aria-labelledby="demo-heading">
        <h2 id="demo-heading">Đăng nhập nhanh bản demo</h2>
        <div className="demo-entry-actions">
          <button type="button" className="outline-button" disabled={busy}
            onClick={() => authenticate('candidate', () => api.demoLogin('candidate'))}>
            <UserRound size={17} aria-hidden="true" /> {pending === 'candidate' ? 'Đang mở…' : 'Ứng viên demo'}
          </button>
          <button type="button" className="outline-button" disabled={busy}
            onClick={() => authenticate('recruiter', () => api.demoLogin('recruiter'))}>
            <BriefcaseBusiness size={17} aria-hidden="true" /> {pending === 'recruiter' ? 'Đang mở…' : 'Nhà tuyển dụng demo'}
          </button>
        </div>
        {error && error.action !== 'form' && <p className="form-error demo-entry-error" role="alert">{error.message}</p>}
      </section>}
    </AuthLayout>
  )
}
