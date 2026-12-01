import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { PublicJob } from '../../shared/model'
import { JobCard } from './JobCard'
import { useCurrentDate } from '../../shared/useCurrentDate'
import '../../styles/pagination.css'

// Match the job-card grid: two columns on desktop, one on narrow screens.
export function useJobsPerPage() {
  const [singleColumn, setSingleColumn] = useState(() => window.matchMedia('(max-width: 730px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 730px)')
    const sync = () => setSingleColumn(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])
  return singleColumn ? 5 : 10
}

export function JobPagination({ page, totalPages, disabled = false, onChange }: {
  page: number; totalPages: number; disabled?: boolean; onChange: (page: number) => void
}) {
  const pages = [...new Set([1, page - 1, page, page + 1, totalPages])].filter((value) => value >= 1 && value <= totalPages).sort((a, b) => a - b)
  return totalPages > 1 && <nav className="job-pagination" aria-label="Phân trang việc làm">
    <button className="pagination-step" type="button" aria-label="Trang trước" disabled={disabled || page === 1} onClick={() => onChange(page - 1)}><ChevronLeft size={17} aria-hidden="true" /></button>
    {pages.map((value, index) => <span className="pagination-slot" key={value}>
      {index > 0 && value - pages[index - 1] > 1 && <span className="pagination-gap" aria-hidden="true">…</span>}
      <button type="button" aria-label={`Trang ${value}`} title={value === totalPages ? 'Trang cuối' : undefined}
        aria-current={value === page ? 'page' : undefined} disabled={disabled} onClick={() => onChange(value)}>{value}</button>
    </span>)}
    <button className="pagination-step" type="button" aria-label="Trang sau" disabled={disabled || page === totalPages} onClick={() => onChange(page + 1)}><ChevronRight size={17} aria-hidden="true" /></button>
  </nav>
}

export function JobResults({ jobs, resetKey, showCompany = true, getHref, label = 'Danh sách việc làm' }: {
  jobs: PublicJob[]
  resetKey: string
  showCompany?: boolean
  getHref?: (job: PublicJob) => string
  label?: string
}) {
  const pageSize = useJobsPerPage()
  const now = useCurrentDate()
  const key = resetKey + ':' + pageSize
  const [selection, setSelection] = useState({ key, page: 1 })
  useEffect(() => { setSelection({ key, page: 1 }) }, [key])
  const results = useRef<HTMLDivElement>(null)
  const totalPages = Math.max(1, Math.ceil(jobs.length / pageSize))
  const currentPage = Math.min(totalPages, selection.key === key ? selection.page : 1)
  const start = (currentPage - 1) * pageSize
  const pageJobs = jobs.slice(start, start + pageSize)

  function changePage(page: number) {
    setSelection({ key, page })
    results.current?.focus({ preventScroll: true })
    results.current?.scrollIntoView({ block: 'start' })
  }

  return <div className="job-results" ref={results} tabIndex={-1} role="region" aria-label={label}>
    <ul className="job-cards" aria-label={label}>
      {pageJobs.map((job) => <li key={job.id}><JobCard job={job} now={now} showCompany={showCompany} href={getHref?.(job)} /></li>)}
    </ul>
    <div className="job-pagination-footer">
      <p className="job-page-summary" aria-live="polite">Hiển thị {jobs.length ? start + 1 : 0}–{Math.min(start + pageSize, jobs.length)} / {jobs.length} việc làm</p>
      <JobPagination page={currentPage} totalPages={totalPages} onChange={changePage} />
    </div>
  </div>
}
