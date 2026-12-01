import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BriefcaseBusiness, Building2, Globe, MapPin, Search, Users } from 'lucide-react'
import type { Account, PublicJob } from '../../shared/model'
import { jobHref, searchKey } from '../../shared/model'
import { TopBar } from '../../shared/TopBar'
import { ResponsivePhoto } from '../../shared/ResponsivePhoto'
import { companyKey, groupCompanies } from './companies'
import { CompanyLogo, useCompanyProfile } from '../../shared/CompanyLogo'
import { JobResults } from './JobResults'
import '../../styles/companies.css'

export function CompanyDetail({ account, jobs, companyName, onSignOut }: {
  account: Account | null
  jobs: PublicJob[]
  companyName: string
  onSignOut: () => void
}) {
  const [query, setQuery] = useState('')
  const main = useRef<HTMLElement>(null)
  const profile = useCompanyProfile(companyName)
  const company = useMemo(() => groupCompanies(jobs).find(({ name }) => companyKey(name) === companyKey(companyName)), [jobs, companyName])
  const search = searchKey(query.trim())
  const openJobs = company?.jobs.filter((job) => searchKey(`${job.title} ${job.department} ${job.location}`).includes(search)) ?? []

  useEffect(() => {
    setQuery('')
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [companyName])

  return <div className="app public-site company-detail">
    <TopBar account={account} onSignOut={onSignOut} />
    <main className="public-content" ref={main} tabIndex={-1}>
      <a className="job-back-link" href="#cong-ty"><ArrowLeft size={17} aria-hidden="true" />Về danh sách công ty</a>
      {company ? <>
        <header className="company-profile-header">
          <div className="company-cover"><ResponsivePhoto photo="jobs" /></div>
          <div className="company-profile">
          <CompanyLogo name={company.name} size="profile" />
          <div><h1>{company.name}</h1>
            <p className="company-profile-industry">{profile?.industry || 'Lĩnh vực chưa cập nhật'}</p>
            <ul className="company-profile-facts">
              <li><MapPin size={16} aria-hidden="true" />{company.locations.join(' · ')}</li>
              <li><BriefcaseBusiness size={16} aria-hidden="true" />{company.jobs.length} vị trí đang tuyển</li>
            </ul>
          </div>
          </div>
        </header>
        <div className="company-detail-columns">
        <div className="company-detail-main">
        <section className="panel company-about" aria-labelledby="company-about-heading">
          <h2 id="company-about-heading">Giới thiệu công ty</h2>
          <p>{profile?.description || 'Công ty chưa cập nhật nội dung giới thiệu. Bạn có thể xem các vị trí đang tuyển bên dưới.'}</p>
        </section>
        <section className="company-positions" aria-labelledby="company-positions-heading">
          <div className="companies-heading">
            <div><h2 id="company-positions-heading">Vị trí đang tuyển</h2>
              <p className="companies-count" aria-live="polite">{openJobs.length} vị trí{search ? ' phù hợp' : ''}</p></div>
            <label className="search-box company-search"><Search size={18} aria-hidden="true" />
              <input type="search" value={query} aria-label="Tìm vị trí trong công ty" placeholder="Tìm vị trí trong công ty"
                onChange={(event) => setQuery(event.target.value)} /></label>
          </div>
          {openJobs.length ? <JobResults jobs={openJobs} resetKey={`${companyName}:${query}`} showCompany={false}
            label={`Việc làm tại ${company.name}`} getHref={(job) => jobHref(job.id) + '?company=' + encodeURIComponent(company.name)} /> :
            <div className="panel empty-state"><h3>Không tìm thấy vị trí phù hợp</h3>
              <button className="outline-button" type="button" onClick={() => setQuery('')}>Xóa tìm kiếm</button></div>}
        </section>
        </div>
        <aside className="panel company-information" aria-labelledby="company-information-heading">
          <h2 id="company-information-heading">Thông tin công ty</h2>
          <dl>
            <div><dt><Building2 size={18} aria-hidden="true" />Lĩnh vực</dt><dd>{profile?.industry || 'Chưa cập nhật'}</dd></div>
            <div><dt><Users size={18} aria-hidden="true" />Quy mô</dt><dd>{profile?.size || 'Chưa cập nhật'}</dd></div>
            <div><dt><MapPin size={18} aria-hidden="true" />Địa chỉ</dt><dd>{profile?.address || 'Chưa cập nhật'}</dd></div>
            <div><dt><Globe size={18} aria-hidden="true" />Website</dt><dd>{profile?.website ? <a href={profile.website} target="_blank" rel="noopener noreferrer">{new URL(profile.website).hostname}</a> : 'Chưa cập nhật'}</dd></div>
          </dl>
        </aside>
        </div>
      </> : <div className="panel empty-state"><h1>Không tìm thấy công ty</h1>
        <p>Công ty này hiện chưa có tin tuyển dụng để hiển thị.</p></div>}
    </main>
    <footer className="public-footer"><strong>JD Match CV</strong></footer>
  </div>
}
