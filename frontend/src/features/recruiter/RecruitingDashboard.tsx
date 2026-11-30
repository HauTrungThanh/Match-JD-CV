import { useEffect, useRef, useState } from 'react'
import { JobLifecycleControl } from './JobLifecycleControl'
import {
  AlertCircle, ArrowDown, ArrowLeft, ArrowUp, BriefcaseBusiness, Check,
  ChevronDown, ChevronRight, CircleHelp, FileSearch, FileText, ListChecks, MapPin, Plus, Search,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { adminApi } from './adminApi'
import { errorText, searchKey } from '../../shared/model'
import type { Account, ApplicationStatus, Criterion, Job, MatchStatus, PrivateApplication } from '../../shared/model'
import { TopBar } from '../../shared/TopBar'
import { ApplicationStatusStepper } from '../../shared/ApplicationStatusStepper'
import { ApplicationConversation } from '../communication/ApplicationConversation'
import { PostJobForm } from './PostJobForm'
import { CriteriaDialog } from './CriteriaDialog'
import { CompanyLogoManager } from './CompanyLogoManager'
import { CompanyProfileManager } from './CompanyProfileManager'
import { CompanyMembersManager } from './CompanyMembersManager'

type Candidate = Omit<PrivateApplication, 'status' | 'criteriaVersion'> & PrivateApplication['assessment'] & { name: string; initials: string; title: string; experience: string; color: string }

type Filter = 'all' | 'qualified' | 'missing' | 'manual' | 'pending'
type CandidateStatus = Exclude<Filter, 'all'>

const filters: { id: Filter; label: string }[] = [
  { id: 'all', label: 'Tất cả' },
  { id: 'qualified', label: 'Đủ tiêu chí bắt buộc' },
  { id: 'missing', label: 'Thiếu bằng chứng' },
  { id: 'manual', label: 'Xem thủ công' },
  { id: 'pending', label: 'Đang phân tích' },
]

const statuses: Record<CandidateStatus, { label: string; icon: LucideIcon }> = {
  qualified: { label: 'Đủ tiêu chí bắt buộc', icon: Check },
  missing: { label: 'Thiếu bằng chứng', icon: AlertCircle },
  manual: { label: 'Cần xem thủ công', icon: CircleHelp },
  pending: { label: 'Đang phân tích CV', icon: FileSearch },
}

const evidenceStatuses: Record<MatchStatus, { label: string; legend: string; icon: LucideIcon }> = {
  matched: { label: 'Đã tìm thấy bằng chứng', legend: 'Có bằng chứng', icon: Check },
  review: { label: 'Cần HR xác nhận', legend: 'Cần xác nhận', icon: CircleHelp },
  missing: { label: 'Chưa tìm thấy bằng chứng', legend: 'Chưa tìm thấy', icon: AlertCircle },
}

type EvaluatedCandidate = Candidate

function StatusPill({ status }: { status: CandidateStatus }) {
  const { label, icon: Icon } = statuses[status]
  return <span className={`status-pill ${status}`}><Icon aria-hidden="true" size={14} />{label}</span>
}

function Avatar({ candidate }: { candidate: Candidate }) {
  return <span aria-hidden="true" className={`avatar ${candidate.color}`}>{candidate.initials}</span>
}

function EvidenceItem({ criterion, candidate, expanded, onToggle }: {
  criterion: Criterion
  candidate: EvaluatedCandidate
  expanded: boolean
  onToggle: () => void
}) {
  const evidence = candidate.evidence[criterion.id]
  const component = candidate.criteria.find((item) => item.id === criterion.id)
  const status = component?.status ?? 'review'
  const { icon: Icon, label: statusLabel } = evidenceStatuses[status]
  const points = component?.points ?? 0

  return (
    <div className={`evidence-item ${expanded ? 'expanded' : ''}`}>
      <button type="button" className="evidence-toggle" onClick={onToggle}
        aria-expanded={expanded} aria-controls={`evidence-${criterion.id}`}>
        <span className={`evidence-icon ${status}`} title={statusLabel}>
          <Icon size={16} aria-hidden="true" /><span className="visually-hidden">{statusLabel}</span>
        </span>
        <span className="criterion-name">{criterion.label}<small>{criterion.required ? 'Bắt buộc' : 'Ưu tiên'}</small></span>
        <span className="criterion-points">{points}/{criterion.weight}</span>
        <ChevronDown size={15} className="evidence-chevron" aria-hidden="true" />
      </button>
      <div id={`evidence-${criterion.id}`} className="evidence-body" hidden={!expanded}>
        {evidence?.quote && <blockquote>“{evidence.quote}”</blockquote>}
        {evidence?.source && <cite>{evidence.source}</cite>}
        {status !== 'matched' && <p>{statusLabel}</p>}
      </div>
    </div>
  )
}

function CandidateDetails({ job, candidate }: { job: Job; candidate: EvaluatedCandidate }) {
  const firstEvidence = job.criteria.find((criterion) => candidate.evidence[criterion.id]?.quote)
  const [openEvidence, setOpenEvidence] = useState(firstEvidence?.id ?? '')

  function toggleEvidence(criterionId: string) {
    setOpenEvidence((current) => current === criterionId ? '' : criterionId)
  }

  function openScoreEvidence(criterionId: string) {
    toggleEvidence(criterionId)
    if (openEvidence === criterionId || !window.matchMedia('(max-width: 1080px)').matches) return
    requestAnimationFrame(() => {
      const item = document.getElementById(`evidence-${criterionId}`)?.closest('.evidence-item')
      item?.scrollIntoView({ block: 'start' })
      item?.querySelector('button')?.focus({ preventScroll: true })
    })
  }

  return (
    <>
      <div className="detail-profile">
        <Avatar candidate={candidate} />
        <div>
          <h3><a className="candidate-profile-link" href={`#hr/ho-so/${candidate.id}`}>{candidate.name}</a></h3>
          <a className="text-button" href={`#hr/ho-so/${candidate.id}`}>Xem hồ sơ ứng viên</a>
          <p>{candidate.title}<span>{candidate.experience}</span></p>
        </div>
      </div>
      {candidate.score === null ? (
        <div className="manual-summary">
          <span className="manual-symbol"><FileSearch size={22} aria-hidden="true" /></span>
          <div>
            <h4>{candidate.reviewState === 'pending' ? 'Đang phân tích CV' : 'Chưa có điểm'}</h4>
            <p>{candidate.reviewState === 'pending' ? 'Hồ sơ đã được tiếp nhận. Chọn “Tải lại hồ sơ” để xem kết quả sau khi xử lý xong.' :
              candidate.fileName.toLowerCase().endsWith('.docx') ? 'Hồ sơ DOCX dành cho nhà tuyển dụng xem thủ công. Tải tệp gốc để đối chiếu nội dung.' :
              'Máy chủ chưa trích xuất được nội dung đủ rõ. Xem tệp gốc để đối chiếu hồ sơ.'}</p>
          </div>
        </div>
      ) : (
        <>
          <section className="score-summary" aria-labelledby="score-title">
            <div className="score-heading">
              <div>
                <h4 id="score-title">Điểm phù hợp</h4>
                <div className="score-total"><strong>{candidate.score}</strong><span> / 100</span></div>
              </div>
              <StatusPill status={candidate.status} />
            </div>
            <div className="score-segments" role="group" aria-label="Điểm theo từng tiêu chí">
              {job.criteria.map((criterion) => {
                const component = candidate.criteria.find((item) => item.id === criterion.id)
                const status = component?.status ?? 'review'
                const points = component?.points ?? 0
                const label = `${criterion.label}, ${points} trên ${criterion.weight} điểm. ${evidenceStatuses[status].label}`
                return (
                  <button type="button" key={criterion.id} style={{ flexGrow: criterion.weight }}
                    className={`score-segment ${status}`} title={label} aria-label={label}
                    aria-expanded={openEvidence === criterion.id} aria-controls={`evidence-${criterion.id}`}
                    onClick={() => openScoreEvidence(criterion.id)}>
                    <span className="score-segment-caption" aria-hidden="true">
                      <span>{criterion.label}</span><strong>{points}/{criterion.weight}</strong>
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="score-hint">Chọn tiêu chí để xem bằng chứng.</p>
            <ul className="score-legend" aria-label="Chú giải màu">
              {Object.entries(evidenceStatuses).map(([status, { legend }]) => (
                <li key={status}><span className={status} aria-hidden="true" />{legend}</li>
              ))}
            </ul>
          </section>
          <section className="evidence-section" aria-labelledby="evidence-title">
            <div className="evidence-heading">
              <h4 id="evidence-title">Bằng chứng theo tiêu chí</h4>
              <span>{candidate.requiredMatched}/{candidate.requiredCount} bắt buộc</span>
            </div>
            {job.criteria.map((criterion) => (
              <EvidenceItem key={criterion.id} criterion={criterion} candidate={candidate}
                expanded={openEvidence === criterion.id} onToggle={() => toggleEvidence(criterion.id)} />
            ))}
          </section>
        </>
      )}
      <div className="file-note"><FileText size={16} aria-hidden="true" /><span title={candidate.fileName}>{candidate.fileName}</span></div>
    </>
  )
}

function incomingCandidate(application: PrivateApplication): Candidate {
  const { status, ...profile } = application
  return {
    ...profile, ...application.assessment, name: application.candidateName,
    initials: application.candidateName.split(/\s+/).slice(-2).map((part) => part[0]).join('').toUpperCase(),
    title: 'Hồ sơ ứng tuyển', experience: status, color: 'blue',
  }
}

function statusHistoryDate(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Thời điểm cũ chưa được lưu'
  return new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(value))
}

function ApplicationHistory({ application }: { application: PrivateApplication }) {
  return <section className="application-history-section" aria-label="Lịch sử trạng thái dành cho HR">
    <h3>Lịch sử trạng thái</h3>
    {application.statusHistoryNeedsReview && <p className="history-notice">Dữ liệu cũ chỉ giữ mốc trạng thái hiện tại; không có đủ lịch sử để xác nhận các bước trước.</p>}
    {application.statusHistory.length ? <ol className="application-history">
      {application.statusHistory.map((event, index) => <li key={`${event.requestId ?? event.eventType}-${index}`}>
        <span className="history-marker" aria-hidden="true" />
        <div><strong>{event.eventType === 'legacy-snapshot' ? `Trạng thái đã lưu: ${event.newStatus}` : event.newStatus}</strong>
          <small>{event.changedByRole === 'candidate' ? 'Ứng viên' : event.changedByRole === 'recruiter' ? `HR · ${event.changedByName ?? 'tài khoản tuyển dụng'}` : 'Tác giả chưa xác định'}
            {' · '}{statusHistoryDate(event.changedAt)}</small>
          {event.note && <p>Ghi chú nội bộ: {event.note}</p>}
        </div>
      </li>)}
    </ol> : <p className="history-notice">Tin chưa có dữ liệu lịch sử trạng thái.</p>}
  </section>
}

export default function RecruitingDashboard({ account, onPublished, onSignOut }: {
  account: Account
  onPublished: (job: Job) => void
  onSignOut: () => void
}) {
  const [availableJobs, setAvailableJobs] = useState<Job[]>([])
  const [positionQuery, setPositionQuery] = useState('')
  const [companyFilter, setCompanyFilter] = useState('')
  const [jobId, setJobId] = useState('')
  const [posting, setPosting] = useState(false)
  const [loadingJobs, setLoadingJobs] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loaded, setLoaded] = useState<{ id: string; items: PrivateApplication[] }>()
  const [applicationsError, setApplicationsError] = useState('')
  const [reviewRefresh, setReviewRefresh] = useState(0)
  const [savingStatus, setSavingStatus] = useState(false)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [ascending, setAscending] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [statusNote, setStatusNote] = useState('')
  const [statusError, setStatusError] = useState('')
  const criteriaDialog = useRef<HTMLDialogElement>(null)
  const detailPanel = useRef<HTMLElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const job = availableJobs.find((entry) => entry.id === jobId) ?? availableJobs[0]
  const managedCompanies = [...new Set(availableJobs.flatMap((entry) => entry.company ? [entry.company] : []))].sort((a, b) => a.localeCompare(b, 'vi'))
  const positionKey = searchKey(positionQuery.trim())
  const filteredJobs = availableJobs.filter((entry) => (!companyFilter || entry.company === companyFilter) &&
    searchKey(`${entry.title} ${entry.company ?? ''} ${entry.location} ${entry.department}`).includes(positionKey))
  const currentId = job?.id
  const applications = loaded && loaded.id === currentId ? loaded.items : []
  const allCandidates = job ? applications.map(incomingCandidate) : []
  const normalizedQuery = searchKey(query.trim())
  const candidates = allCandidates.filter((candidate) =>
    (filter === 'all' || candidate.status === filter) &&
    searchKey(`${candidate.name} ${candidate.title}`).includes(normalizedQuery))
  candidates.sort((a, b) => {
    if (a.score === null) return b.score === null ? 0 : 1
    if (b.score === null) return -1
    return ascending ? a.score - b.score : b.score - a.score
  })
  const selected = candidates.find((candidate) => candidate.id === selectedId) ?? candidates[0]
  const selectedApplication = applications.find((entry) => entry.id === selected?.id)
  const counts = {
    all: allCandidates.length,
    qualified: allCandidates.filter((candidate) => candidate.status === 'qualified').length,
    missing: allCandidates.filter((candidate) => candidate.status === 'missing').length,
    manual: allCandidates.filter((candidate) => candidate.status === 'manual').length,
    pending: allCandidates.filter((candidate) => candidate.status === 'pending').length,
  }

  const sortedScores = allCandidates.flatMap(({ score }) => score === null ? [] : [score]).sort((a, b) => b - a)

  useEffect(() => {
    const abort = new AbortController()
    adminApi.jobs(abort.signal).then((jobs) => {
      if (!abort.signal.aborted) setAvailableJobs(jobs)
    }).catch((error) => { if (!abort.signal.aborted) setLoadError(errorText(error)) })
      .finally(() => { if (!abort.signal.aborted) setLoadingJobs(false) })
    return () => abort.abort()
  }, [])

  useEffect(() => {
    if (!currentId) return
    const abort = new AbortController()
    setApplicationsError('')
    adminApi.review(currentId, abort.signal).then(({ job, items }) => {
      if (abort.signal.aborted) return
      setAvailableJobs((current) => current.map((entry) => entry.id === job.id ? job : entry))
      setLoaded({ id: currentId, items })
    }).catch((error) => { if (!abort.signal.aborted) setApplicationsError(errorText(error)) })
    return () => abort.abort()
  }, [currentId, reviewRefresh])

  async function updateStatus(id: string, status: ApplicationStatus) {
    setStatusError('')
    setSavingStatus(true)
    try {
      const next = await adminApi.updateStatus(id, status, statusNote.trim())
      setLoaded((current) => current ? { ...current, items: current.items.map((item) => item.id === id ? next : item) } : current)
      setStatusNote('')
    } catch (error) {
      setStatusError(errorText(error))
    } finally {
      setSavingStatus(false)
    }
  }

  function showCandidate(candidateId: string) {
    setStatusError('')
    setStatusNote('')
    setSelectedId(candidateId)
    if (window.matchMedia('(max-width: 1080px)').matches) {
      requestAnimationFrame(() => {
        detailPanel.current?.focus({ preventScroll: true })
        detailPanel.current?.scrollIntoView({ block: 'start' })
      })
    }
  }

  function returnToRanking() {
    const candidateButton = selected && document.getElementById(`open-${selected.id}`)
    if (candidateButton) {
      candidateButton.focus()
    } else {
      searchInput.current?.focus()
    }
  }

  function changeJob(nextId: string) {
    setJobId(nextId)
    setFilter('all')
    setQuery('')
    setAscending(false)
    setSelectedId(null)
    setStatusNote('')
  }

  function changeFilter(nextFilter: Filter) {
    setFilter(nextFilter)
    setSelectedId(null)
  }

  if (posting || !job) return (
    <div className="app">
      <TopBar account={account} onSignOut={onSignOut} />
      <main className="public-content admin-publishing">
        <header className="job-header"><h1>{posting ? 'Đăng tin tuyển dụng' : 'Quản lý tuyển dụng'}</h1></header>
        {posting ? (
          <PostJobForm onCancel={() => setPosting(false)} onPublished={(entry) => {
            setAvailableJobs((current) => [entry, ...current])
            setPositionQuery(''); setCompanyFilter('')
            changeJob(entry.id)
            setPosting(false)
            onPublished(entry)
          }} />
        ) : loadingJobs ? <p role="status">Đang tải vị trí…</p> : loadError ?
          <><p className="form-error" role="alert">{loadError}</p><button className="outline-button" onClick={() => window.location.reload()}>Tải lại trang</button></> :
          <div className="panel empty-state"><p>Bạn chưa đăng tin tuyển dụng.</p>
            <button type="button" className="primary-button" onClick={() => setPosting(true)}>Đăng tin đầu tiên</button>
          </div>}
      </main>
    </div>
  )

  return (
    <div className="app">
      <a className="skip-link" href="#main" onClick={(event) => {
        event.preventDefault()
        document.getElementById('main')?.focus()
      }}>Đến bảng xếp hạng</a>
      <TopBar account={account} onSignOut={onSignOut} />

      <div className="app-body">
        <nav className="role-nav" aria-labelledby="positions-heading">
          <h2 id="positions-heading">Vị trí tuyển dụng</h2>
          <div className="role-filters">
            <label className="form-field">Tìm vị trí
              <input type="search" aria-label="Tìm vị trí tuyển dụng" placeholder="Chức danh, địa điểm…" maxLength={160}
                value={positionQuery} onChange={(event) => setPositionQuery(event.target.value)} /></label>
            <label className="form-field">Công ty quản lý
              <select value={companyFilter} onChange={(event) => setCompanyFilter(event.target.value)}>
                <option value="">Tất cả công ty</option>
                {managedCompanies.map((company) => <option key={company} value={company}>{company}</option>)}
              </select></label>
            <div className="role-filter-count"><p role="status">{filteredJobs.length}/{availableJobs.length} vị trí</p>
              {(positionQuery || companyFilter) && <button className="text-button" type="button" onClick={() => { setPositionQuery(''); setCompanyFilter('') }}>Xóa bộ lọc vị trí</button>}</div>
          </div>
          <div className="role-nav-list">
            {filteredJobs.map((entry) => (
              <button key={entry.id} type="button" className="role-button"
                aria-pressed={entry.id === job.id} onClick={() => changeJob(entry.id)}>
                <BriefcaseBusiness size={17} aria-hidden="true" /><span>{entry.title}</span><small>{loaded?.id === entry.id ? loaded.items.length : ''}</small>
              </button>
            ))}
            {!filteredJobs.length && <p className="role-filter-note">Không có vị trí phù hợp. Thử từ khóa hoặc công ty khác.</p>}
          </div>
          {!filteredJobs.some((entry) => entry.id === job.id) && <p className="role-filter-note">Vị trí đang xem nằm ngoài bộ lọc.</p>}
        </nav>

        <main className="main-content" id="main" tabIndex={-1}>
          <header className="job-header">
            <div>
              <h1>{job.title}</h1>
              <div className="job-meta">
                {job.company && <span><BriefcaseBusiness size={16} aria-hidden="true" />{job.company}</span>}
                <span><BriefcaseBusiness size={16} aria-hidden="true" />{job.department}</span>
                <span><MapPin size={16} aria-hidden="true" />{job.location}</span>
              </div>
            </div>
            <div className="admin-job-actions">
              <CompanyProfileManager />
              <CompanyLogoManager jobs={availableJobs} />
              <CompanyMembersManager jobs={availableJobs} />
              <button type="button" className="outline-button criteria-button" onClick={() => criteriaDialog.current?.showModal()}>
                <ListChecks size={18} aria-hidden="true" />Tiêu chí JD
              </button>
              <button className="primary-button" type="button" onClick={() => setPosting(true)}>
                <Plus size={17} aria-hidden="true" />Đăng tin
              </button>
            </div>
          </header>

          <JobLifecycleControl key={job.id} job={job} onUpdated={(next) => {
            setAvailableJobs((current) => current.map((entry) => entry.id === next.id ? next : entry))
          }} />
          <div className="ranking-layout">
            <section className="panel ranking-panel" aria-labelledby="ranking-title">
              <div className="panel-heading">
                <h2 id="ranking-title">Bảng xếp hạng</h2>
                <span className="results-count" aria-live="polite">
                  {candidates.length === counts.all ? `${counts.all} hồ sơ` : `${candidates.length} / ${counts.all} hồ sơ`}
                </span>
              </div>
              <div className="ranking-refresh">
                <button type="button" className="outline-button" onClick={() => setReviewRefresh((current) => current + 1)}>Tải lại hồ sơ</button>
                {counts.pending > 0 && <p role="status">{counts.pending} hồ sơ đang được phân tích; chưa xếp điểm.</p>}
              </div>
              <label className="search-box">
                <Search size={18} aria-hidden="true" />
                <input ref={searchInput} type="search" aria-label="Tìm ứng viên" placeholder="Tìm theo tên hoặc chức danh…" value={query}
                  onChange={(event) => setQuery(event.target.value)} />
              </label>
              <div className="filters" role="group" aria-label="Lọc theo trạng thái">
                {filters.map(({ id, label }) => (
                  <button type="button" key={id} aria-pressed={filter === id} onClick={() => changeFilter(id)}>
                    <span>{label}</span><small>{counts[id]}</small>
                  </button>
                ))}
              </div>
              <table className="ranking-table">
                <colgroup><col className="rank-col" /><col /><col className="score-col" /><col className="status-col" /><col className="action-col" /></colgroup>
                <thead>
                  <tr>
                    <th scope="col" className="rank-cell">Hạng</th>
                    <th scope="col">Ứng viên</th>
                    <th scope="col" aria-sort={ascending ? 'ascending' : 'descending'} className="score-cell">
                      <button type="button" onClick={() => setAscending(!ascending)}>
                        <span className="score-label">Điểm phù hợp</span><span className="short-score-label">Điểm</span>
                        {ascending ? <ArrowUp size={14} aria-hidden="true" /> : <ArrowDown size={14} aria-hidden="true" />}
                      </button>
                    </th>
                    <th scope="col" className="status-cell">Trạng thái</th>
                    <th scope="col"><span className="visually-hidden">Chi tiết</span></th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((candidate) => (
                    <tr key={candidate.id} className={selected?.id === candidate.id ? 'selected' : ''}
                      onClick={() => showCandidate(candidate.id)}>
                      <td className="rank-cell">{candidate.score === null ? '—' : sortedScores.indexOf(candidate.score) + 1}</td>
                      <td className="applicant-cell">
                        <a className="candidate-button candidate-profile-link" href={`#hr/ho-so/${candidate.id}`}
                          onClick={(event) => event.stopPropagation()}>
                          <Avatar candidate={candidate} />
                          <span className="candidate-text">
                            <strong>{candidate.name}</strong><small>{candidate.title}</small>
                          </span>
                        </a>
                        <div className="mobile-status"><StatusPill status={candidate.status} /></div>
                      </td>
                      <td className="score-cell">
                        {candidate.score === null ? <span className="no-score" aria-label="Chưa có điểm">—</span> : (
                          <span className="row-score"><strong>{candidate.score}</strong><small>/100</small></span>
                        )}
                      </td>
                      <td className="status-cell"><StatusPill status={candidate.status} /></td>
                      <td><button className="icon-button" type="button" aria-label={`Xem đánh giá ${candidate.name}`}
                        aria-controls="candidate-details" id={`open-${candidate.id}`} aria-pressed={selected?.id === candidate.id}
                        onClick={(event) => { event.stopPropagation(); showCandidate(candidate.id) }}>
                        <ChevronRight className="row-chevron" size={16} aria-hidden="true" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {applicationsError ? <p className="form-error" role="alert">{applicationsError}</p> : loaded?.id !== job.id ?
                <div className="empty-state"><p role="status">Đang tải hồ sơ…</p></div> : candidates.length === 0 && (
                <div className="empty-state">
                  <Search size={27} /><h3>{counts.all ? 'Không tìm thấy hồ sơ' : 'Chưa có hồ sơ ứng tuyển'}</h3>
                  {counts.all > 0 && <button className="outline-button" type="button" onClick={() => { setQuery(''); changeFilter('all') }}>Xóa bộ lọc</button>}
                </div>
              )}
            </section>

            <aside className="panel detail-panel" id="candidate-details" aria-labelledby="details-title" ref={detailPanel} tabIndex={-1}>
              <div className="panel-heading">
                <h2 id="details-title">Chi tiết hồ sơ</h2>
                <button type="button" className="back-to-results" onClick={returnToRanking}>
                  <ArrowLeft size={15} aria-hidden="true" />Về danh sách
                </button>
              </div>
              {selected ? <CandidateDetails key={`${job.id}-${selected.id}`} job={job} candidate={selected} /> :
                <div className="empty-state"><FileSearch size={28} /><p>Chi tiết hồ sơ sẽ hiển thị ở đây khi có kết quả.</p></div>}
              {selectedApplication && (
                <div className="application-control">
                  {selectedApplication.hasCv && <a className="outline-button" href={adminApi.cvPath(selectedApplication.id)}>Tải CV gốc</a>}
                  <div className="application-status-control" aria-label="Trạng thái tuyển dụng">
                    <div className="application-status-heading"><strong>Trạng thái tuyển dụng</strong><span>{selectedApplication.status}</span></div>
                    <p className="application-stepper-hint">Chọn mốc phía trước để chuyển tiếp; không thể lùi trạng thái.</p>
                    <ApplicationStatusStepper value={selectedApplication.status} disabled={savingStatus}
                      onChange={(status) => updateStatus(selectedApplication.id, status)} />
                  </div>
                  <label className="form-field status-note-field">Ghi chú nội bộ · chỉ HR xem
                    <textarea rows={3} maxLength={500} value={statusNote} disabled={savingStatus}
                      onChange={(event) => setStatusNote(event.target.value)} placeholder="Ghi chú cho lần chuyển trạng thái tiếp theo (tùy chọn)." />
                    <small>{statusNote.length}/500 ký tự</small>
                  </label>
                  <ApplicationHistory application={selectedApplication} />
                  <ApplicationConversation key={selectedApplication.id} applicationId={selectedApplication.id} accountId={account.id} />
                  <p className="application-feedback" aria-live="polite">
                    {statusError || `Ứng viên thấy trạng thái: ${selectedApplication.status}.`}
                  </p>
                </div>
              )}
            </aside>
          </div>
        </main>
      </div>
      <CriteriaDialog key={job.id} job={job} dialogRef={criteriaDialog}
        onUpdated={(next) => setAvailableJobs((current) => current.map((entry) => entry.id === next.id ? next : entry))}
        onRefresh={() => setReviewRefresh((current) => current + 1)} />
    </div>
  )
}
