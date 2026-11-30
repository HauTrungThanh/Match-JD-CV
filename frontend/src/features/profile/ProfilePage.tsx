import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowLeft, BriefcaseBusiness, MapPin, Pencil, Sparkles, UserRound } from 'lucide-react'
import { api } from '../../shared/api'
import { errorText, jobHref } from '../../shared/model'
import type { Account, JobRecommendation, PersonalProfile } from '../../shared/model'
import { CompanyLogo } from '../../shared/CompanyLogo'
import { TopBar } from '../../shared/TopBar'
import { CvLibrary } from './CvLibrary'
import { ProfessionalProfileEditor } from './ProfessionalProfileEditor'
import { NotificationPreferences } from '../communication/NotificationInbox'
import '../../styles/profile.css'

export function ProfilePage({ account, onSignOut, onAccountUpdated }: {
  account: Account
  onSignOut: () => void
  onAccountUpdated: (account: Account) => void
}) {
  const [profile, setProfile] = useState<PersonalProfile | null>(null)
  const [recommendations, setRecommendations] = useState<JobRecommendation[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [editing, setEditing] = useState(false)
  const [professionalSaving, setProfessionalSaving] = useState(false)
  const [savingRecommendations, setSavingRecommendations] = useState(false)
  const [loadingRecommendations, setLoadingRecommendations] = useState(false)
  const [recommendationError, setRecommendationError] = useState('')
  const isCandidate = account.role === 'candidate'

  useEffect(() => {
    const controller = new AbortController()
    api.profile(controller.signal).then((data) => {
      if (!controller.signal.aborted) setProfile(data)
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(errorText(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [account.id])

  useEffect(() => {
    setRecommendationError('')
    setRecommendations([])
    if (!isCandidate || !profile?.recommendationsEnabled || !profile.cv) {
      setLoadingRecommendations(false)
      return
    }
    const controller = new AbortController()
    setLoadingRecommendations(true)
    api.recommendations(controller.signal).then((items) => {
      if (!controller.signal.aborted) setRecommendations(items)
    }).catch((failure) => {
      if (!controller.signal.aborted) setRecommendationError(errorText(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoadingRecommendations(false) })
    return () => controller.abort()
  }, [isCandidate, profile?.recommendationsEnabled, profile?.cv?.uploadedAt, profile?.desiredTitle])

  async function changeRecommendations(enabled: boolean) {
    if (!profile || saving || savingRecommendations) return
    setSavingRecommendations(true); setRecommendationError('')
    try {
      setProfile(await api.updateProfile({ name: profile.name, phone: profile.phone, positionTitle: profile.positionTitle,
        location: profile.location, desiredTitle: profile.desiredTitle, recommendationsEnabled: enabled }))
    } catch (failure) { setRecommendationError(errorText(failure)) }
    finally { setSavingRecommendations(false) }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || saving || savingRecommendations) return
    const form = new FormData(event.currentTarget)
    setSaving(true); setError(''); setSuccess('')
    try {
      const next = await api.updateProfile({
        name: String(form.get('name') ?? '').trim(),
        phone: String(form.get('phone') ?? '').trim(),
        positionTitle: String(form.get('positionTitle') ?? '').trim(),
        location: String(form.get('location') ?? '').trim(),
        desiredTitle: String(form.get('desiredTitle') ?? '').trim(),
        recommendationsEnabled: isCandidate && profile.recommendationsEnabled,
      })
      setProfile(next)
      onAccountUpdated({ id: next.id, name: next.name, email: next.email, role: next.role })
      setSuccess('Đã lưu hồ sơ cá nhân.')
    } catch (failure) { setError(errorText(failure)) }
    finally { setSaving(false) }
  }

  return <div className="app public-site profile-site">
    <TopBar account={account} onSignOut={onSignOut} />
    <main className="public-content profile-content">
      <a className="job-back-link" href={isCandidate ? '#viec-lam' : account.role === 'administrator' ? '#quan-tri' : '#hr'}><ArrowLeft size={17} aria-hidden="true" />
        {isCandidate ? 'Về việc làm' : account.role === 'administrator' ? 'Về vận hành hệ thống' : 'Về quản lý tuyển dụng'}</a>
      <header className="profile-page-heading">
        <span className="profile-heading-icon"><UserRound size={23} aria-hidden="true" /></span>
        <div><p className="eyebrow">Tài khoản {isCandidate ? 'ứng viên' : account.role === 'administrator' ? 'quản trị hệ thống' : 'nhà tuyển dụng'}</p>
          <h1>Hồ sơ cá nhân</h1>
          <p>{isCandidate ? 'Xem hồ sơ nghề nghiệp của bạn trước khi cập nhật thông tin.' : 'Thông tin tài khoản riêng, tách biệt với hồ sơ công ty.'}</p></div>
        {profile && <button className="outline-button profile-edit-button" type="button" disabled={saving || professionalSaving || savingRecommendations}
          onClick={() => { setEditing((current) => !current); setError(''); setSuccess('') }}>
          <Pencil size={16} aria-hidden="true" />{editing ? 'Xem hồ sơ' : 'Chỉnh sửa thông tin'}</button>}
      </header>
      {!loading && isCandidate && profile && <NotificationPreferences />}
      {editing && <p className="profile-management-note">Mỗi mục thông tin có nút lưu riêng. Quay về xem hồ sơ sẽ bỏ thay đổi chưa lưu. CV và gợi ý việc làm được quản lý riêng.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? <p role="status">Đang tải hồ sơ…</p> : profile && <div className={isCandidate ? 'profile-layout' : 'profile-view-layout'}>
        <div className="profile-main-column">
        {!editing ? <section className="panel profile-card profile-identity">
          <h2>{profile.name}</h2>
          <p>{isCandidate ? 'Nhà tuyển dụng phụ trách đơn chỉ xem thông tin nghề nghiệp bên dưới. CV đã nộp nằm trong phần quản lý ứng viên của từng tin tuyển dụng; thư viện CV và cài đặt chỉ bạn quản lý.' : profile.positionTitle || 'Thông tin tài khoản'}</p>
          {!isCandidate && <dl className="profile-facts">
            <div><dt>Email</dt><dd>{profile.email}</dd></div>
            <div><dt>Số điện thoại</dt><dd>{profile.phone || 'Chưa cập nhật'}</dd></div>
          </dl>}
        </section> : <form className="panel profile-card" onSubmit={(event) => void save(event)}>
          <div className="profile-card-heading"><div><h2>Thông tin cá nhân</h2><p>Email tài khoản không thể thay đổi tại đây.</p></div></div>
          <label className="form-field">Họ và tên
            <input name="name" defaultValue={profile.name} autoComplete="name" maxLength={90} required /></label>
          <label className="form-field">Email
            <input value={profile.email} readOnly aria-readonly="true" /></label>
          <label className="form-field">Số điện thoại
            <input name="phone" defaultValue={profile.phone} type="tel" autoComplete="tel" maxLength={30} placeholder="Ví dụ: 090 123 4567" /></label>
          {isCandidate ? <>
            <label className="form-field">Vị trí mong muốn
              <input name="desiredTitle" defaultValue={profile.desiredTitle} maxLength={100} placeholder="Ví dụ: Frontend Developer" /></label>
            <label className="form-field">Địa điểm mong muốn
              <input name="location" defaultValue={profile.location} maxLength={120} placeholder="Ví dụ: TP. Hồ Chí Minh hoặc làm từ xa" /></label>
          </> : account.role === 'recruiter' && <label className="form-field">Chức danh HR
            <input name="positionTitle" defaultValue={profile.positionTitle} maxLength={100} placeholder="Ví dụ: Talent Acquisition Specialist" /></label>}
          <div className="profile-form-actions">
            <button className="outline-button" type="button" disabled={saving || professionalSaving} onClick={() => setEditing(false)}>Hủy thay đổi chưa lưu</button>
            <button className="primary-button" type="submit" disabled={saving || savingRecommendations}>{saving ? 'Đang lưu…' : 'Lưu hồ sơ'}</button>
          </div>
          {success && <p className="profile-success" role="status">{success}</p>}
        </form>}
        {isCandidate && <ProfessionalProfileEditor key={editing ? 'edit' : 'view'} editing={editing} onSavingChange={setProfessionalSaving} />}
        </div>

        {isCandidate && <aside className="profile-side-column">
          {!editing && <section className="panel profile-card recommendation-card" aria-labelledby="recommendations-title" aria-busy={savingRecommendations || loadingRecommendations}>
            <div className="profile-card-heading"><span className="profile-section-icon"><Sparkles size={19} aria-hidden="true" /></span>
              <div><h2 id="recommendations-title">Việc làm gợi ý</h2><p>Tham khảo theo nội dung CV và JD công khai.</p></div></div>
            <label className="toggle-setting"><input type="checkbox" checked={profile.recommendationsEnabled}
              disabled={saving || savingRecommendations || (!profile.cv && !profile.recommendationsEnabled)}
              onChange={(event) => void changeRecommendations(event.target.checked)} />
              <span>{savingRecommendations ? 'Đang lưu…' : 'Gợi ý việc làm theo CV'}</span></label>
            <p className="profile-file-help">Tắt mặc định. Chỉ dùng CV để gợi ý khi bạn bật; thiết lập này lưu độc lập với thông tin cá nhân.</p>
            {recommendationError && <p className="form-error" role="alert">{recommendationError}</p>}
            {!profile.cv ? <p className="cv-empty">Tải CV lên và chọn bản mặc định để bật gợi ý việc làm.</p> :
              !profile.recommendationsEnabled ? <p className="cv-empty">Bật gợi ý để xem công việc liên quan đến CV mặc định của bạn.</p> :
              loadingRecommendations ? <p role="status">Đang tìm việc làm liên quan…</p> :
              !recommendationError && (recommendations.length ? <ul className="recommendation-list">{recommendations.map(({ job, score, matchedTerms }) => <li key={job.id}>
              <CompanyLogo name={job.company ?? ''} size="job" />
              <div className="recommendation-copy"><a href={jobHref(job.id)}><strong>{job.title}</strong></a>
                <span><BriefcaseBusiness size={14} aria-hidden="true" />{job.company ?? 'Nhà tuyển dụng'}
                  <MapPin size={14} aria-hidden="true" />{job.location}</span>
                {matchedTerms.length > 0 && <small>Kỹ năng trùng khớp: {matchedTerms.join(', ')}</small>}
              </div><span className="recommendation-score">{score}%</span>
            </li>)}</ul> : <p className="cv-empty">Chưa tìm thấy vị trí có từ khóa phù hợp trong CV.</p>)}
          </section>}
          <CvLibrary onChanged={async () => { setProfile(await api.profile()) }} />
        </aside>}
      </div>}
    </main>
  </div>
}
