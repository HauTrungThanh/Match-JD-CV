import type { PublicJob } from '../../shared/model'

export type RecruitingCompany = {
  name: string
  jobs: PublicJob[]
  locations: string[]
}

export const companyKey = (name: string) => name.trim().toLocaleLowerCase('vi')

export function groupCompanies(jobs: PublicJob[]): RecruitingCompany[] {
  const grouped = new Map<string, RecruitingCompany>()
  for (const job of jobs) {
    const name = job.company?.trim()
    if (!name) continue
    const key = companyKey(name)
    const company = grouped.get(key) ?? { name, jobs: [], locations: [] }
    company.jobs.push(job)
    if (!company.locations.includes(job.location)) company.locations.push(job.location)
    grouped.set(key, company)
  }
  return [...grouped.values()].sort((first, second) => first.name.localeCompare(second.name, 'vi'))
}
