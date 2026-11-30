import { useEffect, useState } from 'react'
import { ArrowLeft, UserRound } from 'lucide-react'
import type { Account, ApplicantProfile } from '../../shared/model'
import { errorText } from '../../shared/model'
import { TopBar } from '../../shared/TopBar'
import { ProfessionalProfileView } from '../profile/ProfessionalProfileView'
import { adminApi } from './adminApi'
import '../../styles/profile.css'

export function ApplicantProfilePage({ applicationId, account, onSignOut }: {
  applicationId: string; account: Account; onSignOut: () => void
}) {
  const [data, setData] = useState<ApplicantProfile | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    adminApi.applicantProfile(applicationId, controller.signal).then((value) => {
      if (!controller.signal.aborted) setData(value)
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
    return () => controller.abort()
  }, [applicationId])
  return <div className="app public-site profile-site">
    <TopBar account={account} onSignOut={onSignOut} />
    <main className="public-content profile-content">
      <a className="job-back-link" href="#hr"><ArrowLeft size={17} aria-hidden="true" />Về quản lý tuyển dụng</a>
      <header className="profile-page-heading">
        <span className="profile-heading-icon"><UserRound size={23} aria-hidden="true" /></span>
        <div><h1>Hồ sơ ứng viên</h1><p>Chế độ xem dành cho nhà tuyển dụng phụ trách đơn.</p></div>
      </header>
      {error ? <p className="form-error" role="alert">{error}</p> : !data ? <p role="status">Đang tải hồ sơ…</p> : <>
        <section className="panel profile-card profile-identity"><h2>{data.candidateName}</h2>
          <p>Hồ sơ nghề nghiệp hiện tại do ứng viên tự khai; có thể khác với thời điểm nộp đơn.</p>
        </section>
        <section className="panel profile-card professional-profile-editor"><h2>Hồ sơ nghề nghiệp</h2>
          <ProfessionalProfileView profile={data.profile} />
        </section>
      </>}
    </main>
  </div>
}
