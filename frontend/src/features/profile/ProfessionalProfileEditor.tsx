import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { api } from '../../shared/api'
import { errorText } from '../../shared/model'
import type { ProfessionalProfile, ProfessionalProfileResponse } from '../../shared/model'
import { ProfessionalProfileView } from './ProfessionalProfileView'

const emptyProfile: ProfessionalProfile = {
  skills: [], experience: [], education: [], certifications: [], projects: [], languages: [],
  preferences: { titles: [], locations: [], workModes: [] },
}
const lines = (value: string) => value.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean)
type RowKey = 'experience' | 'education' | 'projects' | 'languages'
type ProfileRow = ProfessionalProfile['experience'][number] | ProfessionalProfile['education'][number] |
  ProfessionalProfile['projects'][number] | ProfessionalProfile['languages'][number]

export function ProfessionalProfileEditor({ editing = false, onSavingChange }: {
  editing?: boolean; onSavingChange?: (saving: boolean) => void
}) {
  const [profile, setProfile] = useState<ProfessionalProfile>(emptyProfile)
  const [revision, setRevision] = useState(0)
  const [skillsText, setSkillsText] = useState('')
  const [certificationsText, setCertificationsText] = useState('')
  const [titlesText, setTitlesText] = useState('')
  const [locationsText, setLocationsText] = useState('')
  const [workModesText, setWorkModesText] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  function receive(value: ProfessionalProfileResponse) {
    setProfile(value.profile)
    setLoaded(true)
    setRevision(value.revision)
    setSkillsText(value.profile.skills.join('\n'))
    setCertificationsText(value.profile.certifications.join('\n'))
    setTitlesText(value.profile.preferences.titles.join('\n'))
    setLocationsText(value.profile.preferences.locations.join('\n'))
    setWorkModesText(value.profile.preferences.workModes.join('\n'))
  }

  useEffect(() => {
    const controller = new AbortController()
    api.professionalProfile(controller.signal).then((value) => { if (!controller.signal.aborted) receive(value) })
      .catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  function updateRows(key: RowKey, index: number, field: string, value: string) {
    setProfile((current) => {
      const rows = current[key] as ProfileRow[]
      const next = rows.map((row, rowIndex) => rowIndex === index ? { ...row, [field]: value } : row)
      return { ...current, [key]: next }
    })
  }

  function addRow(key: RowKey) {
    setProfile((current) => ({ ...current, [key]: [...current[key],
      key === 'experience' ? { title: '', company: '', startDate: '', endDate: '', description: '' } :
      key === 'education' ? { institution: '', degree: '', field: '', graduationYear: '' } :
      key === 'projects' ? { name: '', description: '' } : { name: '', proficiency: '' }] }))
  }

  function removeRow(key: RowKey, index: number) {
    setProfile((current) => ({ ...current, [key]: current[key].filter((_, rowIndex) => rowIndex !== index) }))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(''); setSuccess(''); setSaving(true); onSavingChange?.(true)
    const next: ProfessionalProfile = {
      ...profile, skills: lines(skillsText), certifications: lines(certificationsText),
      preferences: { titles: lines(titlesText), locations: lines(locationsText), workModes: lines(workModesText) },
    }
    try {
      const saved = await api.saveProfessionalProfile(revision, next)
      receive(saved); setSuccess('Đã lưu hồ sơ nghề nghiệp. CV gốc không thay đổi.')
    } catch (failure) { setError(errorText(failure)) }
    finally { setSaving(false); onSavingChange?.(false) }
  }

  if (!editing) return <section className="panel profile-card professional-profile-editor" aria-busy={loading}>
    <header className="profile-card-heading"><div><h2>Hồ sơ nghề nghiệp</h2>
      <p>Thông tin tự khai hiện tại. HR phụ trách đơn ứng tuyển của bạn được xem phần này.</p></div></header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Đang tải hồ sơ nghề nghiệp…</p> : loaded && <ProfessionalProfileView profile={profile} />}
  </section>

  return <form className="panel profile-card professional-profile-editor" onSubmit={(event) => void save(event)} aria-busy={loading || saving}>
    <header className="profile-card-heading"><div><h2>Hồ sơ nghề nghiệp</h2>
      <p>Thông tin tự khai được HR phụ trách đơn xem. Lưu phần này không sửa CV gốc.</p></div></header>
    {error && <p className="form-error" role="alert">{error}</p>}
    {loading ? <p role="status">Đang tải hồ sơ nghề nghiệp…</p> : !loaded ? <p>Tải lại trang để đọc hồ sơ trước khi chỉnh sửa.</p> : <fieldset className="professional-profile-fields" disabled={saving}>
      <label className="form-field">Kỹ năng
        <textarea rows={4} maxLength={3400} value={skillsText} onChange={(event) => setSkillsText(event.target.value)} placeholder="Một kỹ năng mỗi dòng" />
        <small>Tối đa 40 kỹ năng, mỗi mục tối đa 80 ký tự.</small></label>

      <fieldset className="professional-profile-group"><legend>Kinh nghiệm làm việc</legend>
        {profile.experience.map((row, index) => <div className="professional-profile-row" key={`experience-${index}`}>
          <label className="form-field">Chức danh<input maxLength={120} value={row.title} onChange={(event) => updateRows('experience', index, 'title', event.target.value)} /></label>
          <label className="form-field">Công ty<input maxLength={160} value={row.company} onChange={(event) => updateRows('experience', index, 'company', event.target.value)} /></label>
          <label className="form-field">Bắt đầu<input type="month" value={row.startDate} onChange={(event) => updateRows('experience', index, 'startDate', event.target.value)} /></label>
          <label className="form-field">Kết thúc<input type="month" value={row.endDate} onChange={(event) => updateRows('experience', index, 'endDate', event.target.value)} /></label>
          <label className="form-field professional-profile-wide">Mô tả<textarea rows={3} maxLength={1500} value={row.description} onChange={(event) => updateRows('experience', index, 'description', event.target.value)} /></label>
          <button type="button" className="text-button professional-remove" onClick={() => removeRow('experience', index)}><Trash2 size={15} aria-hidden="true" />Xóa kinh nghiệm {index + 1}</button>
        </div>)}
        {profile.experience.length < 20 && <button type="button" className="outline-button professional-add" onClick={() => addRow('experience')}><Plus size={16} aria-hidden="true" />Thêm kinh nghiệm</button>}
      </fieldset>

      <fieldset className="professional-profile-group"><legend>Học vấn</legend>
        {profile.education.map((row, index) => <div className="professional-profile-row" key={`education-${index}`}>
          <label className="form-field">Trường<input maxLength={160} value={row.institution} onChange={(event) => updateRows('education', index, 'institution', event.target.value)} /></label>
          <label className="form-field">Bằng cấp<input maxLength={120} value={row.degree} onChange={(event) => updateRows('education', index, 'degree', event.target.value)} /></label>
          <label className="form-field">Chuyên ngành<input maxLength={120} value={row.field} onChange={(event) => updateRows('education', index, 'field', event.target.value)} /></label>
          <label className="form-field">Năm tốt nghiệp<input inputMode="numeric" maxLength={4} value={row.graduationYear} onChange={(event) => updateRows('education', index, 'graduationYear', event.target.value)} /></label>
          <button type="button" className="text-button professional-remove" onClick={() => removeRow('education', index)}><Trash2 size={15} aria-hidden="true" />Xóa học vấn {index + 1}</button>
        </div>)}
        {profile.education.length < 20 && <button type="button" className="outline-button professional-add" onClick={() => addRow('education')}><Plus size={16} aria-hidden="true" />Thêm học vấn</button>}
      </fieldset>

      <label className="form-field">Chứng chỉ<textarea rows={3} maxLength={4800} value={certificationsText} onChange={(event) => setCertificationsText(event.target.value)} placeholder="Một chứng chỉ mỗi dòng" /></label>

      <fieldset className="professional-profile-group"><legend>Dự án</legend>
        {profile.projects.map((row, index) => <div className="professional-profile-row" key={`project-${index}`}>
          <label className="form-field professional-profile-wide">Tên dự án<input maxLength={140} value={row.name} onChange={(event) => updateRows('projects', index, 'name', event.target.value)} /></label>
          <label className="form-field professional-profile-wide">Mô tả<textarea rows={3} maxLength={1500} value={row.description} onChange={(event) => updateRows('projects', index, 'description', event.target.value)} /></label>
          <button type="button" className="text-button professional-remove" onClick={() => removeRow('projects', index)}><Trash2 size={15} aria-hidden="true" />Xóa dự án {index + 1}</button>
        </div>)}
        {profile.projects.length < 20 && <button type="button" className="outline-button professional-add" onClick={() => addRow('projects')}><Plus size={16} aria-hidden="true" />Thêm dự án</button>}
      </fieldset>

      <fieldset className="professional-profile-group"><legend>Ngoại ngữ</legend>
        {profile.languages.map((row, index) => <div className="professional-profile-row" key={`language-${index}`}>
          <label className="form-field">Ngôn ngữ<input maxLength={80} value={row.name} onChange={(event) => updateRows('languages', index, 'name', event.target.value)} /></label>
          <label className="form-field">Trình độ<input maxLength={80} value={row.proficiency} onChange={(event) => updateRows('languages', index, 'proficiency', event.target.value)} /></label>
          <button type="button" className="text-button professional-remove" onClick={() => removeRow('languages', index)}><Trash2 size={15} aria-hidden="true" />Xóa ngôn ngữ {index + 1}</button>
        </div>)}
        {profile.languages.length < 15 && <button type="button" className="outline-button professional-add" onClick={() => addRow('languages')}><Plus size={16} aria-hidden="true" />Thêm ngôn ngữ</button>}
      </fieldset>

      <fieldset className="professional-profile-group professional-preferences"><legend>Ưu tiên tìm việc (tùy chọn)</legend>
        <label className="form-field">Vị trí mong muốn<textarea rows={2} maxLength={1800} value={titlesText} onChange={(event) => setTitlesText(event.target.value)} placeholder="Một vị trí mỗi dòng" /></label>
        <label className="form-field">Địa điểm mong muốn<textarea rows={2} maxLength={1800} value={locationsText} onChange={(event) => setLocationsText(event.target.value)} placeholder="Một địa điểm mỗi dòng" /></label>
        <label className="form-field">Hình thức làm việc<textarea rows={2} maxLength={500} value={workModesText} onChange={(event) => setWorkModesText(event.target.value)} placeholder="Ví dụ: Tại văn phòng, hybrid, từ xa" /></label>
      </fieldset>
      <div className="profile-form-actions"><button className="primary-button" type="submit" disabled={saving || loading}>{saving ? 'Đang lưu…' : 'Lưu hồ sơ nghề nghiệp'}</button></div>
      {success && <p className="profile-success" role="status">{success}</p>}
    </fieldset>}
  </form>
}
