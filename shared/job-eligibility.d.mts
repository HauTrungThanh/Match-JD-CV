export type ApplicationAvailability = { accepting: boolean; reason: 'open' | 'expired' | 'closed' | 'archived' | 'invalid-state' | 'invalid-deadline' | 'invalid-time' }
export function jobApplicationAvailability(job: { applicationDeadline?: unknown; state?: string } | null | undefined, at?: string): ApplicationAvailability
export function applicationAvailabilityMessage(availability: ApplicationAvailability): string
