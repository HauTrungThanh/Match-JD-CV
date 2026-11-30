# Phạm vi bàn giao

Repo mới: https://github.com/HauTrungThanh/Match-JD-CV. Init nền chung: 5c9c0b8d813dea8d817c9b0560b9c305ae08453b. Các SHA và biên bản AWS cũ trong tài liệu là bằng chứng của JD-Match-Cv; repo mới chưa deploy AWS.

## Hiện có trong code

- React 19, TypeScript, Vite và CSS; Node.js 22 ESM backend.
- Khách xem/tìm việc và công ty; ứng viên đăng ký/đăng nhập, hồ sơ, thư viện CV và ứng tuyển.
- CV PDF/DOCX, phiên bản bất biến, dữ liệu trích xuất có bằng chứng/cảnh báo; JD nhập tay hoặc bản nháp cần HR xác nhận.
- HR theo công ty: quản lý tin, thành viên, tiêu chí riêng, duyệt đơn và lịch sử trạng thái.
- Thông báo trong ứng dụng và trao đổi theo đơn; quyền kiểm tra tại backend.
- SQLite/files cho local, DynamoDB/S3 cho AWS; hai môi trường không tự đồng bộ.
- Lambda Function URL phục vụ React/static/API; worker review application từ DynamoDB Streams, SQS nhận metadata lỗi của mapping.
- Gợi ý việc làm opt-in theo CV và JD công khai; đánh giá rubric nội bộ dành HR. Đây là quy tắc/keyword, không phải mô hình AI đã huấn luyện.

## Giới hạn còn lại

- Rule matching V2 nhiều thành phần, versioned results/report/ranking chưa triển khai đầy đủ. Không mô tả keyword/rubric hiện tại như engine V2 đã nghiệm thu.
- ATS giữ bốn trạng thái đang lưu. Rút đơn/bảy trạng thái cần thiết kế, mapping và duyệt migration riêng.
- Operator local chỉ có phạm vi vận hành/audit đã code; chưa đầy đủ moderation user/job hoặc quy trình cấp operator cloud.
- Durable document worker chạy local; AWS parser và worker review application là các đường xử lý khác. DOCX application cần HR xem thủ công.
- AWS catalogue vẫn legacy; khả năng cursor/count/index của SQLite không tự trở thành tính năng DynamoDB.
- Chưa OCR, embeddings, LLM/training, semantic search, vector DB hoặc enterprise ATS.

## Bàn giao và tiếp tục

Giữ main làm mốc source đã bàn giao; Basic giữ tại backup/basic-before-intermediate. Các nhánh phase cũ đã dọn theo yêu cầu; nhánh làm việc nhóm dự kiến là frontend, backend, architecture. Bước init dùng chung có trước khi tách nhánh; repo hiện tại đã có lịch sử init và main hoàn thiện.

Trạng thái từng bản local/cloud ở [PROGRESS](PROGRESS.md). Kiến trúc và trách nhiệm ở [SYSTEM_ARCHITECTURE](SYSTEM_ARCHITECTURE.md). Đổi schema/thuật toán/workflow phải ghi tác động và migration/rollback trước triển khai. Cloud mutations cần kiểm thử, dự toán và duyệt cho đúng đợt.
