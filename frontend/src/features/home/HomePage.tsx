import { useEffect, useRef } from 'react'
import type { MouseEvent } from 'react'
import { ArrowDown, ArrowRight, CheckCircle2, FileSearch, ListChecks, Users } from 'lucide-react'
import type { Account } from '../../shared/model'
import { TopBar } from '../../shared/TopBar'
import { ResponsivePhoto } from '../../shared/ResponsivePhoto'
import '../../styles/home.css'

export function HomePage({ account, onSignOut }: { account: Account | null; onSignOut: () => void }) {
  const processSection = useRef<HTMLElement>(null)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  function focusSection(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    const target = processSection.current
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
  }

  return <div className="app home-page">
    <div className="photo-screen home-screen">
      <div className="home-backdrop" aria-hidden="true">
        <ResponsivePhoto photo="home" />
      </div>
      <TopBar account={account} onSignOut={onSignOut} />
      <section className="home-hero" aria-labelledby="home-title">
        <h1 id="home-title">Đối chiếu CV theo yêu cầu tuyển dụng</h1>
        <p className="home-lede">JD Match CV giúp nhà tuyển dụng tìm bằng chứng trong CV theo tiêu chí của từng vị trí. Ứng viên có thể gửi hồ sơ và theo dõi tiến độ ứng tuyển.</p>
        <a className="primary-button home-primary-action" href="#home-process" onClick={focusSection}>
          Tìm hiểu cách hoạt động<ArrowDown size={17} aria-hidden="true" />
        </a>
      </section>
    </div>

    <main className="home-content">
      <section ref={processSection} className="home-process" id="home-process" tabIndex={-1} aria-labelledby="home-process-title">
        <h2 className="home-section-title" id="home-process-title">Cách JD Match CV hoạt động</h2>
        <ol className="home-process-grid">
          <li className="home-process-item">
            <span className="home-process-icon"><ListChecks size={22} aria-hidden="true" /></span>
            <h3>Đăng mô tả công việc</h3>
            <p>HR đăng nội dung công khai và lưu bộ tiêu chí chấm CV trong khu vực tuyển dụng.</p>
          </li>
          <li className="home-process-item">
            <span className="home-process-icon"><FileSearch size={22} aria-hidden="true" /></span>
            <h3>Nộp CV PDF</h3>
            <p>Ứng viên đăng nhập và gửi CV cho vị trí đã chọn. Hệ thống tìm các đoạn văn bản liên quan đến tiêu chí.</p>
          </li>
          <li className="home-process-item">
            <span className="home-process-icon"><CheckCircle2 size={22} aria-hidden="true" /></span>
            <h3>Duyệt hồ sơ</h3>
            <p>HR xem điểm và đoạn trích, xác nhận bằng chứng rồi quyết định bước tiếp theo.</p>
          </li>
        </ol>
      </section>

      <section className="home-audience" aria-labelledby="home-audience-title">
        <h2 className="home-section-title" id="home-audience-title">Tính năng theo tài khoản</h2>
        <div className="home-audience-grid">
          <article className="home-audience-card">
            <span className="home-audience-icon"><Users size={22} aria-hidden="true" /></span>
            <h3>Dành cho ứng viên</h3>
            <p>Xem mô tả và quyền lợi của từng vị trí. Theo dõi hồ sơ đã gửi và trạng thái xét duyệt ngay trong tài khoản.</p>
            {account?.role === 'candidate' ?
              <a href="#ung-vien/don-da-nop">Xem đơn đã nộp<ArrowRight size={16} aria-hidden="true" /></a> :
              <a href="#viec-lam">Xem việc làm<ArrowRight size={16} aria-hidden="true" /></a>}
          </article>
          <article className="home-audience-card home-audience-card-dark">
            <span className="home-audience-icon"><ListChecks size={22} aria-hidden="true" /></span>
            <h3>Dành cho nhà tuyển dụng</h3>
            <p>Đặt trọng số và tiêu chí bắt buộc cho từng tin. Bộ tiêu chí được khóa từ CV đầu tiên để các hồ sơ của cùng một vị trí được đánh giá theo cùng chuẩn.</p>
            {account?.role !== 'candidate' && <a href="#hr">Mở khu vực tuyển dụng<ArrowRight size={16} aria-hidden="true" /></a>}
          </article>
        </div>
      </section>
    </main>
    <footer className="home-footer">
      <strong>JD Match CV</strong>
    </footer>
  </div>
}
