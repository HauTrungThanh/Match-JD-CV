import type { ApplicationStatus } from './model'
import { applicationStatuses } from './model'
import { applicationTransition } from '../../../shared/application-workflow.mjs'

export function ApplicationStatusStepper({ value, onChange, disabled = false }: {
  value: ApplicationStatus
  onChange?: (status: ApplicationStatus) => void
  disabled?: boolean
}) {
  const currentIndex = applicationStatuses.indexOf(value)
  const interactive = Boolean(onChange)

  return <ol className={`application-stepper${interactive ? ' is-interactive' : ''}`}
    aria-label={interactive ? 'Cập nhật trạng thái tuyển dụng' : `Tiến trình hồ sơ, hiện tại: ${value}`}>
    {applicationStatuses.map((status, index) => {
      const current = index === currentIndex
      const complete = index < currentIndex
      return <li className={`application-step ${complete ? 'is-complete' : current ? 'is-current' : 'is-upcoming'}`}
        data-filled={complete || undefined} aria-current={current ? 'step' : undefined} key={status}>
        {onChange ? <button type="button" className="application-step-action" aria-label={`Đặt trạng thái: ${status}`}
          aria-pressed={current} title={status} disabled={disabled || applicationTransition(value, status) !== 'forward'} onClick={() => onChange(status)}>
          <span className="application-step-dot" aria-hidden="true" />
        </button> : <span className="application-step-dot" aria-hidden="true" />}
        <span className="application-step-label">{status}</span>
      </li>
    })}
  </ol>
}
