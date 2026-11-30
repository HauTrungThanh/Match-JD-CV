import { useState } from 'react'
import type { FormEvent, RefObject } from 'react'
import { LockKeyhole, X } from 'lucide-react'
import { ApiError } from '../../shared/api'
import { errorText } from '../../shared/model'
import type { Job } from '../../shared/model'
import { adminApi } from './adminApi'
import { CriteriaFields, criteriaDraftError } from './CriteriaFields'
import type { CriteriaDraft } from './CriteriaFields'

export function CriteriaDialog({ job, dialogRef, onUpdated, onRefresh }: {
  job: Job
  dialogRef: RefObject<HTMLDialogElement | null>
  onUpdated: (job: Job) => void
  onRefresh: () => void
}) {
  const [draft, setDraft] = useState<CriteriaDraft[] | null>(null)
  const [version, setVersion] = useState(job.criteriaVersion)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const total = draft?.reduce((sum, criterion) => sum + criterion.weight, 0)
  const editing = draft !== null && !job.criteriaLocked

  function startEditing() {
    setError('')
    setSaved(false)
    setVersion(job.criteriaVersion)
    setDraft(job.criteria.map(({ id, ...criterion }) => ({ ...criterion, key: id })))
  }

  function clear() {
    setDraft(null)
    setError('')
    setSaved(false)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    const validationError = criteriaDraftError(draft)
    if (validationError) {
      setError(validationError)
      return
    }
    setSaving(true)
    setError('')
    try {
      const criteria = draft.map(({ label, weight, required }) => ({ label, weight, required }))
      onUpdated(await adminApi.updateCriteria(job.id, version, criteria))
      setDraft(null)
      setSaved(true)
    } catch (failure) {
      setError(errorText(failure))
      if (failure instanceof ApiError && failure.status === 409) {
        setDraft(null)
        onRefresh()
      }
    } finally {
      setSaving(false)
    }
  }

  return <dialog ref={dialogRef} className={`criteria-dialog${editing ? ' criteria-dialog-editing' : ''}`}
    aria-labelledby="criteria-title" onClose={clear} onCancel={(event) => { if (saving) event.preventDefault() }}>
    <div className="dialog-heading">
      <div>
        <p className="dialog-job">{job.title}</p>
        <h2 id="criteria-title">Tiêu chí tuyển dụng</h2>
      </div>
      <form method="dialog"><button className="icon-button" aria-label="Đóng tiêu chí" disabled={saving}><X size={20} /></button></form>
    </div>
    <p>Phiên bản {job.criteriaVersion}. Trọng số quyết định số điểm mỗi tiêu chí đóng góp.</p>
    {job.criteriaLocked ? <div className="criteria-lock-note">
      <LockKeyhole size={17} aria-hidden="true" />
      <p>Đã khóa vì tin có hồ sơ. Mọi ứng viên của tin này được chấm theo cùng một bộ tiêu chí.</p>
    </div> : <p>Có thể thêm, xóa hoặc đổi trọng số đến khi tin nhận CV đầu tiên.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {saved && <p role="status">Đã lưu bộ tiêu chí mới.</p>}
    {editing ? (
      <form className="criteria-edit-form" onSubmit={save}>
        <CriteriaFields criteria={draft} onChange={(next) => { setDraft(next); setError('') }} disabled={saving} />
        <p className="criteria-total" aria-live="polite">Tổng trọng số {total}/100</p>
        <div className="post-actions">
          <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu tiêu chí'}</button>
          <button type="button" className="outline-button" disabled={saving} onClick={clear}>Hủy</button>
        </div>
      </form>
    ) : (
      <>
        <ul className="criteria-list">
          {job.criteria.map((criterion) => <li key={criterion.id}>
            <span>{criterion.label}</span>
            <span className="criteria-type">{criterion.required ? 'Bắt buộc' : 'Ưu tiên'}</span>
            <strong>{criterion.weight} điểm</strong>
          </li>)}
        </ul>
        {!job.criteriaLocked && <button className="outline-button criteria-edit-action" type="button" onClick={startEditing}>Chỉnh sửa tiêu chí</button>}
      </>
    )}
  </dialog>
}
