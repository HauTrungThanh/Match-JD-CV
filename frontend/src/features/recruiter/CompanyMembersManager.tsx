import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Building2, Copy, MailPlus, ShieldCheck, X } from 'lucide-react'
import { errorText } from '../../shared/model'
import type { CompanyMember, CompanyProfile, Job } from '../../shared/model'
import { adminApi } from './adminApi'
import '../../styles/company-members.css'

export function CompanyMembersManager({ jobs }: { jobs: Job[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [companies, setCompanies] = useState<CompanyProfile[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [members, setMembers] = useState<CompanyMember[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [inviteLink, setInviteLink] = useState('')
  const company = companies.find((entry) => entry.id === selectedId) ?? companies[0]
  const jobsKey = jobs.map((job) => job.id + ':' + job.company).join('|')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    adminApi.companies(controller.signal).then((items) => {
      if (controller.signal.aborted) return
      setCompanies(items)
      setSelectedId((current) => items.some((item) => item.id === current) ? current : items[0]?.id ?? '')
      setError('')
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [jobsKey])

  useEffect(() => {
    if (!company) { setMembers([]); return }
    const controller = new AbortController()
    adminApi.companyMembers(company.id, controller.signal).then((items) => {
      if (!controller.signal.aborted) setMembers(items)
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
    return () => controller.abort()
  }, [company?.id])

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!company) return
    const formElement = event.currentTarget
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    setSaving(true); setError(''); setSuccess(''); setInviteLink('')
    try {
      const result = await adminApi.inviteCompanyHr(company.id, email)
      if (result.joined) {
        setSuccess(`${result.name} đã được thêm vào ${company.name}.`)
        setMembers(await adminApi.companyMembers(company.id))
      } else {
        const href = `${window.location.origin}${window.location.pathname}#hr-dang-ky?token=${encodeURIComponent(result.token)}`
        setInviteLink(href)
        setSuccess(`Lời mời đã tạo cho ${result.email}. Gửi liên kết này để HR tạo tài khoản; liên kết hết hạn sau 7 ngày.`)
      }
      formElement.reset()
    } catch (failure) { setError(errorText(failure)) }
    finally { setSaving(false) }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(inviteLink)
      setSuccess('Đã sao chép liên kết mời HR.')
    } catch { setError('Không sao chép được. Hãy chọn và sao chép liên kết bên dưới.') }
  }

  return <>
    <button className="outline-button" type="button" onClick={() => dialog.current?.showModal()}>
      <Building2 size={18} aria-hidden="true" />Quản lý HR
    </button>
    <dialog className="company-members-dialog" ref={dialog} aria-labelledby="company-members-title" onCancel={(event) => { if (saving) event.preventDefault() }}>
      <header className="company-members-heading"><div><h2 id="company-members-title">HR cùng quản lý công ty</h2>
        <p>Mời HR vào cùng một công ty để dùng chung tin tuyển dụng và hồ sơ ứng viên.</p></div>
        <button className="icon-button" type="button" aria-label="Đóng quản lý HR" disabled={saving} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </header>
      {loading ? <p role="status">Đang tải công ty…</p> : company ? <>
        <label className="form-field">Công ty
          <select value={company.id} disabled={saving} onChange={(event) => { setSelectedId(event.target.value); setError(''); setSuccess(''); setInviteLink('') }}>
            {companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <section className="company-member-list" aria-labelledby="company-member-list-title">
          <h3 id="company-member-list-title">Thành viên HR <span>{members.length}</span></h3>
          {members.map((member) => <div className="company-member-row" key={member.id}>
            <span className="member-avatar" aria-hidden="true">{member.name.trim().split(/\s+/).slice(-2).map((part) => part[0]).join('').toUpperCase()}</span>
            <span className="member-details"><strong>{member.name}</strong><small>{member.email}</small></span>
            {member.isOwner && <span className="company-owner-badge">Chủ công ty</span>}
          </div>)}
        </section>
        <form className="company-invite-form" onSubmit={(event) => void invite(event)}>
          <label className="form-field">Email HR cần mời<input name="email" type="email" autoComplete="email" maxLength={254} placeholder="hr@congty.vn" required /></label>
          <button className="primary-button" type="submit" disabled={saving}><MailPlus size={17} aria-hidden="true" />{saving ? 'Đang gửi lời mời…' : 'Mời HR'}</button>
        </form>
        {inviteLink && <div className="invite-link-box"><label htmlFor="company-invite-link">Liên kết đăng ký HR</label>
          <div><input id="company-invite-link" readOnly value={inviteLink} /><button className="outline-button" type="button" onClick={() => void copyInvite()}><Copy size={16} aria-hidden="true" />Sao chép</button></div></div>}
        <p className="company-member-note"><ShieldCheck size={16} aria-hidden="true" />Chỉ HR có email khớp lời mời mới tham gia được. Mỗi HR đăng nhập bằng tài khoản riêng.</p>
      </> : !error && <p>Bạn cần đăng tin cho công ty trước khi mời thêm HR.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="company-member-success" role="status">{success}</p>}
    </dialog>
  </>
}
