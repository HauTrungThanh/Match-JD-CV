export const applicationStatuses: readonly ['Đã nộp', 'Đang xem xét', 'Mời phỏng vấn', 'Đã kết thúc']
export type ApplicationStatus = typeof applicationStatuses[number]
export type ApplicationTransition = 'invalid-target' | 'invalid-current' | 'backward' | 'unchanged' | 'forward'
export function isApplicationStatus(value: unknown): value is ApplicationStatus
export function applicationTransition(current: unknown, requested: unknown): ApplicationTransition
