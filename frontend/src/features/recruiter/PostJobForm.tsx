import { useState } from 'react'
import type { FormEvent } from 'react'
import { adminApi } from './adminApi'
import { errorText } from '../../shared/model'
import type { Job, JobDraft, NewJob } from '../../shared/model'
import { vietnamDateInput } from '../../../../shared/job-dates.mjs'

import { CriteriaFields, criteriaDraftError, newCriterion } from './CriteriaFields'
import { JobDraftIntake } from './JobDraftIntake'

export function PostJobForm({ onPublished, onCancel }: { onPublished: (job: Job) => void; onCancel: () => void }) {
  const [criteria, setCriteria] = useState(() => [newCriterion(100)])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<JobDraft | null>(null)
  const [notice, setNotice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const initial = draft?.fields
  function loadDraft(entry: JobDraft) {
    setDraft(entry); setError(''); setNotice('Đã mở bản nháp. Kiểm tra tất cả thông tin trước khi đăng.')
    setCriteria(entry.fields.criteria?.length ? entry.fields.criteria.map((c) => ({ ...c, key: crypto.randomUUID() })) : [newCriterion(100)])
  }
  const total = criteria.reduce((sum, item) => sum + item.weight, 0)

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const saveOnly = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'save'
    const get = (name: string) => String(fields.get(name) ?? '').trim()
    const lines = (name: string) => get(name).split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    const criteriaError = criteriaDraftError(criteria)
    if (!saveOnly && criteriaError) { setError(criteriaError); return }
    const days = get('scheduleDays')
    const start = get('scheduleStart')
    const end = get('scheduleEnd')
    if (!saveOnly && (days || start || end) && !(days && start && end)) {
      setError('Điền ngày làm việc, giờ bắt đầu và giờ kết thúc để đăng lịch.')
      return
    }
    const requirements = lines('requirements')
    const benefits = lines('benefits')
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const payload: NewJob = {
        company: get('company'), title: get('title'), department: get('department'), location: get('location'),
        workMode: get('workMode'), employmentType: get('employmentType'),
        overtime: get('overtime') || undefined, salary: get('salary') || undefined,
        applicationDeadline: get('applicationDeadline') || undefined,
        address: get('address') || undefined, experience: get('experience') || undefined,
        schedule: days ? { days, start, end } : undefined,
        summary: get('summary'), responsibilities: lines('responsibilities'),
        requirements: requirements.length ? requirements : undefined,
        benefits: benefits.length ? benefits : undefined,
        criteria: criteria.map(({ label, weight, required }) => ({ label, weight, required })),
        confirmed: fields.has('confirmed'),
      }
      const { confirmed, ...publicFields } = payload
      let currentDraft = draft
      if (saveOnly && !currentDraft) {
        currentDraft = await adminApi.createDraft(payload.company, `Vị trí: ${payload.title}\nBộ phận: ${payload.department}\nĐịa điểm: ${payload.location}\nNhiệm vụ:\n${payload.summary}\n${payload.responsibilities.join('\n')}\nYêu cầu:\n${payload.requirements?.join('\n') ?? ''}`, publicFields)
      }
      if (currentDraft) {
        const saved = await adminApi.saveDraft(currentDraft, publicFields)
        setDraft({ ...saved, parsed: currentDraft.parsed })
        setRefresh((value) => value + 1)
        if (saveOnly) { setNotice('Đã lưu bản nháp riêng tư, chưa đăng công khai.'); return }
        const result = await adminApi.publishDraft(saved, confirmed)
        onPublished(result)
        return
      }
      const result = await adminApi.publish(payload)
      onPublished(result)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="posting-form">
    <JobDraftIntake onLoaded={loadDraft} refresh={refresh} />
    {notice && <p className="profile-success" role="status">{notice}</p>}
    {draft && <section className="panel post-section jd-review-source">
      <h2>Bản nháp · phiên bản {draft.revision}</h2><p>Thông tin trích xuất là gợi ý. Đối chiếu nguồn và bổ sung mục còn thiếu.</p>
      <details><summary>Xem nội dung nguồn và lưu ý</summary>
        <ul>{draft.warnings.map((warning) => <li key={warning}>{({ 'hr-confirmation-required': 'HR cần kiểm tra và xác nhận trước khi đăng.',
          'missing-requirements-section': 'Chưa nhận diện yêu cầu ứng viên.', 'deadline-needs-review': 'Chưa đọc rõ hạn nộp, cần chọn lại ngày.',
          'docx-text-only': 'DOCX chỉ đọc văn bản chính; cần kiểm tra ảnh, bảng phức tạp và nội dung nhúng trong tệp gốc.',
          'docx-logical-pages': 'Mốc trang DOCX dựa trên ngắt trang trong nguồn, không phải trang Word đã render.',
          'source-may-exceed-form-limits': 'Nguồn có nội dung dài; kiểm tra phần đưa vào biểu mẫu.' } as Record<string, string>)[warning] ?? warning}</li>)}</ul>
        {draft.parsed ? <pre>{draft.parsed.normalizedText}</pre> : <p>Nội dung nháp đã lưu. Mở lại từ danh sách bản nháp để xem nguồn.</p>}
      </details>
      <button className="text-button" type="button" disabled={busy} onClick={() => { setDraft(null); setCriteria([newCriterion(100)]); setNotice('Đang nhập tin mới. Bản nháp cũ vẫn được lưu.'); }}>Nhập tin mới</button>
    </section>}
    <form key={draft ? `${draft.id}-${draft.revision}` : 'manual'} className="posting-form" onSubmit={publish}>
      <section className="panel post-section" aria-labelledby="public-post">
        <h2 id="public-post">Tin công khai</h2>
        <label className="form-field">Tên công ty<input name="company" maxLength={120} required defaultValue={initial?.company} readOnly={Boolean(draft)} /></label>
        <label className="form-field">Tên vị trí<input name="title" maxLength={100} required defaultValue={initial?.title} /></label>
        <div className="post-fields">
          <label className="form-field">Bộ phận<input name="department" maxLength={100} required defaultValue={initial?.department} /></label>
          <label className="form-field">Thành phố hoặc địa điểm<input name="location" maxLength={120} required defaultValue={initial?.location} /></label>
        </div>
        <label className="form-field">Địa chỉ làm việc (không bắt buộc)
          <input name="address" maxLength={260} defaultValue={initial?.address} placeholder="Ví dụ: Tầng 8, Tòa nhà Sông Xanh, Quận 7" />
        </label>
        <div className="post-fields">
          <label className="form-field">Hình thức làm việc
            <select name="workMode" defaultValue={initial?.workMode ?? ''} required>
              <option value="" disabled>Chọn hình thức</option>
              <option>Tại văn phòng</option>
              <option>Hybrid</option>
              <option>Từ xa</option>
            </select>
          </label>
          <label className="form-field">Loại việc làm
            <select name="employmentType" defaultValue={initial?.employmentType ?? ''} required>
              <option value="" disabled>Chọn loại việc làm</option>
              <option>Toàn thời gian</option>
              <option>Bán thời gian</option>
              <option>Thực tập</option>
              <option>Hợp đồng</option>
            </select>
          </label>
        </div>
        <label className="form-field">Kinh nghiệm (không bắt buộc)
          <input name="experience" list="job-experience-options" maxLength={100} defaultValue={initial?.experience} placeholder="Chọn gợi ý hoặc nhập kinh nghiệm yêu cầu" />
          <datalist id="job-experience-options">
            <option value="Không yêu cầu kinh nghiệm" /><option value="Dưới 1 năm" /><option value="1+ năm" />
            <option value="2+ năm" /><option value="2–4 năm" /><option value="5+ năm" />
          </datalist>
        </label>
        <label className="form-field">Hạn nộp hồ sơ (không bắt buộc)
          <input name="applicationDeadline" type="date" min={vietnamDateInput(new Date().toISOString()) ?? undefined}
            defaultValue={vietnamDateInput(initial?.applicationDeadline) ?? ''}
            aria-describedby="deadline-help" />
        </label>
        <small id="deadline-help">Nhận hồ sơ đến hết ngày đã chọn, theo giờ Việt Nam.</small>
        <fieldset className="post-fieldset">
          <legend>Giờ làm việc (không bắt buộc)</legend>
          <div className="post-fields post-schedule-fields">
            <label className="form-field">Ngày làm việc<input name="scheduleDays" maxLength={120} defaultValue={initial?.schedule?.days} placeholder="Ví dụ: Thứ 2 - Thứ 6" /></label>
            <label className="form-field">Bắt đầu<input name="scheduleStart" type="time" defaultValue={initial?.schedule?.start} /></label>
            <label className="form-field">Kết thúc<input name="scheduleEnd" type="time" defaultValue={initial?.schedule?.end} /></label>
          </div>
        </fieldset>
        <div className="post-fields">
          <label className="form-field">Mức lương (không bắt buộc)
            <input name="salary" maxLength={80} defaultValue={initial?.salary} placeholder="Ví dụ: 20–30 triệu/tháng hoặc Thỏa thuận" />
          </label>
          <label className="form-field">Làm thêm giờ (OT)
            <input name="overtime" maxLength={100} defaultValue={initial?.overtime} placeholder="Ví dụ: Không yêu cầu" />
          </label>
        </div>
        <label className="form-field">Mô tả công việc<textarea name="summary" rows={4} maxLength={2500} required defaultValue={initial?.summary} /></label>
        <label className="form-field">Nhiệm vụ công việc
          <textarea name="responsibilities" rows={4} maxLength={4200} required aria-describedby="responsibilities-help" defaultValue={initial?.responsibilities?.join('\n')} />
        </label>
        <small id="responsibilities-help">Mỗi nhiệm vụ viết trên một dòng.</small>
        <label className="form-field">Yêu cầu ứng viên
          <textarea name="requirements" rows={5} maxLength={4200} aria-describedby="requirements-help" defaultValue={initial?.requirements?.join('\n')} />
        </label>
        <small id="requirements-help">Mỗi yêu cầu viết trên một dòng.</small>
        <label className="form-field">Quyền lợi
          <textarea name="benefits" rows={5} maxLength={4200} aria-describedby="benefits-help" defaultValue={initial?.benefits?.join('\n')} />
        </label>
        <small id="benefits-help">Mỗi quyền lợi viết trên một dòng.</small>
      </section>
      <label className="jd-confirmation"><input name="confirmed" type="checkbox" required disabled={busy} />
        <span>Tôi đã kiểm tra nội dung công khai, hạn nộp và tiêu chí nội bộ; xác nhận đăng tin này.</span></label>
      <section className="panel post-section" aria-labelledby="private-post">
        <div className="catalogue-heading"><div><h2 id="private-post">Tiêu chí nội bộ</h2><p>Dùng để đánh giá CV trong khu vực HR.</p></div>
          <span className="application-status">Tổng {total}/100</span>
        </div>
        <CriteriaFields criteria={criteria} onChange={(next) => { setCriteria(next); setError('') }} disabled={busy} />
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="post-actions">
        <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Đang đăng…' : 'Đăng tin tuyển dụng'}</button>
        <button className="outline-button" type="submit" value="save" formNoValidate disabled={busy}>Lưu bản nháp</button>
        <button className="outline-button" type="button" disabled={busy} onClick={onCancel}>Hủy</button>
      </div>
    </form>
    </div>
  )
}
