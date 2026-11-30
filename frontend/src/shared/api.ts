import type { Account, Application, CompanyProfile, CvSelection, CvVersion, SavedCv, JobRecommendation, PersonalProfile, ProfessionalProfile, ProfessionalProfileResponse, PublicJob } from './model'
import { fetchJson } from '../../../shared/http-json.mjs'

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const { ok, status, result } = await fetchJson('/api' + path, { credentials: 'same-origin', ...init })
  if (!ok) {
    const message = result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
      ? result.error : 'Không thể hoàn thành yêu cầu.'
    throw new ApiError(status, message)
  }
  if (result === null && path !== '/session' && path !== '/auth/logout') throw new Error('Máy chủ trả về dữ liệu không hợp lệ.')
  return result as T
}

export function send<T>(path: string, data: object, method = 'POST') {
  return call<T>(path, {
    method, body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' },
  })
}

export const api = {
  companies: (signal?: AbortSignal) => call<CompanyProfile[]>('/companies', { signal }),
  jobs: (signal?: AbortSignal) => call<PublicJob[]>('/jobs', { signal }),
  job: (id: string, signal?: AbortSignal) => call<PublicJob>(`/jobs/${encodeURIComponent(id)}`, { signal }),
  session: (signal?: AbortSignal) => call<Account | null>('/session', { signal }),
  login: (email: string, password: string, remember: boolean) => send<Account>('/auth/login', { email, password, remember }),
  authOptions: (signal?: AbortSignal) => call<{ demo: boolean }>('/auth/options', { signal }),
  demoLogin: (role: 'candidate' | 'recruiter') => send<Account>('/auth/demo', { role }),
  forgotPassword: (email: string) => send<{ sent: boolean }>('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => send<{ reset: boolean }>('/auth/reset-password', { token, password }),
  register: (name: string, email: string, password: string) => send<Account>('/auth/register', { name, email, password }),
  companyInvite: (token: string, signal?: AbortSignal) => call<{ email: string; companyName: string }>(`/company-invites/${encodeURIComponent(token)}`, { signal }),
  registerCompanyInvite: (token: string, name: string, password: string) => send<Account>('/company-invites/register', { token, name, password }),
  loginCompanyInvite: (token: string, password: string) => send<Account>('/company-invites/login', { token, password }),
  acceptCompanyInvite: (token: string) => send<{ accepted: boolean }>('/company-invites/accept', { token }),
  profile: (signal?: AbortSignal) => call<PersonalProfile>('/profile', { signal }),
  updateProfile: (data: Pick<PersonalProfile, 'name' | 'phone' | 'positionTitle' | 'location' | 'desiredTitle' | 'recommendationsEnabled'>) =>
    send<PersonalProfile>('/profile', data, 'PATCH'),
  professionalProfile: (signal?: AbortSignal) => call<ProfessionalProfileResponse>('/profile/professional', { signal }),
  saveProfessionalProfile: (revision: number, profile: ProfessionalProfile) =>
    send<ProfessionalProfileResponse>('/profile/professional', { revision, profile }, 'PATCH'),
  uploadProfileCv: (file: File) => {
    const form = new FormData()
    form.set('cv', file)
    return call<{ fileName: string; uploadedAt: string }>('/profile/cv', { method: 'POST', body: form })
  },
  recommendations: (signal?: AbortSignal) => call<JobRecommendation[]>('/profile/recommendations', { signal }),
  cvs: (signal?: AbortSignal) => call<SavedCv[]>('/cvs', { signal }),
  cvVersions: (id: string, signal?: AbortSignal) => call<CvVersion[]>(`/cvs/${id}/versions`, { signal }),
  parsedCv: (cvId: string, versionId: string, signal?: AbortSignal) => call<{ processingState: string; errorCode: string | null;
    document: import('../../../backend/documents/structured.mjs').ParsedCv | null }>(`/cvs/${cvId}/versions/${versionId}/parsed`, { signal }),
  uploadCv: (file: File, current?: SavedCv) => {
    const form = new FormData()
    form.set('cv', file)
    if (current) form.set('revision', String(current.revision))
    return call<SavedCv>(current ? `/cvs/${current.id}/versions` : '/cvs', { method: 'POST', body: form })
  },
  changeCv: (cv: SavedCv, change: { name?: string; isDefault?: true }) => send<SavedCv>(`/cvs/${cv.id}`, { ...change, revision: cv.revision }, 'PATCH'),
  removeCv: (cv: SavedCv) => send<{ removed: boolean }>(`/cvs/${cv.id}`, { revision: cv.revision }, 'DELETE'),
  logout: () => send<null>('/auth/logout', {}),
  applications: (signal?: AbortSignal) => call<Application[]>('/applications', { signal }),
  apply: (jobId: string, selection: File | CvSelection) => {
    const form = new FormData()
    form.set('jobId', jobId)
    if (selection instanceof File) form.set('cv', selection)
    else { form.set('cvId', selection.cvId); form.set('cvVersionId', selection.cvVersionId) }
    return call<Application>('/applications', { method: 'POST', body: form })
  },
}
