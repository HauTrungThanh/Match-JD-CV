import { call, send } from '../../shared/api'
import type { ApplicantProfile, ApplicationStatus, CompanyInfo, CompanyMember, CompanyProfile, CompanyInvite, Criterion, Job, JobDraft, NewJob, PrivateApplication } from '../../shared/model'

export const adminApi = {
  companies: (signal?: AbortSignal) => call<CompanyProfile[]>('/admin/companies', { signal }),
  updateCompany: (companyId: string, profileVersion: number, fields: CompanyInfo) =>
    send<CompanyProfile>(`/admin/companies/${encodeURIComponent(companyId)}`, { ...fields, profileVersion }, 'PATCH'),
  uploadCompanyLogo: (companyId: string, file: Blob) => {
    const form = new FormData()
    form.set('logo', file, 'company-logo.png')
    return call<CompanyProfile>(`/admin/companies/${encodeURIComponent(companyId)}/logo`, { method: 'POST', body: form })
  },
  companyMembers: (companyId: string, signal?: AbortSignal) =>
    call<CompanyMember[]>(`/admin/companies/${encodeURIComponent(companyId)}/members`, { signal }),
  inviteCompanyHr: (companyId: string, email: string) =>
    send<CompanyInvite>(`/admin/companies/${encodeURIComponent(companyId)}/members`, { email }),
  jobs: (signal?: AbortSignal) => call<Job[]>('/admin/jobs', { signal }),
  transitionJob: (job: Job, state: 'Closed' | 'Archived') =>
    send<Job>(`/admin/jobs/${encodeURIComponent(job.id)}/lifecycle`, { state, lifecycleVersion: job.lifecycleVersion ?? 1 }, 'PATCH'),
  publish: (job: NewJob) => send<Job>('/admin/jobs', job),
  drafts: (signal?: AbortSignal) => call<JobDraft[]>('/admin/job-drafts', { signal }),
  draft: (id: string) => call<JobDraft>(`/admin/job-drafts/${id}`),
  createDraft: (company: string, source: File | string, manualFields?: JobDraft['fields']) => {
    if (typeof source === 'string') return send<JobDraft>('/admin/job-drafts', { company, text: source, ...(manualFields ? { manualFields } : {}) })
    const form = new FormData()
    form.set('company', company); form.set('jd', source)
    return call<JobDraft>('/admin/job-drafts', { method: 'POST', body: form })
  },
  saveDraft: (draft: JobDraft, fields: JobDraft['fields']) => send<JobDraft>(`/admin/job-drafts/${draft.id}`, { revision: draft.revision, fields }, 'PATCH'),
  publishDraft: (draft: JobDraft, confirmed: boolean) => send<Job>(`/admin/job-drafts/${draft.id}/publish`, { revision: draft.revision, confirmed }),
  review: (jobId: string, signal?: AbortSignal) =>
    call<{ job: Job; items: PrivateApplication[] }>(`/admin/jobs/${encodeURIComponent(jobId)}/applications?withJob=1`, { signal }),
  updateCriteria: (jobId: string, criteriaVersion: number, criteria: Omit<Criterion, 'id'>[]) =>
    send<Job>(`/admin/jobs/${encodeURIComponent(jobId)}/criteria`, { criteriaVersion, criteria }, 'PATCH'),
  updateStatus: (applicationId: string, status: ApplicationStatus, note: string) =>
    send<PrivateApplication>(`/admin/applications/${encodeURIComponent(applicationId)}`,
      { status, note, requestId: crypto.randomUUID() }, 'PATCH'),
  cvPath: (applicationId: string) => `/api/admin/applications/${encodeURIComponent(applicationId)}/cv`,
  applicantProfile: (applicationId: string, signal?: AbortSignal) =>
    call<ApplicantProfile>(`/admin/applications/${encodeURIComponent(applicationId)}/profile`, { signal }),
}
