import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { api, call } from '../../shared/api'
import { errorText, searchKey } from '../../shared/model'
import type { PublicJob } from '../../shared/model'
import { JobFilters, hasJobFilters, matchesJobFilters } from './JobFilters'
import type { JobFacetOptions, JobFilterValues } from './JobFilters'
import { JobPagination, JobResults, useJobsPerPage } from './JobResults'
import { JobCard } from './JobCard'
import { useCurrentDate } from '../../shared/useCurrentDate'

type Facets = { options: JobFacetOptions; truncated: Record<keyof JobFacetOptions, boolean> }
type SearchPage = { items: PublicJob[]; nextCursor: string | null; evaluated: number }
type Selection = { key: string; cursor: string; history: string[] }

type NumberedPage = { items: PublicJob[]; total: number; page: number; totalPages: number }

function NumberedResults({ query, filters, clear }: { query: string; filters: JobFilterValues; clear: () => void }) {
  const size = useJobsPerPage(), now = useCurrentDate(), results = useRef<HTMLDivElement>(null)
  const key = JSON.stringify([query.trim(), filters, size])
  const [selection, setSelection] = useState({ key, page: 1 })
  const current = selection.key === key ? selection.page : 1
  const [data, setData] = useState<{ key: string; requested: number; result: NumberedPage } | null>(null)
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query.trim(), ...filters, page: String(current), take: String(size) })
      call<NumberedPage>('/jobs/search?' + params, { signal: controller.signal })
        .then((result) => { if (!controller.signal.aborted) setData({ key, requested: current, result }) })
        .catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [key, current, reload]) // query/filter/size are included in key
  const page = data?.key === key && data.requested === current ? data.result : null
  const filtering = Boolean(query.trim()) || hasJobFilters(filters)
  return <div className="job-results" ref={results} tabIndex={-1} role="region" aria-label="Danh sách việc làm">
    <div className="catalogue-heading"><div><h2>{filtering ? 'Việc làm phù hợp' : 'Danh sách việc làm'}</h2>
      <p aria-live="polite">{loading ? 'Đang tìm việc làm…' : page ? `${page.total} vị trí` : 'Chưa tải được kết quả'}</p></div></div>
    {error && <div className="panel empty-state"><p className="form-error" role="alert">{error}</p><button className="outline-button" type="button" onClick={() => setReload((value) => value + 1)}>Thử lại</button></div>}
    {!loading && !error && page && (page.items.length ? <ul className="job-cards" aria-label="Danh sách việc làm">
      {page.items.map((job) => <li key={job.id}><JobCard job={job} now={now} /></li>)}</ul> : <div className="panel empty-state">
      <h3>{filtering ? 'Không tìm thấy vị trí phù hợp' : 'Chưa có tin đang tuyển'}</h3>
      {filtering && <button className="outline-button" type="button" onClick={clear}>Xóa tìm kiếm và bộ lọc</button>}</div>)}
    {page && <div className="job-pagination-footer"><p className="job-page-summary" aria-live="polite">
      Hiển thị {page.total ? (page.page - 1) * size + 1 : 0}–{Math.min(page.page * size, page.total)} / {page.total} việc làm · Trang {page.page}/{page.totalPages}</p>
      <JobPagination page={page.page} totalPages={page.totalPages} disabled={loading || Boolean(error)} onChange={(next) => {
        setSelection({ key, page: next }); results.current?.focus({ preventScroll: true }); results.current?.scrollIntoView({ block: 'start' })
      }} /></div>}
  </div>
}

function CursorResults({ query, filters, clear }: { query: string; filters: JobFilterValues; clear: () => void }) {
  const size = useJobsPerPage(), now = useCurrentDate(), results = useRef<HTMLDivElement>(null)
  const key = JSON.stringify([query.trim(), filters, size])
  const [selection, setSelection] = useState<Selection>({ key, cursor: '', history: [] })
  const current = selection.key === key ? selection : { key, cursor: '', history: [] }
  const [data, setData] = useState<{ key: string; cursor: string; page: SearchPage } | null>(null)
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    const timer = window.setTimeout(() => {
      void (async () => {
        const items: PublicJob[] = []; let cursor = current.cursor, evaluated = 0
        for (let window = 0; window < 3; window++) {
          const params = new URLSearchParams({ q: query.trim(), ...filters, cursor, take: String(size - items.length) })
          const result = await call<SearchPage>('/jobs/search?' + params, { signal: controller.signal })
          items.push(...result.items); evaluated += result.evaluated; cursor = result.nextCursor ?? ''
          if (!cursor || items.length >= size) break
        }
        if (!controller.signal.aborted) setData({ key, cursor: current.cursor, page: { items, evaluated, nextCursor: cursor || null } })
      })().catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
        .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    }, 200)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [key, current.cursor, reload]) // query/filter/size are included in key
  const page = data?.key === key && data.cursor === current.cursor ? data.page : null
  const filtering = Boolean(query.trim()) || hasJobFilters(filters)
  function navigate(cursor: string, history: string[]) {
    setSelection({ key, cursor, history })
    results.current?.focus({ preventScroll: true }); results.current?.scrollIntoView({ block: 'start' })
  }
  return <div className="job-results" ref={results} tabIndex={-1} role="region" aria-label="Danh sách việc làm">
    <div className="catalogue-heading"><div><h2>{filtering ? 'Việc làm phù hợp' : 'Danh sách việc làm'}</h2>
      <p aria-live="polite">{loading ? 'Đang tìm việc làm…' : page ? `${page.items.length} vị trí trên trang ${current.history.length + 1}` : 'Chưa tải được kết quả'}</p></div></div>
    {error && <div className="panel empty-state"><p className="form-error" role="alert">{error}</p>
      <button className="outline-button" type="button" onClick={() => setReload((value) => value + 1)}>Thử lại</button></div>}
    {!loading && !error && page && (page.items.length ? <ul className="job-cards" aria-label="Danh sách việc làm">
      {page.items.map((job) => <li key={job.id}><JobCard job={job} now={now} /></li>)}</ul> :
      <div className="panel empty-state"><h3>{page.nextCursor ? 'Chưa có kết quả trong nhóm tin vừa tìm' : filtering ? 'Không tìm thấy vị trí phù hợp' : 'Chưa có tin đang tuyển'}</h3>
        {page.nextCursor && <p>Còn tin phía sau. Chọn tiếp tục để tìm thêm.</p>}
        {filtering && <button className="outline-button" type="button" onClick={clear}>Xóa tìm kiếm và bộ lọc</button>}</div>)}
    <div className="job-pagination-footer"><p className="job-page-summary">Trang {current.history.length + 1}{page?.nextCursor ? ' · Còn việc làm phía sau' : ''}</p>
      <nav className="job-pagination" aria-label="Phân trang việc làm">
        <button className="pagination-step" type="button" aria-label="Trang trước" disabled={loading || !current.history.length}
          onClick={() => navigate(current.history.at(-1) ?? '', current.history.slice(0, -1))}><ChevronLeft size={17} aria-hidden="true" /></button>
        <button type="button" aria-current="page" disabled>{current.history.length + 1}</button>
        <button className="pagination-step" type="button" aria-label={page?.items.length ? 'Trang sau' : 'Tiếp tục tìm kiếm'} disabled={loading || Boolean(error) || !page?.nextCursor}
          onClick={() => navigate(page?.nextCursor ?? '', [...current.history, current.cursor])}><ChevronRight size={17} aria-hidden="true" /></button>
      </nav>
    </div>
  </div>
}

export function JobCatalogue({ query, filters, onFilters, onClear }: {
  query: string; filters: JobFilterValues; onFilters: (value: JobFilterValues) => void; onClear: () => void
}) {
  const [mode, setMode] = useState<'cursor' | 'legacy' | null>(null), [facets, setFacets] = useState<Facets | null>(null)
  const [numberedPages, setNumberedPages] = useState(false)
  const [legacy, setLegacy] = useState<PublicJob[]>([]), [error, setError] = useState(''), [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError(''); setMode(null)
    void (async () => {
      const capability = await call<{ mode: 'cursor' | 'legacy'; numberedPages?: boolean }>('/jobs/mode', { signal: controller.signal })
      if (capability.mode === 'cursor') {
        const next = await call<Facets>('/jobs/facets', { signal: controller.signal })
        if (!controller.signal.aborted) setFacets(next)
      } else {
        const jobs = await api.jobs(controller.signal)
        if (!controller.signal.aborted) setLegacy(jobs)
      }
      if (!controller.signal.aborted) { setMode(capability.mode); setNumberedPages(capability.numberedPages === true) }
    })().catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
    return () => controller.abort()
  }, [reload])
  if (error) return <div className="panel empty-state"><p role="alert">{error}</p><button type="button" className="outline-button" onClick={() => setReload((value) => value + 1)}>Thử lại</button></div>
  if (!mode) return <p role="status">Đang tải bộ lọc việc làm…</p>
  const search = searchKey(query.trim())
  const jobs = legacy.filter((job) => searchKey([job.title, job.company, job.location, job.department, job.workMode, job.employmentType].filter(Boolean).join(' ')).includes(search) && matchesJobFilters(job, filters))
  return <>
    <JobFilters jobs={legacy} options={mode === 'cursor' ? facets?.options : undefined} value={filters} onChange={onFilters} onClear={onClear} />
    {mode === 'cursor' && facets && Object.values(facets.truncated).some(Boolean) && <p className="job-page-summary">Danh sách bộ lọc chỉ hiển thị một phần. Dùng ô tìm kiếm nếu chưa thấy vị trí bạn cần.</p>}
    {mode === 'cursor' ? numberedPages ? <NumberedResults query={query} filters={filters} clear={onClear} /> : <CursorResults query={query} filters={filters} clear={onClear} /> : <>
      <div className="catalogue-heading"><h2>Danh sách việc làm</h2><p>{jobs.length} vị trí</p></div>
      {jobs.length ? <JobResults jobs={jobs} resetKey={query + JSON.stringify(filters)} /> : <div className="panel empty-state"><h3>Không tìm thấy vị trí phù hợp</h3><button className="outline-button" type="button" onClick={onClear}>Xóa tìm kiếm và bộ lọc</button></div>}
    </>}
  </>
}
