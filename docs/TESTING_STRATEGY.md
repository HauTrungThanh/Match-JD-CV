# Chiến lược kiểm thử & Giới hạn bằng chứng

## 1. Các lệnh kiểm tra cục bộ

| Lệnh | Phạm vi |
|---|---|
| `npm.cmd run lint` | ESLint kiểm tra toàn bộ mã nguồn JS/TS (`--max-warnings=0`) |
| `npm.cmd run check:types` | Kiểm tra kiểu TypeScript (`tsc --noEmit`) |
| `npm.cmd test` | Bộ unit test Node.js trong `backend/tests/`, dùng SQLite tạm và dữ liệu giả lập |
| `npm.cmd run build` | Kiểm tra kiểu, build Vite production và nén Brotli/Gzip tài nguyên tĩnh |
| `npm.cmd run check` | Chạy đầy đủ `lint` + `check:types` + `test` + `build` |
| `npm.cmd run check:security` | Quét nhanh các mẫu rủi ro lộ khóa/tệp nhạy cảm trong mã nguồn |
| `npm.cmd run package:aws` | Đóng gói `.aws-build/` cục bộ (chưa upload/deploy lên AWS) |

GitHub Actions (`.github/workflows/local-quality.yml`) chạy trên Node.js 22.x LTS với quyền `contents: read`, không chứa AWS credentials và không tự động triển khai.

## 2. Các nhóm kịch bản kiểm thử chính

- **Xác thực & phân quyền:** chặn khách truy cập API riêng tư (HTTP 401), phân quyền theo vai trò và ranh giới công ty, phiên hết hạn/bị thu hồi.
- **Tin tuyển dụng & thời gian:** định dạng múi giờ `Asia/Ho_Chi_Minh`, hạn nộp hết hạn/không hợp lệ, đóng/lưu trữ tin.
- **Tài liệu CV/JD:** PDF/DOCX hợp lệ, file lỗi/quá giới hạn/PDF scan không có chữ, lưu phiên bản bất biến, xác nhận bản nháp JD.
- **Giao dịch & tính nhất quán:** chặn ghi đè đồng thời (CAS), chặn chuyển trạng thái lùi, tránh gửi đơn trùng lặp.
- **Worker bất đồng bộ:** xử lý trùng sự kiện, retry có giới hạn, trạng thái `completed`/`manual` và chuyển metadata lỗi sang SQS.
- **Giao diện & trao đổi:** chuyển chế độ xem/sửa, gợi ý opt-in, responsive, phạm vi hội thoại đúng người tham gia và thông báo trạng thái.

## 3. Kết quả ghi nhận

- **Cục bộ (Node.js 22.x LTS):** `lint`, `check:types`, **77/77 unit tests**, `build`, `check:security` (0 findings) và `package:aws` đều đạt.
- **AWS Lab E2E:** Đã xác minh triển khai stack SAM, seed 54 tin mẫu, truy cập Function URL HTTPS, chặn API riêng tư (401), đăng ký ứng viên giả, nộp CV PDF, worker bất đồng bộ cập nhật `completed`, HR tải CV gốc (200) và dọn sạch toàn bộ tài nguyên sau thử nghiệm.
- Dữ liệu đơn giá kiểm thử nằm tại `scripts/measurement/prices-snapshot.json`. Trạng thái tổng quan xem tại [PROGRESS.md](PROGRESS.md).
