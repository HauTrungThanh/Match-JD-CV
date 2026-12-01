import { Plus, Trash2 } from 'lucide-react'
import type { Criterion } from '../../shared/model'

export type CriteriaDraft = Omit<Criterion, 'id'> & { key: string }

export function newCriterion(weight: number): CriteriaDraft {
  return { key: crypto.randomUUID(), label: '', weight, required: true }
}

export function criteriaDraftError(criteria: CriteriaDraft[]) {
  if (criteria.length === 0) return 'Thêm ít nhất một tiêu chí nội bộ.'
  if (criteria.some(({ label }) => !label.trim())) return 'Nhập tên cho tất cả tiêu chí.'
  if (criteria.some(({ weight }) => !Number.isInteger(weight) || weight < 1 || weight > 100)) {
    return 'Mỗi tiêu chí cần có trọng số nguyên từ 1 đến 100.'
  }
  const labels = criteria.map(({ label }) => label.trim().toLocaleLowerCase())
  if (new Set(labels).size !== labels.length) return 'Tên tiêu chí không được trùng nhau.'
  if (criteria.reduce((sum, { weight }) => sum + weight, 0) !== 100) return 'Tổng trọng số phải bằng 100.'
  return ''
}

export function CriteriaFields({ criteria, onChange, disabled }: {
  criteria: CriteriaDraft[]
  onChange: (criteria: CriteriaDraft[]) => void
  disabled: boolean
}) {
  function update(key: string, patch: Partial<CriteriaDraft>) {
    onChange(criteria.map((item) => item.key === key ? { ...item, ...patch } : item))
  }

  return <fieldset className="criterion-fields" aria-label="Danh sách tiêu chí nội bộ" disabled={disabled}>
    {criteria.map((criterion, index) => (
      <div className="criterion-form" key={criterion.key}>
        <label className="form-field">Tiêu chí {index + 1}
          <input value={criterion.label} onChange={(event) => update(criterion.key, { label: event.target.value })} maxLength={80} />
        </label>
        <label className="form-field">Trọng số
          <input type="number" value={criterion.weight || ''}
            onChange={(event) => update(criterion.key, { weight: Number(event.target.value) })} />
        </label>
        <label className="criterion-required">
          <input type="checkbox" checked={criterion.required}
            onChange={(event) => update(criterion.key, { required: event.target.checked })} />Bắt buộc
        </label>
        <button type="button" className="icon-button" aria-label={`Xóa tiêu chí ${index + 1}`}
          onClick={() => onChange(criteria.filter((item) => item.key !== criterion.key))}><Trash2 size={17} aria-hidden="true" /></button>
      </div>
    ))}
    <button className="outline-button add-criterion" type="button" disabled={criteria.length >= 15}
      onClick={() => onChange([...criteria, newCriterion(0)])}>
      <Plus size={17} aria-hidden="true" />Thêm tiêu chí
    </button>
  </fieldset>
}
