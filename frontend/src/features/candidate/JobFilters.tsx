import { useId } from 'react'
import { SlidersHorizontal, X } from 'lucide-react'
import type { PublicJob } from '../../shared/model'
import '../../styles/job-filters.css'

export type JobFilterValues = { position: string; location: string; experience: string }
export const emptyJobFilters: JobFilterValues = { position: '', location: '', experience: '' }
export const hasJobFilters = (filters: JobFilterValues) => Object.values(filters).some(Boolean)
export function matchesJobFilters(job: PublicJob, filters: JobFilterValues) {
  return (!filters.position || job.title === filters.position) && (!filters.location || job.location === filters.location) &&
    (!filters.experience || (job.experience?.trim() || 'Chưa công bố') === filters.experience)
}
export function readJobFilters(): JobFilterValues {
  const params = new URLSearchParams(window.location.hash.split('?')[1])
  return { position: params.get('position') ?? '', location: params.get('location') ?? '', experience: params.get('experience') ?? '' }
}
export function jobFilterQuery(filters: JobFilterValues) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString()
  return query ? '?' + query : ''
}

export type JobFacetOptions = { position: string[]; location: string[]; experience: string[] }
export function JobFilters({ jobs = [], options, value, onChange, onClear }: {
  jobs?: PublicJob[]
  options?: JobFacetOptions
  value: JobFilterValues
  onChange: (filters: JobFilterValues) => void
  onClear: () => void
}) {
  const id = useId()
  const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }))
  const fields: { key: keyof JobFilterValues; label: string; all: string; options: string[] }[] = [
    { key: 'position', label: 'Vị trí tuyển dụng', all: 'Tất cả vị trí', options: unique(options?.position ?? jobs.map((job) => job.title)) },
    { key: 'location', label: 'Địa điểm', all: 'Tất cả địa điểm', options: unique(options?.location ?? jobs.map((job) => job.location)) },
    { key: 'experience', label: 'Kinh nghiệm yêu cầu', all: 'Tất cả kinh nghiệm', options: unique(options?.experience ?? jobs.map((job) => job.experience?.trim() || 'Chưa công bố')).sort((a, b) => Number(b === 'Không yêu cầu kinh nghiệm') - Number(a === 'Không yêu cầu kinh nghiệm')) },
  ]
  return <section className="job-filter-bar" aria-label="Bộ lọc việc làm">
    <div className="job-filter-caption"><SlidersHorizontal size={17} aria-hidden="true" /><strong>Lọc việc làm</strong></div>
    <div className="job-filter-fields">
      {fields.map(({ key, label, all, options }) => <label className="job-filter-field" htmlFor={`${id}-${key}`} key={key}>
        <span>{label}</span>
        <select id={`${id}-${key}`} value={value[key]} onChange={(event) => onChange({ ...value, [key]: event.target.value })}>
          <option value="">{all}</option>
          {value[key] && !options.includes(value[key]) && <option value={value[key]}>{value[key]}</option>}
          {options.map((option) => <option value={option} key={option}>{option}</option>)}
        </select>
      </label>)}
      <button type="button" className="text-button job-filter-clear" disabled={!hasJobFilters(value)} onClick={onClear}><X size={15} aria-hidden="true" />Xóa bộ lọc</button>
    </div>
  </section>
}
