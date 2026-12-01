import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Building2, ExternalLink, X } from 'lucide-react'
import { companyHref, errorText } from '../../shared/model'
import type { CompanyProfile } from '../../shared/model'
import { CompanyLogo, useCompanies } from '../../shared/CompanyLogo'
import { adminApi } from './adminApi'
import '../../styles/company-profile-manager.css'

export function CompanyProfileManager() {
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController | null>(null)
  const { updateCompany } = useCompanies()
  const [companies, setCompanies] = useState<CompanyProfile[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [opening, setOpening] = useState(0)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const company = companies.find((entry) => entry.id === selectedId) ?? companies[0]

  useEffect(() => () => request.current?.abort(), [])

  async function open() {
    dialog.current?.showModal()
    request.current?.abort()
    const abort = new AbortController()
    request.current = abort
    setLoading(true); setError(''); setSuccess(''); setOpening((value) => value + 1)
    try {
      const items = await adminApi.companies(abort.signal)
      if (!abort.signal.aborted) setCompanies(items)
    } catch (failure) { if (!abort.signal.aborted) setError(errorText(failure)) }
    finally { if (!abort.signal.aborted) setLoading(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!company) return
    const form = new FormData(event.currentTarget)
    const get = (name: string) => String(form.get(name) ?? '').trim()
    setSaving(true); setError(''); setSuccess('')
    try {
      const next = await adminApi.updateCompany(company.id, company.profileVersion, {
        industry: get('industry'), description: get('description'), size: get('size'), address: get('address'), website: get('website'),
      })
      updateCompany(next)
      setCompanies((current) => current.map((entry) => entry.id === next.id ? { ...entry, ...next } : entry))
      setSuccess('Đã lưu thông tin công ty. Người xem có thể đọc trên trang công ty.')
    } catch (failure) { setError(errorText(failure)) }
    finally { setSaving(false) }
  }

  return <>
    <button className="outline-button" type="button" onClick={() => void open()}><Building2 size={18} aria-hidden="true" />Thông tin công ty</button>
    <dialog className="company-profile-dialog" ref={dialog} aria-labelledby="company-profile-title"
      onCancel={(event) => { if (saving) event.preventDefault() }}>
      <header className="company-profile-dialog-heading">
        <div><h2 id="company-profile-title">Thông tin công ty</h2><p>Giới thiệu doanh nghiệp để ứng viên tìm hiểu trước khi ứng tuyển.</p></div>
        <button className="icon-button" type="button" aria-label="Đóng thông tin công ty" disabled={saving} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </header>
      {loading ? <p role="status">Đang tải thông tin công ty…</p> : company ? <>
        <label className="form-field">Công ty bạn quản lý
          <select value={company.id} disabled={saving} onChange={(event) => { setSelectedId(event.target.value); setError(''); setSuccess('') }}>
            {companies.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <div className="company-editor-identity"><CompanyLogo name={company.name} size="job" /><div><strong>{company.name}</strong>
          <a href={companyHref(company.name)} onClick={() => dialog.current?.close()}>Xem trang công ty <ExternalLink size={14} aria-hidden="true" /></a></div></div>
        <form className="company-profile-form" key={`${opening}:${company.id}:${company.profileVersion}`} onSubmit={(event) => void save(event)}>
          <fieldset disabled={saving}>
            <label className="form-field">Lĩnh vực hoạt động
              <input name="industry" defaultValue={company.industry} maxLength={120} placeholder="Ví dụ: Công nghệ thông tin & Phát triển phần mềm" />
            </label>
            <label className="form-field">Giới thiệu công ty
              <textarea name="description" defaultValue={company.description} rows={7} maxLength={5000}
                placeholder="Doanh nghiệp làm gì, sản phẩm hoặc dịch vụ chính, văn hóa và môi trường làm việc…" />
            </label>
            <label className="form-field">Quy mô nhân sự
              <input name="size" defaultValue={company.size} maxLength={80} placeholder="Ví dụ: 51–150 nhân viên" />
            </label>
            <label className="form-field">Địa chỉ công ty
              <input name="address" defaultValue={company.address} maxLength={260} placeholder="Địa chỉ văn phòng hoặc trụ sở chính" />
            </label>
            <label className="form-field">Website
              <input name="website" type="url" pattern="https://.*" defaultValue={company.website} maxLength={2048} placeholder="https://congty.vn" />
            </label>
          </fieldset>
          <p className="company-editor-help">Thông tin này được hiển thị công khai. Bạn có thể để trống những mục chưa muốn công bố.</p>
          <div className="company-profile-form-actions"><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu thông tin'}</button></div>
        </form>
      </> : !error && <p>Bạn cần đăng tin cho công ty trước khi cập nhật thông tin.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="company-editor-success" role="status">{success}</p>}
    </dialog>
  </>
}
