import { useEffect, useRef, useState } from 'react'
import { ImagePlus, Upload, X } from 'lucide-react'
import { CompanyLogo, useCompanies } from '../../shared/CompanyLogo'
import { errorText } from '../../shared/model'
import type { CompanyProfile, Job } from '../../shared/model'
import { adminApi } from './adminApi'
import '../../styles/company-logo-manager.css'

async function prepareLogo(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) {
    throw new Error('Chọn ảnh PNG, JPG hoặc WebP, tối đa 5 MB.')
  }
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('Không đọc được ảnh. Hãy chọn một ảnh PNG, JPG hoặc WebP khác.') }
  try {
    if (Math.max(bitmap.width, bitmap.height) < 128) throw new Error('Ảnh quá nhỏ. Chọn logo có cạnh dài từ 128 px trở lên.')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 512
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Trình duyệt chưa hỗ trợ xử lý ảnh. Vui lòng thử trình duyệt khác.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, 512, 512)
    const scale = Math.min(448 / bitmap.width, 448 / bitmap.height)
    const width = bitmap.width * scale, height = bitmap.height * scale
    context.drawImage(bitmap, (512 - width) / 2, (512 - height) / 2, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob || blob.size > 1024 * 1024) throw new Error('Không chuẩn bị được logo. Hãy chọn ảnh đơn giản hơn và thử lại.')
    return blob
  } finally { bitmap.close() }
}

export function CompanyLogoManager({ jobs }: { jobs: Job[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const { updateCompany } = useCompanies()
  const [companies, setCompanies] = useState<CompanyProfile[]>([])
  const [companyId, setCompanyId] = useState('')
  const [file, setFile] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const jobsKey = jobs.map((job) => job.id + ':' + job.company).join('|')
  const company = companies.find((entry) => entry.id === companyId) ?? companies[0]
  const busy = saving || processing

  useEffect(() => {
    const abort = new AbortController()
    setLoading(true)
    adminApi.companies(abort.signal).then((items) => { if (!abort.signal.aborted) { setCompanies(items); setError('') } })
      .catch((failure) => { if (!abort.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => abort.abort()
  }, [jobsKey])

  useEffect(() => {
    if (!file) { setPreview(undefined); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  function clearFile() {
    setFile(null)
    if (fileInput.current) fileInput.current.value = ''
  }

  async function selectFile(source: File | undefined) {
    if (!source) return
    setError(''); setSuccess(''); setProcessing(true)
    try { setFile(await prepareLogo(source)) } catch (failure) { clearFile(); setError(errorText(failure)) }
    finally { setProcessing(false) }
  }

  async function save() {
    if (!file || !company) return
    setSaving(true); setError(''); setSuccess('')
    try {
      const next = await adminApi.uploadCompanyLogo(company.id, file)
      updateCompany(next)
      setCompanies((current) => current.map((entry) => entry.id === next.id ? { ...entry, ...next } : entry))
      clearFile()
      setSuccess('Đã cập nhật logo cho ' + next.name + '.')
    } catch (failure) { setError(errorText(failure)) }
    finally { setSaving(false) }
  }

  return <>
    <button className="outline-button" type="button" onClick={() => dialog.current?.showModal()}>
      <ImagePlus size={18} aria-hidden="true" />Logo công ty
    </button>
    <dialog className="company-logo-dialog" ref={dialog} aria-labelledby="company-logo-title" onCancel={(event) => { if (busy) event.preventDefault() }}>
      <header className="company-logo-dialog-heading"><div><h2 id="company-logo-title">Logo công ty</h2>
        <p>Logo hiển thị trên trang công ty và các tin tuyển dụng.</p></div>
        <button className="icon-button" aria-label="Đóng cửa sổ logo" type="button" disabled={busy} onClick={() => dialog.current?.close()}><X size={20} aria-hidden="true" /></button>
      </header>
      {loading ? <p role="status">Đang tải công ty…</p> : company ? <>
        <label className="form-field">Công ty bạn quản lý
          <select value={company.id} disabled={busy} onChange={(event) => { setCompanyId(event.target.value); clearFile(); setError(''); setSuccess('') }}>
            {companies.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>
        <div className="company-logo-preview"><CompanyLogo name={company.name} size="editor" previewUrl={preview} />
          <p>{processing ? 'Đang chuẩn bị ảnh…' : file ? 'Bản xem trước logo mới' : company.name}</p></div>
        <label className="logo-upload-picker"><Upload size={18} aria-hidden="true" />{file ? 'Chọn ảnh khác' : 'Chọn ảnh logo'}
          <input ref={fileInput} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
            aria-label="Chọn ảnh logo công ty" aria-describedby="logo-file-help" onChange={(event) => void selectFile(event.target.files?.[0])} />
        </label>
        <p className="logo-file-help" id="logo-file-help">PNG, JPG hoặc WebP, tối đa 5 MB. Logo được căn giữa trong ảnh vuông; giữ nguyên tỉ lệ.</p>
        <div className="company-logo-dialog-actions">
          <button className="outline-button" type="button" disabled={busy || !file} onClick={() => { clearFile(); setError('') }}>Bỏ thay đổi</button>
          <button className="primary-button" type="button" disabled={busy || !file} onClick={() => void save()}>{saving ? 'Đang lưu…' : 'Lưu logo'}</button>
        </div>
      </> : !error && <p>Bạn cần đăng tin cho công ty trước khi tải logo.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {success && <p className="logo-save-success" role="status">{success}</p>}
    </dialog>
  </>
}
