import { starterJobs } from './fixtures.mjs'
import { toIsoDateTime } from '../shared/job-dates.mjs'
import { jobApplicationAvailability } from '../shared/job-eligibility.mjs'

// Shared public projection for browsing, details and recommendations. Internal scoring stays private.
export function publicJob(job) {
  const { id, title, department, location, summary, responsibilities, company, workMode, employmentType, overtime, salary,
    schedule, address, requirements, benefits, experience } = job
  const fixture = starterJobs.find((job) => job.id === id)
  const legacySample = fixture && !schedule
  return {
    id, title, department, location: fixture && !workMode ? fixture.location : location,
    summary: legacySample ? fixture.summary : summary,
    responsibilities: legacySample ? fixture.responsibilities : responsibilities,
    company: company ?? fixture?.company,
    workMode: workMode ?? fixture?.workMode,
    employmentType: employmentType ?? fixture?.employmentType,
    overtime: overtime ?? fixture?.overtime,
    salary: salary ?? fixture?.salary,
    schedule: schedule ?? fixture?.schedule,
    address: address ?? fixture?.address,
    requirements: requirements ?? fixture?.requirements,
    benefits: benefits ?? fixture?.benefits,
    experience: experience ?? fixture?.experience,
    publishedAt: toIsoDateTime(job.publishedAt),
    applicationDeadline: toIsoDateTime(job.applicationDeadline),
    applicationAvailability: jobApplicationAvailability(job),
  }
}
