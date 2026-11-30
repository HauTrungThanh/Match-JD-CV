import { lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthPage } from './features/auth/AuthPage'
import { PasswordRecovery } from './features/auth/PasswordRecovery'
import { HrInvitePage } from './features/auth/HrInvitePage'
import { CandidateWorkspace } from './features/candidate/CandidateWorkspace'
import { CompanyDirectory } from './features/candidate/CompanyDirectory'
import { CompanyDetail } from './features/candidate/CompanyDetail'
import { HomePage } from './features/home/HomePage'
import { ProfilePage } from './features/profile/ProfilePage'
import { ApplicantProfilePage } from './features/recruiter/ApplicantProfilePage'
import { api, ApiError } from './shared/api'
import { companyHref, decodeRouteSegment, errorText, jobHref } from './shared/model'
import type { Account, Application, PublicJob } from './shared/model'
import { TopBar } from './shared/TopBar'
import { CompanyProvider } from './shared/CompanyLogo'
import './styles/tokens.css'
import './styles/styles.css'
import './styles/workspace.css'
import './styles/public.css'

const RecruitingDashboard = lazy(() => import('./features/recruiter/RecruitingDashboard'))
const AdministratorDashboard = lazy(() => import('./features/administrator/AdministratorDashboard'))
const readRoute = () => window.location.hash.slice(1) || 'trang-chu'

function App() {
  const [account, setAccount] = useState<Account | null>(null)
  const [jobs, setJobs] = useState<PublicJob[]>([])
  const [applications, setApplications] = useState<Application[]>([])
  const [applicationError, setApplicationError] = useState('')
  const [loading, setLoading] = useState(true)
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [detailLoadedId, setDetailLoadedId] = useState('')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [route, setRoute] = useState(readRoute)
  const [page, query] = route.split('?')
  const parameters = new URLSearchParams(query)
  const loginJobId = parameters.get('job') ?? ''
  const jobRoute = /^viec-lam\/(.*)$/.exec(page)
  const companyRoute = /^cong-ty\/(.+)$/.exec(page)
  const applicantRoute = /^hr\/ho-so\/([a-f0-9]{64})$/.exec(page)
  const hrInviteToken = page === 'hr-dang-ky' ? parameters.get('token') ?? '' : ''
  const detailId = jobRoute ? decodeRouteSegment(jobRoute[1]) : page === 'ung-vien' ? loginJobId : ''
  const showJobDetail = Boolean(jobRoute || detailId)
  const showJobList = page === 'viec-lam' || page === 'ung-vien'
  const showApplications = page === 'ung-vien/don-da-nop' && account?.role === 'candidate'
  const needsCatalog = page === 'cong-ty' || Boolean(companyRoute)
  const protectedPage = Boolean(applicantRoute) || page === 'hr' || page === 'quan-tri' || page === 'ung-vien/don-da-nop' || page === 'ho-so-ca-nhan'
  const showAuth = page === 'dang-nhap' || page === 'dang-ky' || (!account && protectedPage)
  const sourceCompany = parameters.get('company')
  const detailBackLink = parameters.get('from') === 'applications' && account?.role === 'candidate'
    ? { href: '#ung-vien/don-da-nop', label: 'Về đơn đã nộp' }
    : sourceCompany ? { href: companyHref(sourceCompany), label: 'Về công ty ' + sourceCompany } : undefined
  const hasDetailSnapshot = detailBackLink?.href === '#ung-vien/don-da-nop' && applications.some((entry) => entry.jobId === detailId && entry.jobSnapshot)
  const needsDetail = showJobDetail && !hasDetailSnapshot

  useEffect(() => {
    function syncRoute() { setRoute(readRoute()) }
    window.addEventListener('hashchange', syncRoute)
    const abort = new AbortController()
    api.session(abort.signal).then(setAccount).catch((failure) => {
      if (!abort.signal.aborted) setError(errorText(failure))
    }).finally(() => { if (!abort.signal.aborted) setLoading(false) })
    return () => { window.removeEventListener('hashchange', syncRoute); abort.abort() }
  }, [])

  useEffect(() => {
    if (!needsCatalog || catalogLoaded) return
    const abort = new AbortController()
    setCatalogLoading(true)
    api.jobs(abort.signal).then((publicJobs) => {
      if (abort.signal.aborted) return
      setJobs(publicJobs)
      setCatalogLoading(false)
      setCatalogLoaded(true)
    }).catch((failure) => {
      if (abort.signal.aborted) return
      setCatalogLoading(false)
      setError(errorText(failure))
    })
    return () => abort.abort()
  }, [needsCatalog, catalogLoaded])

  useEffect(() => {
    if (account?.role !== 'candidate') return
    const abort = new AbortController()
    setApplicationError('')
    api.applications(abort.signal).then((items) => {
      if (!abort.signal.aborted) setApplications((current) => [
        ...items, ...current.filter((entry) => !items.some((item) => item.id === entry.id)),
      ])
    }).catch((failure) => { if (!abort.signal.aborted) setApplicationError(errorText(failure)) })
    return () => abort.abort()
  }, [account])

  useEffect(() => {
    if (!needsDetail) return
    const controller = new AbortController()
    setDetailLoadedId('')
    api.job(detailId, controller.signal).then((job) => {
      if (!controller.signal.aborted) setJobs((current) => [job, ...current.filter((entry) => entry.id !== job.id)])
    }).catch((failure) => {
      if (controller.signal.aborted) return
      if (failure instanceof ApiError && failure.status === 404) setJobs((current) => current.filter((entry) => entry.id !== detailId))
      else setError(errorText(failure))
    }).finally(() => { if (!controller.signal.aborted) setDetailLoadedId(detailId) })
    return () => controller.abort()
  }, [needsDetail, detailId])

  function navigate(next: string) {
    if (next !== readRoute()) window.location.hash = next
    setRoute(next)
    setActionError('')
  }

  async function signOut() {
    try {
      await api.logout()
      setAccount(null)
      setApplications([])
      setApplicationError('')
      navigate('trang-chu')
    } catch (failure) {
      setActionError(errorText(failure))
    }
  }

  if ((loading || (needsCatalog && (!catalogLoaded || catalogLoading)) || needsDetail && detailLoadedId !== detailId || error) && page !== 'trang-chu') {
    return <><TopBar /><main className="public-content empty-state">
      {error ? <><p role="alert">{error}</p><button className="outline-button" onClick={() => window.location.reload()}>Tải lại trang</button></> :
        <p role="status">Đang mở JD Match CV…</p>}
    </main></>
  }

  if (page === 'quen-mat-khau' || page === 'dat-lai-mat-khau') {
    const token = page === 'dat-lai-mat-khau' ? parameters.get('token') ?? '' : null
    return <PasswordRecovery key={route} token={token}
      onBack={() => navigate('dang-nhap' + (loginJobId ? '?job=' + encodeURIComponent(loginJobId) : ''))} onReset={() => {
      setAccount(null)
      setApplications([])
      setApplicationError('')
      window.history.replaceState(null, '', '#dat-lai-mat-khau')
    }} />
  }

  if (showAuth && !account) {
    return <AuthPage key={page} mode={page === 'dang-ky' ? 'register' : 'sign-in'} applying={Boolean(loginJobId)}
      onForgotPassword={() => navigate('quen-mat-khau' + (query ? '?' + query : ''))}
      onModeChange={(mode) => navigate((mode === 'register' ? 'dang-ky' : 'dang-nhap') + (query ? '?' + query : ''))}
      onAuthenticated={(session) => {
        setAccount(session)
        const destination = loginJobId ? jobHref(loginJobId).slice(1) : 'viec-lam'
        navigate(session.role === 'administrator' ? 'quan-tri' : page === 'ho-so-ca-nhan' ? page : session.role === 'recruiter' ? applicantRoute ? page : 'hr' : page === 'ung-vien/don-da-nop' ? page : destination)
      }} />
  }

  if (page === 'hr-dang-ky') {
    return <HrInvitePage key={hrInviteToken} token={hrInviteToken} account={account}
      onAuthenticated={(session) => { setAccount(session); navigate('hr') }}
      onDone={() => navigate('hr')} onSignOut={signOut} />
  }

  if (page === 'ho-so-ca-nhan' && account) {
    return <ProfilePage account={account} onSignOut={signOut}
      onAccountUpdated={(updated) => setAccount((current) => current?.id === updated.id ? { ...current, ...updated } : current)} />
  }

  if (applicantRoute && account) {
    if (account.role !== 'recruiter') return <><TopBar account={account} onSignOut={signOut} /><main className="public-content"><p role="alert">Bạn không có quyền xem hồ sơ ứng viên này.</p></main></>
    return <ApplicantProfilePage key={`${account.id}-${applicantRoute[1]}`} applicationId={applicantRoute[1]} account={account} onSignOut={signOut} />
  }

  if (page === 'quan-tri') {
    if (account?.role !== 'administrator') return <><TopBar account={account} onSignOut={signOut} /><main className="public-content"><p role="alert">Bạn không có quyền quản trị hệ thống.</p></main></>
    return <Suspense fallback={<p className="public-content" role="status">Đang mở quản trị…</p>}><AdministratorDashboard account={account} onSignOut={signOut} /></Suspense>
  }

  if (page === 'cong-ty' || companyRoute) {
    return <>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      {companyRoute ? <CompanyDetail account={account} jobs={jobs} companyName={decodeRouteSegment(companyRoute[1])} onSignOut={signOut} /> :
        <CompanyDirectory account={account} jobs={jobs} onSignOut={signOut} />}
    </>
  }

  if (page === 'hr' && account?.role === 'recruiter') {
    return <>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <Suspense fallback={<><TopBar account={account} onSignOut={signOut} />
        <p className="public-content" role="status">Đang mở khu vực nhà tuyển dụng…</p></>}>
        <RecruitingDashboard account={account} onSignOut={signOut}
          onPublished={({ criteria, criteriaLocked, criteriaVersion, ...job }) =>
            setJobs((current) => [job, ...current])} />
      </Suspense>
    </>
  }

  if (!showJobList && !showJobDetail && !showApplications) {
    return <>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <HomePage account={account} onSignOut={signOut} />
    </>
  }

  return <>
    {actionError && <p className="form-error" role="alert">{actionError}</p>}
    <CandidateWorkspace account={account} jobs={jobs} jobId={detailId}
      page={showJobDetail ? 'detail' : showApplications ? 'applications' : 'jobs'}
      applications={applications} applicationError={applicationError}
      detailBackLink={detailBackLink}
      onSignOut={signOut}
      onSignIn={(id) => navigate('dang-nhap?job=' + encodeURIComponent(id))}
      onNavigate={(next) => {
        navigate(next === 'applications' ? 'ung-vien/don-da-nop' : 'viec-lam')
      }}
      onApply={async (id, file) => {
        const application = await api.apply(id, file)
        setApplications((current) => [application, ...current.filter((entry) => entry.id !== application.id)])
      }} />
  </>
}

createRoot(document.getElementById('root')!).render(<CompanyProvider><App /></CompanyProvider>)
