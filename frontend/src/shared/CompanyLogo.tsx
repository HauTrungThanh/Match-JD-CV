import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { api } from './api'
import type { CompanyProfile } from './model'
import '../styles/company-logo.css'

export const companyNameKey = (name: string) => name.trim().toLocaleLowerCase('vi')
const CompaniesContext = createContext<{ companies: CompanyProfile[]; updateCompany: (company: CompanyProfile) => void }>({
  companies: [], updateCompany: () => {},
})

export function CompanyProvider({ children }: { children: ReactNode }) {
  const [companies, setCompanies] = useState<CompanyProfile[]>([])
  const needsProfiles = () => /^(?:viec-lam|cong-ty|ung-vien|hr)$/.test(window.location.hash.slice(1).split(/[/?]/)[0])
  const [enabled, setEnabled] = useState(needsProfiles)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    const sync = () => setEnabled(needsProfiles())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  useEffect(() => {
    if (!enabled || loaded) return
    const abort = new AbortController()
    api.companies(abort.signal).then((items) => {
      if (!abort.signal.aborted) {
        setCompanies((current) => [...items.filter((item) => !current.some((entry) => entry.id === item.id)), ...current])
        setLoaded(true)
      }
    }).catch(() => { /* Company initials remain available when logos cannot be loaded. */ })
    return () => abort.abort()
  }, [enabled, loaded])
  function updateCompany(company: CompanyProfile) {
    setCompanies((current) => [...current.filter((entry) => entry.id !== company.id), company])
  }
  return <CompaniesContext.Provider value={{ companies, updateCompany }}>{children}</CompaniesContext.Provider>
}

export const useCompanies = () => useContext(CompaniesContext)
export function useCompanyProfile(name: string) {
  return useCompanies().companies.find((entry) => companyNameKey(entry.name) === companyNameKey(name))
}

export function CompanyLogo({ name, size = 'card', previewUrl }: {
  name: string
  size?: 'card' | 'job' | 'profile' | 'editor'
  previewUrl?: string
}) {
  const { companies } = useCompanies()
  const [failedUrl, setFailedUrl] = useState('')
  const company = companies.find((entry) => companyNameKey(entry.name) === companyNameKey(name))
  const src = previewUrl ?? company?.logoUrl
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => [...word][0]).join('').toLocaleUpperCase('vi') || 'CT'
  let hash = 0
  for (const char of companyNameKey(name)) hash = (hash * 31 + char.codePointAt(0)!) >>> 0
  return <span className={`company-logo company-logo--${size} company-logo--tone-${hash % 8}`} role="img" aria-label={`Logo ${name}`}>
    {src && src !== failedUrl ? <img src={src} alt="" width="512" height="512" loading="lazy" decoding="async" onError={() => setFailedUrl(src)} /> :
      <span className="company-logo-initials" aria-hidden="true">{initials}</span>}
  </span>
}
