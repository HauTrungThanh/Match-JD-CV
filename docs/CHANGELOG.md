# Lịch sử thay đổi

## 30/11/2026 — Hoàn thiện giao diện, đóng gói AWS & tài liệu

- Hoàn thiện giao diện Hồ sơ cá nhân, Thư viện CV và mục gợi ý việc làm (hiển thị theo cơ chế opt-in ở chế độ xem, đặt trước thư viện CV, ẩn khi chỉnh sửa) kèm chế độ sáng/tối.
- Hoàn thiện bộ kiểm thử tự động (77 unit tests), ESLint, TypeScript check, Vite build kèm nén tĩnh Brotli/Gzip và script đóng gói AWS Lambda (`scripts/package-aws.mjs`).
- Hoàn thiện template AWS SAM (`infra/template.yaml`, `infra/artifacts.yaml`) với 2 Lambda (`ApiFunction`, `ReviewWorker`), DynamoDB On-Demand + 2 GSI + Streams, S3 private (`CvBucket`, `ArtifactBucket`), SQS Failure Queue và CloudWatch Logs/Alarms.
- Rà soát và tinh gọn tài liệu kỹ thuật trong `docs/` cùng `README.md` theo đúng kiến trúc triển khai thực tế.
