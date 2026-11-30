import type { ReactNode } from 'react'
import { TopBar } from '../../shared/TopBar'
import { ResponsivePhoto } from '../../shared/ResponsivePhoto'

export function AuthLayout({ children }: { children: ReactNode }) {
  return <div className="app auth-screen photo-screen">
    <div className="auth-backdrop" aria-hidden="true"><ResponsivePhoto photo="office" /></div>
    <TopBar />
    <main className="auth-layout">
      <aside className="auth-intro" aria-labelledby="intro-title">
        <h2 id="intro-title">Hồ sơ nghề nghiệp của bạn</h2>
        <p>Nộp CV cho vị trí bạn chọn và xem trạng thái của từng đơn ứng tuyển.</p>
      </aside>
      <section className="auth-panel photo-panel" aria-labelledby="auth-heading">
        {children}
      </section>
    </main>
  </div>
}
