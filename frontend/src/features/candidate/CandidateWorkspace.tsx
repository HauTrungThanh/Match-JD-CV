import { useEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import { documentAccept, isDocumentName } from '../../shared/document-files'
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronRight, Clock3, FileText, MapPin, Search, Upload } from 'lucide-react'
import { formatVietnamDate, toIsoDateTime } from '../../../../shared/job-dates.mjs'
import { applicationAvailabilityMessage, jobApplicationAvailability } from '../../../../shared/job-eligibility.mjs'
import { useCurrentDate } from '../../shared/useCurrentDate'
import { companyHref, errorText, jobHref } from '../../shared/model'
import type { Account, Application, CvSelection, SavedCv, PublicJob } from '../../shared/model'
import { api } from '../../shared/api'
import { TopBar } from '../../shared/TopBar'
import { ResponsivePhoto } from '../../shared/ResponsivePhoto'
import { ApplicationStatusStepper } from '../../shared/ApplicationStatusStepper'
import { JobCatalogue } from './JobCatalogue'
import { ApplicationConversation } from '../communication/ApplicationConversation'
import { NotificationInbox } from '../communication/NotificationInbox'
import { CompanyLogo, useCompanyProfile } from '../../shared/CompanyLogo'
import { emptyJobFilters, readJobFilters } from './JobFilters'
import '../../styles/candidate.css'

export type CandidatePage = 'jobs' | 'detail' | 'applications'

function JobDetail({ job, account, application, onApply, onSignIn, onViewApplications }: {
  job: PublicJob
  account: Account | null
  application?: Application
  onApply: (jobId: string, file: File | CvSelection) => Promise<void>
  onSignIn: (jobId: string) => void
  onViewApplications: () => void
}) {
  const [error, setError] = useState('')
  const [applying, setApplying] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [savedCvs, setSavedCvs] = useState<SavedCv[]>([])
  const [selectedCvId, setSelectedCvId] = useState('')
  const cvChoiceTouched = useRef(false)
  useEffect(() => {
    if (account?.role !== 'candidate') return
    const controller = new AbortController()
    api.cvs(controller.signal).then((items) => {
      if (controller.signal.aborted) return
      setSavedCvs(items)
      if (!cvChoiceTouched.current) setSelectedCvId(items.find((cv) => cv.isDefault)?.id ?? '')
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
    return () => controller.abort()
  }, [account?.id])
  const company = useCompanyProfile(job.company ?? '')
  const now = useCurrentDate()
  // Keep a server rejection (including an invalid raw date hidden by the ISO projection).
  // Recompute open snapshots so a tab left open across Vietnam midnight closes as well.
  const availability = job.applicationAvailability?.accepting === false
    ? job.applicationAvailability : jobApplicationAvailability(job, now)

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (account?.role !== 'candidate') return
    const current = job.applicationAvailability?.accepting === false
      ? job.applicationAvailability : jobApplicationAvailability(job)
    if (!current.accepting) { setError(applicationAvailabilityMessage(current)); return }
    const saved = savedCvs.find((cv) => cv.id === selectedCvId)
    const file = new FormData(event.currentTarget).get('cv')
    if (!saved && (!(file instanceof File) || !isDocumentName(file.name) || file.size === 0 || file.size > 3 * 1024 * 1024)) {
      setError('Chọn một tệp PDF hoặc DOCX có nội dung, tối đa 3 MB.')
      return
    }
    setError('')
    setApplying(true)
    try {
      await onApply(job.id, saved ? { cvId: saved.id, cvVersionId: saved.currentVersionId } : file as File)
      onViewApplications()
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setApplying(false)
    }
  }

  return <div className="job-detail-page">
    <header className="panel job-detail-heading">
      <CompanyLogo name={job.company ?? 'Công ty'} size="profile" />
      <div className="job-detail-identity">
      <h1>{job.title}</h1>
      <div className="job-company-dates">
        <p>{job.company ?? 'Chưa ghi tên công ty'}</p>
        <p className="job-deadline"><CalendarDays size={17} aria-hidden="true" />
          <span>Hạn nộp hồ sơ: <time dateTime={toIsoDateTime(job.applicationDeadline) ?? undefined}>{formatVietnamDate(job.applicationDeadline)}</time></span>
        </p>
      </div>
      </div>
      <dl className="job-overview-facts">
        <div><dt>Mức lương</dt><dd className="job-salary">{job.salary ?? 'Chưa công bố'}</dd></div>
        <div><dt>Địa điểm</dt><dd>{job.location}</dd></div>
        {job.experience && <div><dt>Kinh nghiệm</dt><dd>{job.experience}</dd></div>}
      </dl>
    </header>
    {(job.schedule || job.address) && (
      <section className="job-logistics" aria-label="Thời gian và địa điểm làm việc">
        {job.schedule && <div>
          <Clock3 size={21} aria-hidden="true" />
          <div>
            <h2>Thời gian làm việc</h2>
            <p>{job.schedule.days} · <time>{job.schedule.start}</time> – <time>{job.schedule.end}</time>
              {job.schedule.end < job.schedule.start && ' (hôm sau)'}</p>
          </div>
        </div>}
        {job.address && <div>
          <MapPin size={21} aria-hidden="true" />
          <div><h2>Địa chỉ làm việc</h2><p>{job.address}</p></div>
        </div>}
      </section>
    )}
    <div className="job-detail-columns">
      <article className="panel job-description">
        <section>
          <h2>Mô tả công việc</h2>
          <p>{job.summary}</p>
        </section>
        <section>
          <h2>Công việc bạn sẽ làm</h2>
          <ul className="job-responsibilities">{job.responsibilities.map((task, index) => <li key={index}>{task}</li>)}</ul>
        </section>
        {job.requirements?.length ? <section>
          <h2>Yêu cầu ứng viên</h2>
          <ul className="job-responsibilities">{job.requirements.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </section> : null}
        {job.benefits?.length ? <section>
          <h2>Quyền lợi</h2>
          <ul className="job-responsibilities">{job.benefits.map((item, index) => <li key={index}>{item}</li>)}</ul>
        </section> : null}
      </article>
      <div className="job-detail-rail">
        {job.company && <aside className="panel job-company-summary" aria-labelledby="job-company-heading">
          <h2 id="job-company-heading">Về công ty</h2>
          <div className="job-company-identity"><CompanyLogo name={job.company} size="job" /><strong>{job.company}</strong></div>
          <dl>
            <div><dt>Lĩnh vực</dt><dd>{company?.industry || 'Chưa cập nhật'}</dd></div>
            <div><dt>Quy mô</dt><dd>{company?.size || 'Chưa cập nhật'}</dd></div>
          </dl>
          <a className="outline-button" href={companyHref(job.company)}>Xem trang công ty <ChevronRight size={16} aria-hidden="true" /></a>
        </aside>}
        <aside className="panel job-facts" aria-labelledby="job-facts-heading">
          <h2 id="job-facts-heading">Thông tin chung</h2>
          <dl>
            <div><dt>Ngày đăng tin</dt><dd><time dateTime={toIsoDateTime(job.publishedAt) ?? undefined}>{formatVietnamDate(job.publishedAt)}</time></dd></div>
            <div><dt>Bộ phận</dt><dd>{job.department}</dd></div>
            {job.employmentType && <div><dt>Loại việc làm</dt><dd>{job.employmentType}</dd></div>}
            {job.workMode && <div><dt>Hình thức làm việc</dt><dd>{job.workMode}</dd></div>}
            {job.overtime && <div><dt>Làm thêm giờ (OT)</dt><dd>{job.overtime}</dd></div>}
          </dl>
        </aside>
        {application ? (
          <section className="panel job-submission" aria-labelledby="job-submission-heading">
            <h2 id="job-submission-heading"><CheckCircle2 size={19} aria-hidden="true" />Hồ sơ đã nộp</h2>
            <span className="application-status">{application.status}</span>
            <p>{application.fileName}</p>
            <small>Nộp ngày {formatVietnamDate(application.submittedAt)}</small>
            <button type="button" className="outline-button" onClick={onViewApplications}>Về đơn đã nộp</button>
          </section>
        ) : !availability.accepting ? (
          <section className="panel job-submission" aria-label="Trạng thái nhận hồ sơ">
            <h2>{availability.reason === 'expired' ? 'Đã hết hạn ứng tuyển' : 'Tạm ngừng nhận hồ sơ'}</h2>
            <p role="status">{applicationAvailabilityMessage(availability)}</p>
          </section>
        ) : account?.role === 'candidate' ? (
          <form className="panel apply-form job-application" onSubmit={apply} aria-labelledby="job-application-heading">
            <h2 id="job-application-heading">Ứng tuyển vị trí này</h2>
            {savedCvs.length > 0 && <label className="form-field">Chọn CV
              <select value={selectedCvId} disabled={applying} onChange={(event) => { cvChoiceTouched.current = true; setSelectedCvId(event.target.value) }}>
                <option value="">Tải PDF hoặc DOCX từ thiết bị</option>
                {savedCvs.map((cv) => <option key={cv.id} value={cv.id}>{cv.name} · Bản {cv.currentVersion.number}{cv.isDefault ? ' · Mặc định' : ''}</option>)}
              </select></label>}
            {selectedCvId ? <p>Đơn sẽ giữ phiên bản CV đã chọn, kể cả khi bạn cập nhật CV sau này.</p> : <>
            <label className="cv-file-picker">
              <input className="visually-hidden" type="file" name="cv" accept={documentAccept}
                aria-label="Chọn CV PDF hoặc DOCX" aria-describedby="application-file-help" required disabled={applying}
                onChange={(event) => { cvChoiceTouched.current = true; setSelectedFile(event.target.files?.[0] ?? null); setError('') }} />
              <Upload size={23} aria-hidden="true" />
              <span><strong>{selectedFile?.name ?? 'Chọn tệp CV PDF hoặc DOCX'}</strong>
                <small>{selectedFile ? 'Bấm để chọn tệp khác' : 'Chọn CV từ thiết bị của bạn'}</small></span>
            </label>
            <small id="application-file-help">PDF hoặc DOCX tối đa 3 MB. DOCX do nhà tuyển dụng xem thủ công.</small>
            </>}
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="primary-button" disabled={applying}>{applying ? 'Đang nộp…' : 'Nộp CV'}</button>
          </form>
        ) : !account && (
          <button className="primary-button job-apply-link" type="button" onClick={() => onSignIn(job.id)}>Đăng nhập để ứng tuyển</button>
        )}
      </div>
    </div>
  </div>
}

export function CandidateWorkspace({ account, page, jobs, jobId, applications, applicationError, detailBackLink, onNavigate, onApply, onSignIn, onSignOut }: {
  account: Account | null
  page: CandidatePage
  jobs: PublicJob[]
  jobId: string
  applications: Application[]
  applicationError: string
  detailBackLink?: { href: string; label: string }
  onNavigate: (page: 'jobs' | 'applications') => void
  onApply: (jobId: string, file: File | CvSelection) => Promise<void>
  onSignIn: (jobId: string) => void
  onSignOut: () => void
}) {
  const [query, setQuery] = useState('')
  const [jobFilters, setJobFilters] = useState(readJobFilters)
  const main = useRef<HTMLElement>(null)
  function clearSearch() { setQuery(''); setJobFilters(emptyJobFilters) }
  const appliedJob = applications.find((entry) => entry.jobId === jobId)
  const useSnapshot = detailBackLink?.href === '#ung-vien/don-da-nop'
  const job = (useSnapshot ? appliedJob?.jobSnapshot : undefined) ?? jobs.find((entry) => entry.id === jobId) ?? appliedJob?.jobSnapshot

  useEffect(() => {
    window.scrollTo(0, 0)
    if (page === 'detail') main.current?.focus({ preventScroll: true })
  }, [page, jobId])

  function focusContent(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    main.current?.focus({ preventScroll: true })
    main.current?.scrollIntoView({ block: 'start' })
  }

  return <div className="app public-site">
    <a className="skip-link" href="#job-catalogue" onClick={focusContent}>Đến nội dung chính</a>
    <TopBar account={account} onSignOut={onSignOut} />
    {page === 'jobs' && (
      <section className="jobs-hero" aria-labelledby="public-hero-title">
        <div className="hero-copy">
          <h1 id="public-hero-title">Việc làm đang tuyển</h1>
          <label className="search-box">
            <Search size={18} aria-hidden="true" />
            <input value={query} type="search" aria-label="Tìm việc làm" placeholder="Chức danh, công ty hoặc địa điểm"
              onChange={(event) => setQuery(event.target.value)} />
          </label>
        </div>
        <div className="hero-media">
          <ResponsivePhoto photo="jobs" className="hero-photo" sizes="(max-width: 730px) 100vw, 45vw"
            alt="Một người ngồi trước laptop tại bàn làm việc" />
        </div>
      </section>
    )}
    <main className="public-content" id="job-catalogue" ref={main} tabIndex={-1}>
      {page === 'jobs' && <>
        <JobCatalogue query={query} filters={jobFilters} onFilters={setJobFilters} onClear={clearSearch} />
      </>}
      {page === 'detail' && <>
        <a className="job-back-link" href={detailBackLink?.href ?? '#viec-lam'}><ArrowLeft size={17} aria-hidden="true" />{detailBackLink?.label ?? 'Về danh sách việc làm'}</a>
        {useSnapshot && appliedJob && <p className="history-notice">{appliedJob.jobSnapshot ? 'Nội dung JD được lưu tại thời điểm bạn nộp hồ sơ.' : 'Đơn cũ chưa lưu bản JD lúc nộp. Nội dung bên dưới là tin hiện tại nếu còn hiển thị.'}</p>}
        {job ? (
          <JobDetail key={job.id} job={job} account={account} application={applications.find((entry) => entry.jobId === job.id)}
            onApply={onApply} onSignIn={onSignIn} onViewApplications={() => onNavigate('applications')} />
        ) : <div className="panel empty-state"><h1>Không tìm thấy vị trí</h1><p>Tin tuyển dụng này có thể đã được gỡ.</p></div>}
      </>}
      {page === 'applications' && <>
        <div className="catalogue-heading"><h1>Đơn đã nộp</h1></div>
        {account?.role === 'candidate' && <NotificationInbox key={account.id} />}
        <section className="panel applied-panel" aria-label="Hồ sơ của bạn">
          {applicationError ? <p className="form-error" role="alert">{applicationError}</p> : applications.length ? (
            <ul className="application-list">
              {applications.map((entry) => {
                const position = entry.jobSnapshot ?? jobs.find((job) => job.id === entry.jobId)
                return <li className="application-item" key={entry.id}>
                  <a className="application-link" href={jobHref(entry.jobId) + '?from=applications'}>
                  <span className="job-list-icon"><FileText size={19} aria-hidden="true" /></span>
                  <div className="application-copy">
                    <strong>{position?.title ?? 'Tin tuyển dụng'}</strong>
                    {position?.company && <p>{position.company}</p>}
                    <small>{formatVietnamDate(entry.submittedAt)} · {entry.fileName}</small>
                  </div>
                  <span className="application-open">Xem JD<ChevronRight size={17} aria-hidden="true" /></span>
                  </a>
                  <div className="application-progress-view"><ApplicationStatusStepper value={entry.status} /></div>
                  {account?.role === 'candidate' && <ApplicationConversation applicationId={entry.id} accountId={account.id} />}
                </li>
              })}
            </ul>
          ) : (
            <div className="empty-state">
              <FileText size={27} aria-hidden="true" /><h2>Bạn chưa nộp hồ sơ</h2>
              <p>Mở một tin tuyển dụng để chọn vị trí ứng tuyển.</p>
              <button className="outline-button" type="button" onClick={() => onNavigate('jobs')}>Xem việc làm</button>
            </div>
          )}
        </section>
      </>}
    </main>
    <footer className="public-footer">
      <strong>JD Match CV</strong>
    </footer>
  </div>
}
