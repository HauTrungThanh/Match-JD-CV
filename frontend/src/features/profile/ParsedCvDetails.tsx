import { useEffect, useState } from 'react'
import { api } from '../../shared/api'
import { errorText } from '../../shared/model'
import type { ParsedCv } from '../../../../backend/documents/structured.mjs'

const warningLabels: Record<string, string> = {
  'heuristic-parser-review-required': 'Kết quả trích xuất tự động cần bạn kiểm tra với tệp gốc.',
  'missing-skills-section': 'Chưa nhận diện mục kỹ năng.', 'missing-experience-section': 'Chưa nhận diện mục kinh nghiệm.',
  'missing-education-section': 'Chưa nhận diện mục học vấn.', 'limited-readable-text': 'Tài liệu có ít văn bản đọc được.',
  'docx-text-only': 'DOCX chỉ trích xuất văn bản chính; không đọc ảnh, biểu đồ, đầu trang hoặc nội dung nhúng.',
  'docx-logical-pages': 'Mốc trang DOCX dựa trên ngắt trang được ghi trong tài liệu, không phải bố cục Word đã render.',
}
const errorLabels: Record<string, string> = {
  'no-readable-text': 'PDF ít hoặc không có văn bản đọc được. Hãy dùng PDF có thể chọn và sao chép chữ.',
  'unreadable-pdf': 'Chưa đọc được PDF; hãy kiểm tra tệp gốc.', 'page-limit': 'Chỉ phân tích PDF tối đa 40 trang.',
  'text-limit': 'Văn bản vượt giới hạn phân tích.', 'parse-failed': 'Phân tích chưa thành công. Tệp gốc vẫn được giữ.',
  'unsafe-docx': 'DOCX có nội dung không hỗ trợ hoặc không an toàn.',
  'unreadable-docx': 'Chưa đọc được DOCX; kiểm tra tệp hoặc xuất lại PDF có văn bản.',
  'docx-expansion-limit': 'DOCX vượt giới hạn giải nén an toàn.',
}
export function ParsedCvDetails({ cvId, versionId }: { cvId: string; versionId: string }) {
  const [result, setResult] = useState<ParsedCv | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    api.parsedCv(cvId, versionId, controller.signal).then((response) => {
      if (controller.signal.aborted) return
      setResult(response.document)
      const pending = ['Pending', 'Processing'].includes(response.processingState)
      setWaiting(pending)
      if (!response.document && !pending) setError(errorLabels[response.errorCode ?? ''] ?? 'Phiên bản này chưa được phân tích. Thêm phiên bản PDF hoặc DOCX mới để phân tích.')
    }).catch((failure) => { if (!controller.signal.aborted) setError(errorText(failure)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [cvId, versionId])
  return <div className="parsed-cv-details">
    {loading && <p role="status">Đang tải dữ liệu phân tích…</p>}
    {waiting && <p role="status">Đang chờ kết quả phân tích. Trạng thái sẽ cập nhật trong thư viện CV.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {result && <>
      <h3>Dữ liệu nhận diện từ CV</h3>
      <ul className="parse-warnings">{result.warnings.map((warning) => <li key={warning}>{warningLabels[warning] ?? warning}</li>)}</ul>
      <dl>
        <div><dt>Họ tên được ghi rõ</dt><dd>{result.personal.name?.value ?? 'Chưa xác định'}</dd></div>
        <div><dt>Kỹ năng</dt><dd>{result.skills?.map((skill) => skill.value).join(', ') || 'Chưa xác định'}</dd></div>
        <div><dt>Kinh nghiệm tự khai</dt><dd>{result.declaredExperienceYears ? `${result.declaredExperienceYears.value} năm (chưa xác minh)` : 'Chưa xác định'}</dd></div>
        <div><dt>Học vấn</dt><dd>{result.education?.map((item) => item.text).join('; ') || 'Chưa xác định'}</dd></div>
      </dl>
      <details><summary>Xem bằng chứng trích xuất</summary>
        {[...(result.skills ?? []), ...(result.personal.name ? [result.personal.name] : [])].map((item, index) => <blockquote key={index}>
          <p>{item.evidence.quote}</p><cite>{result.sourceType === 'docx' ? 'Phần văn bản' : 'Trang'} {item.evidence.page ?? 'chưa xác định'}</cite>
        </blockquote>)}
        {!result.skills?.length && !result.personal.name && <p>Chưa có bằng chứng đủ rõ cho các trường này. Kiểm tra tệp gốc.</p>}
      </details>
      <small className="profile-file-help">Kết quả mô tả nội dung đọc được, chưa phải điểm phù hợp hay xác nhận năng lực.</small>
    </>}
  </div>
}
