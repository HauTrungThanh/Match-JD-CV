# Phạm vi dự án Match JD-CV

## 1. Tính năng hiện có trong mã nguồn

- Frontend React 19, TypeScript, Vite và CSS; Backend Node.js 22 ESM.
- Khách xem/tìm việc làm và thông tin công ty; ứng viên đăng ký/đăng nhập, quản lý hồ sơ nghề nghiệp, thư viện CV và ứng tuyển.
- Xử lý CV định dạng PDF/DOCX, lưu phiên bản bất biến, trích xuất dữ liệu có bằng chứng/cảnh báo; JD nhập tay hoặc bản nháp cần HR xác nhận.
- Phân quyền HR theo công ty: quản lý tin tuyển dụng, thành viên, tiêu chí đánh giá nội bộ (rubric), duyệt đơn và lịch sử trạng thái.
- Thông báo trong ứng dụng và trao đổi theo đơn ứng tuyển; toàn bộ xác thực và phân quyền kiểm tra tại backend.
- Lưu trữ SQLite/file cục bộ cho local và DynamoDB/S3 cho AWS; hai môi trường độc lập, không tự đồng bộ.
- AWS Lambda Function URL phục vụ React/static/API cùng origin; `ReviewWorker` xử lý đơn PDF bất đồng bộ từ DynamoDB Streams, SQS nhận metadata lỗi của mapping.
- Gợi ý việc làm opt-in dựa trên CV và JD công khai; chấm đối chiếu rubric nội bộ dành riêng cho HR (dựa trên quy tắc/từ khóa, không phải mô hình AI tự huấn luyện).

## 2. Giới hạn hiện tại

- Thuật toán đối chiếu hiện dựa trên bộ từ khóa/rubric có bằng chứng văn bản; chưa triển khai OCR, embeddings, semantic search hay vector database.
- Quy trình ATS gồm 4 trạng thái một chiều (không chuyển lùi); mở rộng thêm trạng thái mới cần thiết kế và kiểm thử riêng.
- Tài khoản quản trị hệ thống (`administrator`) hiện phục vụ kiểm thử/vận hành cục bộ.
- Đơn ứng tuyển dùng file DOCX đi theo luồng HR xem thủ công; worker bất đồng bộ trên AWS xử lý tự động đối với file PDF có lớp văn bản.

## 3. Quy tắc thay đổi & vận hành

- Xem trạng thái hiện tại tại [PROGRESS.md](PROGRESS.md) và hướng dẫn kiểm thử tại [TESTING_STRATEGY.md](TESTING_STRATEGY.md).
- Mọi thay đổi schema DynamoDB, thuật toán matching hoặc hạ tầng AWS đều phải chạy kiểm thử, lập dự toán chi phí và duyệt trước khi triển khai.
