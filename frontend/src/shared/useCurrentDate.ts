import { useEffect, useState } from 'react'
import { endOfVietnamDay } from '../../../shared/job-dates.mjs'

// One clock per job list. Refresh at Vietnam midnight and after a suspended tab resumes.
export function useCurrentDate() {
  const [now, setNow] = useState(() => new Date().toISOString())
  useEffect(() => {
    let timer: number
    function refresh() {
      window.clearTimeout(timer)
      const current = new Date().toISOString()
      setNow(current)
      timer = window.setTimeout(refresh, Math.max(1, Date.parse(endOfVietnamDay(current)!) + 1 - Date.now()))
    }
    function resume() { if (document.visibilityState === 'visible') refresh() }
    refresh()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return now
}
