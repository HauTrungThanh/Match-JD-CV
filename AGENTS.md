# Match JD-CV — quy tắc repo mới

- Đọc README.md, SOURCE.md và git status trước khi sửa; giữ thay đổi của người dùng.
- Repo này có lịch sử mới. JD-Match-Cv là nguồn import; ghi đúng provenance, không giả tác giả/co-author hoặc thành tích phát triển.
- main bắt đầu bằng init nền chung. Ba nhánh frontend/backend/architecture nhận source theo vai trò; mỗi người tự commit/push bằng tài khoản mình.
- Frontend phụ trách UI/static; Backend phụ trách API/shared/storage/worker; Architecture chủ trì sơ đồ, IaC/IAM/CI và điều phối release. File chung thống nhất block trước sửa.
- Node>=22.13; dùng dependency/lockfile đã có. Ghi đúng kiểm tra đã chạy; không suy ra browser/cloud E2E từ build.
- Khi nhập đủ tài liệu, giữ13Markdown chính trong docs. Không đưa lại log, phase reports, bản nháp blog/worklog hoặc ảnh kiểm thử.
- Không nhập .git cũ, credentials/.env/.aws, CV/database cá nhân, dependency/build output hoặc backup.
- Tạo/push repo không cấp quyền AWS. Mọi deploy/seed/backfill/IAM/migration cần phạm vi, chi phí, rollback và duyệt riêng.
- AWS hiện có giữ nguyên stack/resource names. Không tự đổi tên hoặc deploy khi chuyển Git.
