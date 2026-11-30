// Current persisted workflow. A future ATS migration must not silently rename these values.
export const applicationStatuses = Object.freeze([
  'Đã nộp', 'Đang xem xét', 'Mời phỏng vấn', 'Đã kết thúc',
])

export function isApplicationStatus(value) {
  return typeof value === 'string' && applicationStatuses.includes(value)
}

// Same-state requests are idempotent; advancing may skip steps, as in the existing API.
// Unknown stored states fail closed until an explicit migration resolves them.
export function applicationTransition(current, requested) {
  if (!isApplicationStatus(requested)) return 'invalid-target'
  if (!isApplicationStatus(current)) return 'invalid-current'
  const difference = applicationStatuses.indexOf(requested) - applicationStatuses.indexOf(current)
  return difference < 0 ? 'backward' : difference === 0 ? 'unchanged' : 'forward'
}
