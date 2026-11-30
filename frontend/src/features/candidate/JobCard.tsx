import { ChevronRight, Clock3, MapPin } from 'lucide-react'
import { formatPublishedTime, formatVietnamDate, toIsoDateTime } from '../../../../shared/job-dates.mjs'
import { jobHref } from '../../shared/model'
import type { PublicJob } from '../../shared/model'
import { CompanyLogo } from '../../shared/CompanyLogo'
import '../../styles/candidate.css'

export function JobCard({ job, now, showCompany = true, href = jobHref(job.id) }: {
  job: PublicJob
  now?: string
  showCompany?: boolean
  href?: string
}) {
  return <a className="job-card" href={href}>
    <CompanyLogo name={job.company ?? 'Công ty'} size="job" />
    <div className="job-card-body">
      <h3>{job.title}</h3>
      {showCompany && <p>{job.company ?? 'Chưa ghi tên công ty'}</p>}
      <ul className="job-card-tags">
        <li><MapPin size={15} aria-hidden="true" />{job.location}</li>
        {job.experience && <li>Kinh nghiệm: {job.experience.trim() === 'Không yêu cầu kinh nghiệm' ? 'Không yêu cầu' : job.experience}</li>}
        {job.employmentType && <li>{job.employmentType}</li>}
        {job.workMode && <li>{job.workMode}</li>}
      </ul>
    </div>
    <div className="job-card-footer">
      <strong className="job-salary">{job.salary ?? 'Lương chưa công bố'}</strong>
      <time className="job-published-time" dateTime={toIsoDateTime(job.publishedAt) ?? undefined}
        title={`Ngày đăng tin: ${formatVietnamDate(job.publishedAt)}`}>
        <Clock3 size={14} aria-hidden="true" />{formatPublishedTime(job.publishedAt, now)}
      </time>
    </div>
    <ChevronRight className="job-card-arrow" size={18} aria-hidden="true" />
  </a>
}
