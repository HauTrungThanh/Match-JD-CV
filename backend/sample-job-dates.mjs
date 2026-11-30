import { endOfVietnamDay, toIsoDateTime } from '../shared/job-dates.mjs'

export function sampleDeadlineAfter(publishedAt, days = 60) {
  const timestamp = toIsoDateTime(publishedAt)
  return timestamp ? endOfVietnamDay(new Date(Date.parse(timestamp) + days * 86_400_000).toISOString()) : null
}

// Sample dates are persisted on first creation, never refreshed on later seed runs.
export function withSampleJobDates(jobs, startIndex = 0, now = Date.now()) {
  return jobs.map((job, index) => {
    const publishedAt = new Date(now - (startIndex + index) * 86_400_000).toISOString()
    return {
      ...job, publishedAt,
      applicationDeadline: sampleDeadlineAfter(publishedAt),
    }
  })
}
