import { ChevronRight, MapPin, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Account, PublicJob } from '../../shared/model'
import { companyHref, searchKey } from '../../shared/model'
import { TopBar } from '../../shared/TopBar'
import { ResponsivePhoto } from '../../shared/ResponsivePhoto'
import { groupCompanies } from './companies'
import { CompanyLogo, companyNameKey, useCompanies } from '../../shared/CompanyLogo'
import '../../styles/companies.css'

export function CompanyDirectory({ account, jobs, onSignOut }: {
  account: Account | null
  jobs: PublicJob[]
  onSignOut: () => void
}) {
  const [query, setQuery] = useState('')
  const { companies: profiles } = useCompanies()
  const companies = useMemo(() => groupCompanies(jobs), [jobs])
  const profileByName = new Map(profiles.map((profile) => [companyNameKey(profile.name), profile]))
  const filteredCompanies = companies.filter(({ name }) =>
    searchKey(`${name} ${profileByName.get(companyNameKey(name))?.industry ?? ''}`).includes(searchKey(query.trim())))

  useEffect(() => { window.scrollTo(0, 0) }, [])

  return <div className="app public-site company-directory">
    <TopBar account={account} onSignOut={onSignOut} />
    <section className="jobs-hero companies-hero" aria-labelledby="companies-hero-title">
      <div className="hero-copy">
        <h1 id="companies-hero-title">Khám phá công ty</h1>
        <p>Tìm hiểu doanh nghiệp và môi trường làm việc trước khi chọn cơ hội tiếp theo.</p>
        <label className="search-box"><Search size={18} aria-hidden="true" />
          <input type="search" value={query} aria-label="Tìm công ty" placeholder="Tên công ty hoặc lĩnh vực" onChange={(event) => setQuery(event.target.value)} /></label>
      </div>
      <div className="hero-media"><ResponsivePhoto photo="companies" className="hero-photo"
        sizes="(max-width: 730px) 100vw, 45vw" alt="Đội ngũ cùng trao đổi trong không gian văn phòng" /></div>
    </section>
    <main className="public-content companies-content">
      <header className="catalogue-heading">
        <div><h2>Công ty đang tuyển dụng</h2><p aria-live="polite">{filteredCompanies.length} công ty{query.trim() ? ' phù hợp' : ''}</p></div>
      </header>
      <ul className="company-grid" aria-label="Danh sách công ty">
        {filteredCompanies.map(({ name, jobs: openJobs, locations }) => {
          const profile = profileByName.get(companyNameKey(name))
          return <li key={name}><a className="company-card" href={companyHref(name)}>
            <CompanyLogo name={name} />
            <div className="company-card-copy"><h2>{name}</h2>
              <p className="company-card-industry">{profile?.industry || 'Lĩnh vực chưa cập nhật'}</p>
              <p className="company-card-location"><MapPin size={14} aria-hidden="true" />{locations.join(' · ')}</p>
              <span className="company-openings">{openJobs.length} vị trí đang tuyển</span></div>
            <ChevronRight className="company-card-arrow" size={18} aria-hidden="true" />
          </a></li>
        })}
      </ul>
      {!filteredCompanies.length && <div className="panel empty-state" role="status">
        <h2>{query.trim() ? 'Không tìm thấy công ty phù hợp' : 'Chưa có công ty đang tuyển'}</h2>
        {query.trim() && <button className="outline-button" type="button" onClick={() => setQuery('')}>Xóa tìm kiếm</button>}
      </div>}
    </main>
    <footer className="public-footer"><strong>JD Match CV</strong></footer>
  </div>
}
