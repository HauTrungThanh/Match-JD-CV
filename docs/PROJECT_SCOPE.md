# Phạm vi dự án

Repo: https://github.com/HauTrungThanh/Match-JD-CV. `main` là nhánh tích hợp; nhánh nhóm dùng tiền tố `feat/`. Mã chạy tự chứa trong repo và không phụ thuộc repo khác khi hoạt động. Một số commit ghi nhận nguồn nhập code để lịch sử thay đổi chính xác.

## Hiện có

- React 19, TypeScript, Vite, CSS; Node.js 22 ESM.
- Khách xem/tìm việc và công ty; ứng viên đăng nhập, quản lý hồ sơ/CV và nộp đơn.
- CV PDF/DOCX có phiên bản; hồ sơ trích xuất có bằng chứng/cảnh báo; HR xác nhận JD draft trước khi đăng.
- HR quản lý tin, thành viên công ty, đơn và lịch sử trạng thái.
- Thông báo trong ứng dụng và hội thoại theo đơn; quyền được kiểm tra ở backend.
- SQLite/private files chạy local; DynamoDB/S3 adapter cho AWS. Môi trường không tự đồng bộ.
- AWS templates mô tả Lambda Function URL, DynamoDB, S3 và PDF review worker. Repo chưa được deploy AWS.
- Rubric keyword/evidence phục vụ HR; gợi ý việc làm opt-in dựa trên CV/JD công khai. Chưa phải mô hình AI đã huấn luyện.

## Giới hạn

- Matching chưa có engine V2 nhiều thành phần, ranking hay report đã nghiệm thu.
- ATS giữ bốn trạng thái hiện tại; rút đơn/bảy trạng thái cần thiết kế migration.
- Chưa có OCR, embeddings/LLM, semantic search, vector DB hay enterprise ATS.
- Local document worker và cloud PDF review worker có luồng riêng; không khẳng định cloud E2E nếu chưa kiểm thử.

## Phân công

| Thành viên | Vai trò | Branch | Phạm vi |
|---|---|---|---|
| Hấu Trung Thành | Thiết kế giao diện | `feat/ui-design` | UI/UX, user journeys, design system, responsive/accessibility, kiểm tra giao diện. |
| Cao Thái Khang | Quản lý dữ liệu | `feat/auth-profile-docs` | Data model, API và authorization dữ liệu, hồ sơ/CV/đơn, persistence và consistency. |
| Đỗ Anh Kiệt | Kiến trúc hệ thống | `feat/worker-matching-comm` | System/AWS architecture, diagrams, IaC, CI, deploy, monitoring và rollback. |

Mọi thay đổi schema, workflow hoặc cloud cần review tác động; cloud deploy cần kế hoạch quyền, chi phí và rollback. Chi tiết kiến trúc ở [SYSTEM_ARCHITECTURE](SYSTEM_ARCHITECTURE.md), trạng thái ở [PROGRESS](PROGRESS.md).
